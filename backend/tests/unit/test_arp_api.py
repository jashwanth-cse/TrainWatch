"""Authenticated API contract for ARP reminder routes."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from tests.asgi import request
from trainwatch.config import AppSettings
from trainwatch.infrastructure.train_api.cdn_schedule import TrainScheduleError
from trainwatch.main import create_app
from trainwatch.ports.identity import AuthenticatedUser
from trainwatch.services.arp import ArpValidationError

_HEADERS = {"Authorization": "Bearer token", "X-Firebase-AppCheck": "app"}
_BODY = {
    "train_number": "12662",
    "source": "RJPM",
    "destination": "MS",
    "journey_date": "2027-03-01",
    "travel_class": "SL",
}


def _app(service: object | None = None, suggestions: object | None = None):  # type: ignore[no-untyped-def]
    verifier = MagicMock()
    verifier.verify = AsyncMock(return_value=AuthenticatedUser(uid="owner-a"))
    app = create_app(
        AppSettings(app_env="test"),
        token_verifier=verifier,
        arp_service=service,
        train_suggestion_service=suggestions,
        app_check_verifier=lambda token: {"sub": "allowed-app"},
    )
    app.state.settings = AppSettings(app_env="staging", app_check_allowed_app_ids=("allowed-app",))
    return app


@pytest.mark.anyio
async def test_arp_api_requires_tokens_and_configured_services() -> None:
    app = _app()
    assert (await request(app, "GET", "/api/v1/arp/trains/suggest?query=ten")).status_code == 401
    assert (
        await request(app, "GET", "/api/v1/arp/trains/suggest?query=ten", headers=_HEADERS)
    ).status_code == 503
    assert (await request(app, "GET", "/api/v1/arp/reminders", headers=_HEADERS)).status_code == 503


@pytest.mark.anyio
async def test_arp_api_happy_path_and_owner_scope() -> None:
    service = MagicMock()
    service.train_details = AsyncMock(return_value={"train_number": "12662", "stops": []})
    service.preview = AsyncMock(return_value={"verification": "not_observed"})
    service.create = AsyncMock(return_value={"id": "a" * 64})
    service.list_for_user = AsyncMock(return_value=[{"id": "a" * 64}])
    service.delete = AsyncMock(return_value=True)
    suggestions = MagicMock()
    suggestions.suggest = AsyncMock(return_value=[{"number": "12662", "name": "POTHIGAI"}])
    app = _app(service, suggestions)
    assert (
        await request(app, "GET", "/api/v1/arp/trains/suggest?query=ten", headers=_HEADERS)
    ).status_code == 200
    assert (
        await request(app, "GET", "/api/v1/arp/trains/12662", headers=_HEADERS)
    ).status_code == 200
    assert (
        await request(app, "POST", "/api/v1/arp/preview", headers=_HEADERS, json_body=_BODY)
    ).status_code == 200
    assert (
        await request(app, "POST", "/api/v1/arp/reminders", headers=_HEADERS, json_body=_BODY)
    ).status_code == 201
    assert (await request(app, "GET", "/api/v1/arp/reminders", headers=_HEADERS)).status_code == 200
    assert (
        await request(app, "DELETE", f"/api/v1/arp/reminders/{'a' * 64}", headers=_HEADERS)
    ).status_code == 204
    service.list_for_user.assert_awaited_with("owner-a")
    service.delete.assert_awaited_with("owner-a", "a" * 64)


@pytest.mark.anyio
async def test_arp_api_rejects_validation_and_provider_failures() -> None:
    service = MagicMock()
    suggestions = MagicMock()
    service.train_details = AsyncMock(side_effect=ArpValidationError("Invalid train"))
    service.preview = AsyncMock(side_effect=ArpValidationError("Not supported"))
    service.create = AsyncMock(side_effect=ArpValidationError("Already open"))
    service.delete = AsyncMock(return_value=False)
    suggestions.suggest = AsyncMock(side_effect=ArpValidationError("Invalid query"))
    app = _app(service, suggestions)
    assert (
        await request(app, "GET", "/api/v1/arp/trains/suggest?query=%2F", headers=_HEADERS)
    ).status_code == 422
    assert (
        await request(app, "GET", "/api/v1/arp/trains/12662", headers=_HEADERS)
    ).status_code == 422
    assert (
        await request(app, "POST", "/api/v1/arp/preview", headers=_HEADERS, json_body=_BODY)
    ).status_code == 422
    assert (
        await request(app, "POST", "/api/v1/arp/reminders", headers=_HEADERS, json_body=_BODY)
    ).status_code == 422
    assert (
        await request(app, "DELETE", f"/api/v1/arp/reminders/{'a' * 64}", headers=_HEADERS)
    ).status_code == 404
    bad = {**_BODY, "source": "RJPM/"}
    assert (
        await request(app, "POST", "/api/v1/arp/preview", headers=_HEADERS, json_body=bad)
    ).status_code == 422

    service.train_details.side_effect = TrainScheduleError("down")
    service.preview.side_effect = TrainScheduleError("down")
    service.create.side_effect = TrainScheduleError("down")
    suggestions.suggest.side_effect = RuntimeError("upstream down")
    assert (
        await request(app, "GET", "/api/v1/arp/trains/suggest?query=ten", headers=_HEADERS)
    ).status_code == 503
    assert (
        await request(app, "GET", "/api/v1/arp/trains/12662", headers=_HEADERS)
    ).status_code == 503
    assert (
        await request(app, "POST", "/api/v1/arp/preview", headers=_HEADERS, json_body=_BODY)
    ).status_code == 503
    assert (
        await request(app, "POST", "/api/v1/arp/reminders", headers=_HEADERS, json_body=_BODY)
    ).status_code == 503


@pytest.mark.anyio
async def test_arp_api_rejects_invalid_reminder_id() -> None:
    service = MagicMock()
    service.delete = AsyncMock(side_effect=ArpValidationError("Invalid reminder ID"))
    app = _app(service)
    assert (
        await request(app, "DELETE", "/api/v1/arp/reminders/bad", headers=_HEADERS)
    ).status_code == 422


@pytest.mark.anyio
async def test_scheduler_runs_arp_after_existing_seat_dispatcher() -> None:
    dispatcher = MagicMock()
    dispatcher.dispatch_due_jobs = AsyncMock(return_value=2)
    arp = MagicMock()
    arp.dispatch_due = AsyncMock(return_value=1)
    app = create_app(AppSettings(app_env="test"), dispatcher_service=dispatcher, arp_service=arp)
    response = await request(app, "POST", "/api/v1/internal/dispatch")
    assert response.status_code == 200
    assert response.json() == {"dispatched": 3}
    dispatcher.dispatch_due_jobs.assert_awaited_once()
    arp.dispatch_due.assert_awaited_once()


@pytest.mark.anyio
async def test_scheduler_keeps_seat_dispatch_available_when_arp_fails() -> None:
    dispatcher = MagicMock()
    dispatcher.dispatch_due_jobs = AsyncMock(return_value=2)
    arp = MagicMock()
    arp.dispatch_due = AsyncMock(side_effect=RuntimeError("ARP unavailable"))
    app = create_app(AppSettings(app_env="test"), dispatcher_service=dispatcher, arp_service=arp)
    response = await request(app, "POST", "/api/v1/internal/dispatch")
    assert response.status_code == 200
    assert response.json() == {"dispatched": 2}


def test_staging_factory_accepts_injected_arp_and_suggestion_services() -> None:
    with patch(
        "trainwatch.infrastructure.firestore.client.create_firestore_client",
        return_value=MagicMock(),
    ):
        app = create_app(
            AppSettings(app_env="staging"),
            token_verifier=MagicMock(),
            watch_repository=MagicMock(),
            device_repository=None,
            dispatcher_service=MagicMock(),
            notification_dispatcher_service=MagicMock(),
            account_deletion_service=MagicMock(),
            arp_service=MagicMock(),
            train_suggestion_service=MagicMock(),
        )
    assert app.state.arp_service is not None
    assert app.state.train_suggestion_service is not None
