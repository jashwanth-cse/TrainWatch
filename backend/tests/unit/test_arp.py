"""ARP date, suggestion, storage and notification flow tests."""

from __future__ import annotations

import asyncio
import json
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest

from trainwatch.domain.availability import (
    AvailabilityObservation,
    AvailabilitySnapshot,
    AvailabilityStatus,
    ProviderFailure,
)
from trainwatch.domain.watch import IST, TrainQuery
from trainwatch.infrastructure.train_api.cdn_schedule import ScheduleStop, TrainSchedule
from trainwatch.services.arp import (
    ArpService,
    ArpValidationError,
    TrainSuggestionClient,
    calculate_opening,
)


def _schedule(*, train_no: str = "12662", train_type: str = "SUF", day: int = 2) -> TrainSchedule:
    return TrainSchedule(
        train_no=train_no,
        train_name="Pothigai Express",
        source_station_name="Sengottai",
        source_station_code="SCT",
        destination_station_name="Chennai Egmore",
        destination_station_code="MS",
        days_of_run=("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"),
        classes=("SL", "3A"),
        total_duration_minutes=500,
        total_distance_km=500,
        total_stops=3,
        stops=(
            ScheduleStop(1, "Sengottai", "SCT", "18:00", "18:00", 0, 1, 0),
            ScheduleStop(2, "Rajapalayam", "RJPM", "21:00", "21:05", 5, day, 90),
            ScheduleStop(3, "Chennai Egmore", "MS", "06:00", "06:00", 0, day, 500),
        ),
        train_type=train_type,
    )


def _query(*, journey_date: date = date(2027, 3, 1)) -> TrainQuery:
    return TrainQuery("12662", "RJPM", "MS", journey_date, "SL")


def _now() -> datetime:
    return datetime(2026, 12, 25, tzinfo=UTC)


def test_arp_opening_uses_origin_date_for_day_two() -> None:
    expected = datetime(2026, 12, 30, 8, 0, tzinfo=IST).astimezone(UTC)
    assert calculate_opening(_schedule(), _query(), today=_now()) == expected


def test_arp_opening_rejects_unsupported_and_bad_routes() -> None:
    schedule = _schedule()
    query = _query()
    assert calculate_opening(_schedule(train_type="TOD"), query, today=_now())
    with pytest.raises(ArpValidationError, match="verified train schedule"):
        calculate_opening(_schedule(train_no="12345"), query, today=_now())
    assert calculate_opening(
        _schedule(train_no="12279"),
        TrainQuery("12279", "RJPM", "MS", query.journey_date, "SL"),
        today=_now(),
    )
    with pytest.raises(ArpValidationError, match="class"):
        calculate_opening(
            schedule, TrainQuery("12662", "RJPM", "MS", query.journey_date, "2A"), today=_now()
        )
    with pytest.raises(ArpValidationError, match="route order"):
        calculate_opening(
            schedule, TrainQuery("12662", "MS", "RJPM", query.journey_date, "SL"), today=_now()
        )
    with pytest.raises(ArpValidationError, match="origin"):
        calculate_opening(schedule, _query(journey_date=date(2026, 12, 25)), today=_now())


def test_arp_opening_rejects_invalid_days_and_too_distant_journeys() -> None:
    base = _schedule()
    with pytest.raises(ArpValidationError, match="not scheduled"):
        calculate_opening(replace(base, days_of_run=("MON",)), _query(), today=_now())
    assert calculate_opening(base, _query(journey_date=date(2027, 2, 15)), today=_now()) < _now()
    with pytest.raises(ArpValidationError, match="too far"):
        calculate_opening(base, _query(journey_date=date(2027, 8, 1)), today=_now())
    with pytest.raises(ArpValidationError, match="reliable"):
        calculate_opening(
            replace(base, stops=(replace(base.stops[0], day=0), *base.stops[1:])),
            _query(),
            today=_now(),
        )
    # A bad day marker after boarding does not change the origin-day calculation.
    assert calculate_opening(
        replace(base, stops=(*base.stops[:2], replace(base.stops[2], day=1))),
        _query(),
        today=_now(),
    ) == calculate_opening(base, _query(), today=_now())
    prior_stop = replace(base.stops[0], station_code="TSI", day=3)
    with pytest.raises(ArpValidationError, match="inconsistent"):
        calculate_opening(
            replace(base, stops=(base.stops[0], prior_stop, base.stops[1], base.stops[2])),
            _query(),
            today=_now(),
        )


@pytest.mark.anyio
async def test_train_suggestion_proxy_normalizes_and_caches() -> None:
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        assert request.url.params["term"] == "pothigai"
        assert request.url.params["q"] == "suggst"
        return httpx.Response(
            200,
            text=json.dumps(
                [
                    {"number": "12662", "name": "POTHIGAI EXP"},
                    {"number": "bad", "name": "Invalid"},
                ]
            ),
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        client = TrainSuggestionClient(http)
        assert await client.suggest("pothigai") == [{"number": "12662", "name": "POTHIGAI EXP"}]
        assert await client.suggest("POTHIGAI") == [{"number": "12662", "name": "POTHIGAI EXP"}]
    assert calls == 1
    with pytest.raises(ArpValidationError):
        await client.suggest("/")


class _Snapshot:
    def __init__(self, ref: _Document, data: dict[str, Any] | None) -> None:
        self.reference = ref
        self.id = ref.id
        self._data = data
        self.exists = data is not None
        self.update_time = datetime.now(UTC)

    def to_dict(self) -> dict[str, Any] | None:
        return self._data


class _Document:
    def __init__(self, db: _Db, path: str) -> None:
        self.db = db
        self.path = path
        self.id = path.rsplit("/", 1)[-1]

    def collection(self, name: str) -> _Collection:
        return _Collection(self.db, f"{self.path}/{name}")

    async def get(self) -> _Snapshot:
        return _Snapshot(self, self.db.data.get(self.path))

    async def set(self, data: dict[str, Any]) -> None:
        self.db.data[self.path] = data

    async def update(self, data: dict[str, Any], **kwargs: Any) -> None:
        del kwargs
        self.db.data[self.path].update(data)

    async def delete(self) -> None:
        self.db.data.pop(self.path, None)


class _Collection:
    def __init__(self, db: _Db, path: str, *, group: bool = False) -> None:
        self.db = db
        self.path = path
        self.group = group
        self.filters: list[Any] = []
        self.limit_count: int | None = None

    def document(self, doc_id: str) -> _Document:
        return _Document(self.db, f"{self.path}/{doc_id}")

    def where(self, *, filter: Any) -> _Collection:
        self.filters.append(filter)
        return self

    def order_by(self, field: str) -> _Collection:
        del field
        return self

    def limit(self, limit: int) -> _Collection:
        self.limit_count = limit
        return self

    async def get(self) -> list[_Snapshot]:
        docs = []
        for path, data in self.db.data.items():
            if self.group:
                if f"/{self.path}/" not in path:
                    continue
            elif (
                not path.startswith(f"{self.path}/") or path.count("/") != self.path.count("/") + 1
            ):
                continue
            if all(
                (
                    data.get(f.field_path) == f.value
                    if f.op_string == "=="
                    else data.get(f.field_path) <= f.value
                )
                for f in self.filters
            ):
                docs.append(_Snapshot(_Document(self.db, path), data))
        return docs[: self.limit_count]

    async def stream(self) -> Any:
        for doc in await self.get():
            yield doc


class _Db:
    def __init__(self) -> None:
        self.data: dict[str, dict[str, Any]] = {}

    def collection(self, name: str) -> _Collection:
        return _Collection(self, name)

    def collection_group(self, name: str) -> _Collection:
        return _Collection(self, name, group=True)


@pytest.mark.anyio
async def test_arp_flow_create_dispatch_notify_and_delete() -> None:
    db = _Db()
    schedule = MagicMock()
    schedule.get_schedule = AsyncMock(return_value=_schedule())
    provider = MagicMock()
    provider.fetch = AsyncMock(
        return_value=AvailabilityObservation.success(
            AvailabilitySnapshot(AvailabilityStatus.UNKNOWN, "", _now())
        )
    )
    outbox = MagicMock()
    outbox.save_notification = AsyncMock(return_value=True)
    service = ArpService(db, provider, outbox, schedule)
    query = _query()
    preview = await service.preview(query, now=_now())
    assert preview["verification"] == "not_observed"
    created = await service.create("user-a", query, now=_now())
    assert created["status"] == "active"
    assert len(await service.list_for_user("user-a")) == 1
    opening = datetime.fromisoformat(created["expected_open_at"])
    provider.fetch = AsyncMock(
        return_value=AvailabilityObservation.success(
            AvailabilitySnapshot(AvailabilityStatus.AVAILABLE, "AVAILABLE 12", opening)
        )
    )
    assert await service.dispatch_due(now=opening) == 1
    assert outbox.save_notification.await_count == 1
    message = outbox.save_notification.await_args.args[0]
    assert message.title == "Bookings opened for Pothigai Express on 01 Mar 2027."
    assert message.body.startswith("Current availability: AVAILABLE 12 (SL).")
    assert db.data[f"arpGroups/{created['id']}"]["status"] == "done"
    assert (await service.list_for_user("user-a"))[0]["status"] == "completed"
    assert await service.delete("user-a", created["id"])
    assert not await service.delete("user-a", created["id"])


@pytest.mark.anyio
async def test_arp_preview_detects_open_and_provider_failure() -> None:
    schedule = MagicMock()
    schedule.get_schedule = AsyncMock(return_value=_schedule())
    provider = MagicMock()
    provider.fetch = AsyncMock(
        return_value=AvailabilityObservation.success(
            AvailabilitySnapshot(AvailabilityStatus.WAITLIST, "WL 12", _now(), 12)
        )
    )
    service = ArpService(_Db(), provider, MagicMock(), schedule)
    assert (await service.preview(_query(), now=_now()))["verification"] == "already_open"
    provider.fetch.return_value = AvailabilityObservation.failed(ProviderFailure.TIMEOUT)
    assert (await service.preview(_query(), now=_now()))["verification"] == "unverified"
    provider.fetch.return_value = AvailabilityObservation.success(
        AvailabilitySnapshot(AvailabilityStatus.UNKNOWN, "", _now())
    )
    passed_query = _query(journey_date=date(2027, 2, 15))
    assert (await service.preview(passed_query, now=_now()))["verification"] == "not_observed"
    assert (await service.create("owner", passed_query, now=_now()))["status"] == "active"


@pytest.mark.anyio
async def test_nonstandard_train_checks_current_status_and_retries_at_morning() -> None:
    db = _Db()
    schedule = MagicMock()
    schedule.get_schedule = AsyncMock(return_value=_schedule(train_type="TOD"))
    provider = MagicMock()
    provider.fetch = AsyncMock(return_value=AvailabilityObservation.failed(ProviderFailure.TIMEOUT))
    outbox = MagicMock()
    outbox.save_notification = AsyncMock(return_value=True)
    service = ArpService(db, provider, outbox, schedule)
    query = _query()
    preview = await service.preview(query, now=_now())
    assert preview["standard_arp"] is False
    assert preview["verification"] == "unverified"
    created = await service.create("owner", query, now=_now())
    group = db.collection("arpGroups").document(created["id"])
    data = db.data[group.path]
    opening = data["openingAt"]
    assert data["nextCheckAt"] == opening
    await service._check_group(group, data, opening)
    assert db.data[group.path]["nextCheckAt"] == opening + timedelta(minutes=5)
    outbox.save_notification.assert_not_awaited()
    provider.fetch.return_value = AvailabilityObservation.success(
        AvailabilitySnapshot(AvailabilityStatus.UNKNOWN, "", opening)
    )
    await service._check_group(group, db.data[group.path], opening + timedelta(minutes=5))
    assert db.data[group.path]["nextCheckAt"].astimezone(IST).hour == 8
    assert (
        db.data[group.path]["nextCheckAt"].astimezone(IST).date() > opening.astimezone(IST).date()
    )
    outbox.save_notification.assert_not_awaited()
    provider.fetch.return_value = AvailabilityObservation.success(
        AvailabilitySnapshot(AvailabilityStatus.REGRET, "REGRET", opening)
    )
    assert (await service.preview(query, now=_now()))["verification"] == "already_open"
    await service._check_group(group, db.data[group.path], db.data[group.path]["nextCheckAt"])
    assert outbox.save_notification.await_count == 1
    message = outbox.save_notification.await_args.args[0]
    assert message.body.startswith("Current availability: REGRET (SL).")


@pytest.mark.anyio
async def test_reminder_saved_during_opening_day_retries_failed_preview_in_five_minutes() -> None:
    db = _Db()
    schedule = MagicMock()
    schedule.get_schedule = AsyncMock(return_value=_schedule(train_type="TOD"))
    provider = MagicMock()
    provider.fetch = AsyncMock(return_value=AvailabilityObservation.failed(ProviderFailure.TIMEOUT))
    service = ArpService(db, provider, MagicMock(), schedule)
    opening = calculate_opening(_schedule(train_type="TOD"), _query(), today=_now())
    now = opening + timedelta(minutes=3)
    created = await service.create("owner", _query(), now=now)
    group = db.data[f"arpGroups/{created['id']}"]
    assert group["nextCheckAt"] == now + timedelta(minutes=5)


@pytest.mark.anyio
async def test_suggestions_reject_malformed_and_oversized_responses() -> None:
    for body in (json.dumps({"number": "12662"}), " " * 100_001):

        def handler(request: httpx.Request, payload: str = body) -> httpx.Response:
            return httpx.Response(200, text=payload)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            with pytest.raises(ValueError):
                await TrainSuggestionClient(http).suggest("ten")


@pytest.mark.anyio
async def test_suggestions_own_transport_and_bound_cache() -> None:
    response = httpx.Response(
        200,
        text='[{"number":"12662","name":"Pothigai"}]',
        request=httpx.Request("GET", "https://m.etrain.info/majax.php"),
    )
    mock_client = MagicMock()
    mock_client.get = AsyncMock(return_value=response)
    mock_client.aclose = AsyncMock()
    with patch("trainwatch.services.arp.httpx.AsyncClient", return_value=mock_client):
        client = TrainSuggestionClient()
        client._cache = {str(i): (0, []) for i in range(256)}
        assert (await client.suggest("ten"))[0]["number"] == "12662"
        assert len(client._cache) == 1
    mock_client.aclose.assert_awaited_once()


@pytest.mark.anyio
async def test_arp_details_and_create_rejections() -> None:
    schedule = MagicMock()
    schedule.get_schedule = AsyncMock(return_value=_schedule())
    provider = MagicMock()
    service = ArpService(_Db(), provider, MagicMock(), schedule)
    with pytest.raises(ArpValidationError, match="valid train"):
        await service.train_details("bad")
    details = await service.train_details("12662")
    assert details["supported"] and details["stops"][0]["code"] == "SCT"
    provider.fetch = AsyncMock(
        return_value=AvailabilityObservation.success(
            AvailabilitySnapshot(AvailabilityStatus.WAITLIST, "WL 3", _now(), 3)
        )
    )
    with pytest.raises(ArpValidationError, match="already visible"):
        await service.create("user-a", _query(), now=_now())
    provider.fetch.return_value = AvailabilityObservation.failed(ProviderFailure.TIMEOUT)
    assert (await service.create("user-a", _query(), now=_now()))["status"] == "active"
    with pytest.raises(ArpValidationError, match="Invalid reminder"):
        await service.delete("user-a", "bad")


@pytest.mark.anyio
async def test_arp_existing_group_and_empty_subscribers() -> None:
    db = _Db()
    schedule = MagicMock()
    schedule.get_schedule = AsyncMock(return_value=_schedule())
    provider = MagicMock()
    provider.fetch = AsyncMock(
        return_value=AvailabilityObservation.success(
            AvailabilitySnapshot(AvailabilityStatus.UNKNOWN, "", _now())
        )
    )
    service = ArpService(db, provider, MagicMock(), schedule)
    query = _query()
    group_id = service._group_id(query)
    db.data[f"arpGroups/{group_id}"] = {"status": "done"}
    assert (await service.create("user-a", query, now=_now()))["status"] == "active"
    db.data[f"arpGroups/{group_id}"]["status"] = "active"
    await service.create("user-a", query, now=_now())
    assert db.data[f"arpGroups/{group_id}"]["status"] == "active"
    await service.delete("user-a", group_id)
    group = _Document(db, f"arpGroups/{group_id}")
    await service._check_group(group, {}, _now())
    assert db.data[group.path]["status"] == "done"


@pytest.mark.anyio
async def test_existing_groups_extend_monitoring_without_resending_open_alert() -> None:
    db = _Db()
    schedule = MagicMock()
    schedule.get_schedule = AsyncMock(return_value=_schedule())
    provider = MagicMock()
    provider.fetch = AsyncMock(
        return_value=AvailabilityObservation.success(
            AvailabilitySnapshot(AvailabilityStatus.UNKNOWN, "", _now())
        )
    )
    service = ArpService(db, provider, MagicMock(), schedule)
    query = _query()
    group_path = f"arpGroups/{service._group_id(query)}"
    opening = calculate_opening(_schedule(), query, today=_now())
    db.data[group_path] = {"status": "done", "lastStatus": "AVAILABLE"}
    with pytest.raises(ArpValidationError, match="already been observed"):
        await service.create("owner", query, now=_now())
    db.data[group_path] = {"status": "active", "stopAt": opening + timedelta(days=2)}
    assert (await service.create("owner", query, now=_now()))["status"] == "active"
    assert db.data[group_path]["stopAt"] > opening + timedelta(days=2)


@pytest.mark.anyio
async def test_arp_limits_active_reminders_per_account_but_allows_resave() -> None:
    db = _Db()
    schedule = MagicMock()
    schedule.get_schedule = AsyncMock(return_value=_schedule())
    provider = MagicMock()
    provider.fetch = AsyncMock(
        return_value=AvailabilityObservation.success(
            AvailabilitySnapshot(AvailabilityStatus.UNKNOWN, "", _now())
        )
    )
    service = ArpService(db, provider, MagicMock(), schedule)
    query = _query()
    group_id = service._group_id(query)
    for number in range(20):
        db.data[f"users/user-a/arpReminders/other-{number}"] = {"status": "active"}
    with pytest.raises(ArpValidationError, match="up to 20"):
        await service.create("user-a", query, now=_now())
    db.data[f"users/user-a/arpReminders/{group_id}"] = {"status": "active"}
    assert (await service.create("user-a", query, now=_now()))["id"] == group_id


@pytest.mark.anyio
async def test_arp_unknown_retries_then_expires_without_false_positive() -> None:
    db = _Db()
    schedule = MagicMock()
    schedule.get_schedule = AsyncMock(return_value=_schedule())
    provider = MagicMock()
    provider.fetch = AsyncMock(
        return_value=AvailabilityObservation.success(
            AvailabilitySnapshot(AvailabilityStatus.UNKNOWN, "", _now())
        )
    )
    outbox = MagicMock()
    outbox.save_notification = AsyncMock(return_value=True)
    service = ArpService(db, provider, outbox, schedule)
    created = await service.create("user-a", _query(), now=_now())
    opening = datetime.fromisoformat(created["expected_open_at"])
    group_path = f"arpGroups/{created['id']}"
    # A premature worker must not notify the user.
    await service._check_group(
        _Document(db, group_path), db.data[group_path], opening - timedelta(minutes=1)
    )
    assert outbox.save_notification.await_count == 0
    assert db.data[group_path]["status"] == "active"
    await service._check_group(_Document(db, group_path), db.data[group_path], opening)
    assert outbox.save_notification.await_count == 0
    assert db.data[group_path]["status"] == "active"
    await service._check_group(
        _Document(db, group_path), db.data[group_path], db.data[group_path]["stopAt"]
    )
    assert db.data[group_path]["status"] == "done"
    assert (await service.list_for_user("user-a"))[0]["status"] == "expired"


@pytest.mark.anyio
async def test_arp_dispatch_isolates_claim_and_check_failures() -> None:
    db = _Db()
    service = ArpService(db, MagicMock(), MagicMock())
    now = _now()
    for item in ("a", "b"):
        db.data[f"arpGroups/{item}"] = {"status": "active", "nextCheckAt": now}
    original_update = _Document.update

    async def failing_claim(doc: _Document, data: dict[str, Any], **kwargs: Any) -> None:
        if doc.id == "a":
            raise RuntimeError("lease lost")
        await original_update(doc, data, **kwargs)

    with (
        patch.object(_Document, "update", failing_claim),
        patch.object(
            service, "_check_group", new=AsyncMock(side_effect=RuntimeError("provider down"))
        ),
    ):
        assert await service.dispatch_due(now=now) == 1


@pytest.mark.anyio
async def test_arp_dispatch_limits_concurrent_provider_checks() -> None:
    db = _Db()
    now = _now()
    for index in range(12):
        db.data[f"arpGroups/{index}"] = {"status": "active", "nextCheckAt": now}
    service = ArpService(db, MagicMock(), MagicMock())
    active = peak = 0

    async def check(*args: Any) -> None:
        nonlocal active, peak
        active += 1
        peak = max(peak, active)
        await asyncio.sleep(0.001)
        active -= 1

    with patch.object(service, "_check_group", side_effect=check):
        assert await service.dispatch_due(now=now) == 12
    assert peak == 5


@pytest.mark.anyio
async def test_arp_skips_bad_subscriber_owner() -> None:
    db = _Db()
    outbox = MagicMock()
    outbox.save_notification = AsyncMock()
    service = ArpService(db, MagicMock(), outbox)
    fake = MagicMock()
    fake.to_dict.return_value = {"ownerId": ""}
    await service._notify([fake], "group", "expected", _now(), _query(), "title", "body")
    outbox.save_notification.assert_not_awaited()
