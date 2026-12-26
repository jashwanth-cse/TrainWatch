"""Advance reservation reminders, isolated from seat threshold alerts."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import re
import time
from datetime import UTC, date, datetime, timedelta
from datetime import time as clock_time
from itertools import pairwise
from typing import Any

import httpx
from google.cloud.firestore_v1 import LastUpdateOption
from google.cloud.firestore_v1.base_query import FieldFilter

from trainwatch.domain.availability import AvailabilityStatus
from trainwatch.domain.watch import IST, TrainQuery
from trainwatch.infrastructure.train_api.cdn_schedule import CdnScheduleClient, TrainSchedule
from trainwatch.ports.notifications import NotificationOutboxItem

_LOG = logging.getLogger(__name__)
_TERM = re.compile(r"[A-Za-z0-9][A-Za-z0-9 .-]{1,31}")
_SUPPORTED_TYPES = frozenset({"SUF", "MEX", "RAJ", "SHT", "VNDB", "DRNT", "EXPRESS"})
_SHORT_ARP_EXCEPTIONS = frozenset({"12279", "12280", "12419", "12420"})
_POSITIVE = frozenset(
    {AvailabilityStatus.AVAILABLE, AvailabilityStatus.RAC, AvailabilityStatus.WAITLIST}
)


class ArpValidationError(ValueError):
    """A reminder cannot safely be created for this train and journey."""


def calculate_opening(schedule: TrainSchedule, query: TrainQuery, *, today: datetime) -> datetime:
    """Use origin departure date, even when the rider boards on Day 2 or later."""
    if schedule.train_no != query.train_number or len(schedule.stops) < 2:
        raise ArpValidationError("A verified train schedule is unavailable")
    if schedule.train_type not in _SUPPORTED_TYPES or schedule.train_no in _SHORT_ARP_EXCEPTIONS:
        raise ArpValidationError("This train's advance reservation period is not yet supported")
    if schedule.classes and query.travel_class not in schedule.classes:
        raise ArpValidationError("This class is not listed for the selected train")
    try:
        subroute = schedule.get_subroute(query.source, query.destination)
    except ValueError as exc:
        raise ArpValidationError("The selected stations are not in train route order") from exc
    first_day = schedule.stops[0].day
    boarding_day = subroute[0].day
    boarding_index = next(
        index for index, stop in enumerate(schedule.stops) if stop.station_code == query.source
    )
    origin_to_boarding = schedule.stops[: boarding_index + 1]
    if (
        first_day < 1
        or boarding_day < first_day
        or any(stop.day < 1 for stop in origin_to_boarding)
    ):
        raise ArpValidationError("The schedule does not provide reliable journey days")
    if any(b.day < a.day for a, b in pairwise(origin_to_boarding)):
        raise ArpValidationError("The schedule has inconsistent journey days")
    origin_date = query.journey_date - timedelta(days=boarding_day - first_day)
    day_names = ("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN")
    if schedule.days_of_run and not any(
        day_names[origin_date.weekday()].startswith(day[:3]) for day in schedule.days_of_run
    ):
        raise ArpValidationError("The train is not scheduled to start on this date")
    opening = datetime.combine(origin_date - timedelta(days=60), clock_time(8, 2), IST)
    if query.journey_date <= today.astimezone(IST).date():
        raise ArpValidationError("Choose a future journey date")
    if opening > today.astimezone(IST) + timedelta(days=120):
        raise ArpValidationError("This journey is too far ahead to monitor")
    return opening.astimezone(UTC)


class TrainSuggestionClient:
    """Bounded, cached proxy for the train name/number suggestion source."""

    def __init__(self, http: httpx.AsyncClient | None = None) -> None:
        self._http = http
        self._cache: dict[str, tuple[float, list[dict[str, str]]]] = {}

    async def suggest(self, term: str) -> list[dict[str, str]]:
        term = term.strip()
        if not _TERM.fullmatch(term):
            raise ArpValidationError("Enter 2-32 letters or digits to search trains")
        key = term.lower()
        cached = self._cache.get(key)
        if cached and time.monotonic() - cached[0] < 300:
            return cached[1]
        owned = self._http is None
        client = self._http or httpx.AsyncClient(
            timeout=httpx.Timeout(5, connect=2), follow_redirects=False
        )
        try:
            response = await client.get(
                "https://m.etrain.info/majax.php",
                params={"q": "suggst", "type": "train", "term": term},
                headers={
                    "Accept": "application/json",
                    "X-Requested-With": "XMLHttpRequest",
                    "Referer": "https://m.etrain.info/train-schedule",
                },
            )
            response.raise_for_status()
            if len(response.content) > 100_000:
                raise ValueError("Suggestion response exceeded limit")
            raw = response.json()
            if not isinstance(raw, list):
                raise ValueError("Malformed suggestions")
            result = [
                {"number": item["number"], "name": item["name"][:100]}
                for item in raw[:20]
                if isinstance(item, dict)
                and isinstance(item.get("number"), str)
                and re.fullmatch(r"\d{4,5}", item["number"])
                and isinstance(item.get("name"), str)
            ]
            if len(self._cache) >= 256:
                self._cache.clear()
            self._cache[key] = (time.monotonic(), result)
            return result
        finally:
            if owned:
                await client.aclose()


class ArpService:
    """Shared-query ARP monitor with one provider check per exact journey query."""

    def __init__(
        self, firestore: Any, provider: Any, outbox: Any, schedule: CdnScheduleClient | None = None
    ) -> None:
        self._db = firestore
        self._provider = provider
        self._outbox = outbox
        self._schedule = schedule or CdnScheduleClient()

    @staticmethod
    def _group_id(query: TrainQuery) -> str:
        raw = json.dumps(
            [
                query.train_number,
                query.source,
                query.destination,
                query.journey_date.isoformat(),
                query.travel_class,
                "GN",
            ],
            separators=(",", ":"),
        )
        return hashlib.sha256(raw.encode()).hexdigest()

    async def train_details(self, train_number: str) -> dict[str, Any]:
        if not re.fullmatch(r"\d{4,5}", train_number):
            raise ArpValidationError("Select a valid train number")
        schedule = await self._schedule.get_schedule(train_number)
        return {
            "train_number": schedule.train_no,
            "train_name": schedule.train_name,
            "train_type": schedule.train_type,
            "supported": schedule.train_type in _SUPPORTED_TYPES
            and schedule.train_no not in _SHORT_ARP_EXCEPTIONS,
            "classes": list(schedule.classes),
            "stops": [
                {"code": stop.station_code, "name": stop.station_name, "day": stop.day}
                for stop in schedule.stops
                if stop.station_code
            ],
        }

    async def preview(self, query: TrainQuery, *, now: datetime | None = None) -> dict[str, Any]:
        now = now or datetime.now(UTC)
        schedule = await self._schedule.get_schedule(query.train_number)
        opening = calculate_opening(schedule, query, today=now)
        observation = await self._provider.fetch(query)
        if observation.snapshot and observation.snapshot.status in _POSITIVE:
            state = "already_open"
        elif observation.failure:
            state = "unverified"
        elif opening <= now:
            state = "opening_passed_unconfirmed"
        else:
            state = "not_observed"
        return {
            "train_number": query.train_number,
            "train_name": schedule.train_name,
            "source": query.source,
            "destination": query.destination,
            "journey_date": query.journey_date.isoformat(),
            "travel_class": query.travel_class,
            "expected_open_at": opening.isoformat(),
            "verification": state,
            "message": (
                "Expected opening based on the standard 60-day rule. "
                "Actual opening and delivery may vary."
            ),
        }

    async def create(
        self, uid: str, query: TrainQuery, *, now: datetime | None = None
    ) -> dict[str, Any]:
        now = now or datetime.now(UTC)
        preview = await self.preview(query, now=now)
        if preview["verification"] == "already_open":
            raise ArpValidationError("Booking is already visible for this journey")
        if preview["verification"] == "unverified":
            raise ArpValidationError("Availability could not be checked. Please retry")
        if preview["verification"] == "opening_passed_unconfirmed":
            raise ArpValidationError(
                "The expected opening has passed, but booking could not be confirmed"
            )
        group_id = self._group_id(query)
        group = self._db.collection("arpGroups").document(group_id)
        reminders = self._db.collection("users").document(uid).collection("arpReminders")
        reminder = reminders.document(group_id)
        prior_reminder = await reminder.get()
        if not prior_reminder.exists:
            active_reminders = (
                await reminders.where(
                    filter=FieldFilter("status", "==", "active")  # type: ignore[no-untyped-call]
                )
                .limit(20)
                .get()
            )
            if len(active_reminders) >= 20:
                raise ArpValidationError("You can save up to 20 active booking opening reminders")
        existing = await group.get()
        if existing.exists and (existing.to_dict() or {}).get("status") != "active":
            raise ArpValidationError("This opening is no longer being monitored")
        if not existing.exists:
            await group.set(
                {
                    "status": "active",
                    "nextCheckAt": datetime.fromisoformat(preview["expected_open_at"]),
                    "openingAt": datetime.fromisoformat(preview["expected_open_at"]),
                    "stopAt": datetime.fromisoformat(preview["expected_open_at"])
                    + timedelta(days=2),
                    "query": {
                        "train_number": query.train_number,
                        "source": query.source,
                        "destination": query.destination,
                        "journey_date": query.journey_date.isoformat(),
                        "travel_class": query.travel_class,
                        "quota": "GN",
                    },
                    "trainName": preview["train_name"],
                    "createdAt": now,
                }
            )
        record = {
            "id": group_id,
            "ownerId": uid,
            "status": "active",
            "createdAt": now,
            "expectedOpenAt": datetime.fromisoformat(preview["expected_open_at"]),
            "query": {
                "train_number": query.train_number,
                "source": query.source,
                "destination": query.destination,
                "journey_date": query.journey_date.isoformat(),
                "travel_class": query.travel_class,
            },
            "trainName": preview["train_name"],
        }
        await reminder.set(record)
        return {**preview, "id": group_id, "status": "active"}

    async def list_for_user(self, uid: str) -> list[dict[str, Any]]:
        docs = (
            await self._db.collection("users")
            .document(uid)
            .collection("arpReminders")
            .limit(100)
            .get()
        )
        return [doc.to_dict() or {} for doc in docs]

    async def delete(self, uid: str, group_id: str) -> bool:
        if not re.fullmatch(r"[a-f0-9]{64}", group_id):
            raise ArpValidationError("Invalid reminder ID")
        ref = (
            self._db.collection("users").document(uid).collection("arpReminders").document(group_id)
        )
        snap = await ref.get()
        if not snap.exists:
            return False
        await ref.delete()
        return True

    async def dispatch_due(self, *, now: datetime, limit: int = 20) -> int:
        query = (
            self._db.collection("arpGroups")
            .where(filter=FieldFilter("status", "==", "active"))  # type: ignore[no-untyped-call]
            .where(filter=FieldFilter("nextCheckAt", "<=", now))  # type: ignore[no-untyped-call]
            .order_by("nextCheckAt")
            .limit(limit)
        )
        groups = await query.get()
        count = 0
        for group in groups:
            data = group.to_dict() or {}
            try:
                await group.reference.update(
                    {"nextCheckAt": now + timedelta(minutes=5)},
                    option=LastUpdateOption(group.update_time),
                )
            except Exception:
                continue  # Another dispatcher claimed the group.
            count += 1
            try:
                await self._check_group(group.reference, data, now)
            except Exception as exc:
                _LOG.error("ARP group check failed: %s", type(exc).__name__)
        return count

    async def _check_group(self, ref: Any, data: dict[str, Any], now: datetime) -> None:
        group_id = ref.id
        subscribers = (
            self._db.collection_group("arpReminders")
            .where(filter=FieldFilter("id", "==", group_id))  # type: ignore[no-untyped-call]
            .where(filter=FieldFilter("status", "==", "active"))  # type: ignore[no-untyped-call]
        )
        active = [s async for s in subscribers.stream()]
        if not active:
            await ref.update({"status": "done", "nextCheckAt": now})
            return
        query_data = data["query"]
        query = TrainQuery(
            train_number=query_data["train_number"],
            source=query_data["source"],
            destination=query_data["destination"],
            journey_date=date.fromisoformat(query_data["journey_date"]),
            travel_class=query_data["travel_class"],
            quota="GN",
        )
        opening = data["openingAt"]
        observation = await self._provider.fetch(query)
        observed = observation.snapshot and observation.snapshot.status in _POSITIVE
        if observed:
            await self._notify(
                active,
                group_id,
                "observed",
                now,
                query,
                "Train booking status observed",
                f"{observation.snapshot.raw_availability} was observed for train "
                f"{query.train_number}. Verify current status on IRCTC before booking.",
            )
        elif now >= opening:
            await self._notify(
                active,
                group_id,
                "expected",
                now,
                query,
                "Train booking may be opening",
                f"Check IRCTC for train {query.train_number} on {query.journey_date}. "
                "Availability is not yet confirmed.",
            )
        done = bool(observed) or now >= data["stopAt"]
        if done:
            for offset in range(0, len(active), 20):
                await asyncio.gather(
                    *(
                        subscriber.reference.update(
                            {"status": "completed" if observed else "expired", "completedAt": now}
                        )
                        for subscriber in active[offset : offset + 20]
                    )
                )
        await ref.update(
            {
                "status": "done" if done else "active",
                "nextCheckAt": now if done else now + timedelta(minutes=30),
                "lastCheckedAt": now,
                "lastStatus": observation.snapshot.status.value
                if observation.snapshot
                else "ERROR",
            }
        )

    async def _notify(
        self,
        subscribers: list[Any],
        group_id: str,
        event: str,
        now: datetime,
        query: TrainQuery,
        title: str,
        body: str,
    ) -> None:
        async def save(subscriber: Any) -> None:
            uid = (subscriber.to_dict() or {}).get("ownerId")
            if not isinstance(uid, str) or not uid:
                return
            await self._outbox.save_notification(
                NotificationOutboxItem(
                    idempotency_key=f"arp:{event}:{group_id}:{uid}",
                    owner_id=uid,
                    watch_id=group_id,
                    title=title,
                    body=body,
                    created_at=now,
                    data={
                        "type": "arp_reminder",
                        "screen": "/arp",
                        "event": event,
                        "train_number": query.train_number,
                        "journey_date": query.journey_date.isoformat(),
                        "expires_at": (now + timedelta(hours=24)).isoformat(),
                    },
                )
            )

        for offset in range(0, len(subscribers), 20):
            await asyncio.gather(*(save(item) for item in subscribers[offset : offset + 20]))
