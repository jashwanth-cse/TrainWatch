"""Offline checks for the mobile App Check and Firebase identity boundary."""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

from tests.asgi import request
from trainwatch.api.app_check import verify_firebase_app_check_token
from trainwatch.config import AppSettings
from trainwatch.main import create_app


@pytest.mark.anyio
async def test_mobile_routes_require_both_app_attestation_and_user_identity() -> None:
    seen: list[str] = []

    def verify(token: str) -> dict[str, str]:
        seen.append(token)
        if token != "attested-app":
            raise ValueError("invalid")
        return {"sub": "firebase-android-app"}

    app = create_app(AppSettings(app_env="test"), app_check_verifier=verify)
    app.state.settings = AppSettings(
        app_env="staging",
        project_id="trainwatch",
        app_check_allowed_app_ids=("firebase-android-app",),
    )

    for method, path in [
        ("GET", "/api/v1/watches"),
        ("PUT", "/api/v1/devices/device-1"),
        ("POST", "/api/v1/trains/smart-routes"),
    ]:
        missing = await request(app, method, path)
        assert missing.status_code == 401
        assert missing.json()["error"]["code"] == "invalid_app"

        invalid = await request(app, method, path, headers={"X-Firebase-AppCheck": "bad"})
        assert invalid.status_code == 401
        assert invalid.json()["error"]["code"] == "invalid_app"

        no_user = await request(app, method, path, headers={"X-Firebase-AppCheck": "attested-app"})
        assert no_user.status_code == 401
        assert no_user.json()["error"]["code"] == "unauthorized"

    assert seen == ["bad", "attested-app"] * 3

    oversized = await request(
        app,
        "GET",
        "/api/v1/watches",
        headers={"X-Firebase-AppCheck": "x" * 8193},
    )
    assert oversized.status_code == 401
    assert len(seen) == 6

    app.state.settings = AppSettings(
        app_env="staging", project_id="trainwatch", app_check_allowed_app_ids=("other-app",)
    )
    wrong_app = await request(
        app, "GET", "/api/v1/watches", headers={"X-Firebase-AppCheck": "attested-app"}
    )
    assert wrong_app.status_code == 401
    app.state.settings = AppSettings(app_env="test")
    local = await request(app, "GET", "/api/v1/watches")
    assert local.status_code == 401
    assert local.json()["error"]["code"] == "unauthorized"


def test_firebase_app_check_uses_admin_verifier(monkeypatch: pytest.MonkeyPatch) -> None:
    import sys

    check = MagicMock()
    firebase_admin = MagicMock(_apps=[])
    firebase_admin.app_check = check
    monkeypatch.setitem(sys.modules, "firebase_admin", firebase_admin)
    monkeypatch.setitem(sys.modules, "firebase_admin.app_check", check)
    verify_firebase_app_check_token("synthetic-token")
    firebase_admin.initialize_app.assert_called_once()
    check.verify_token.assert_called_once_with("synthetic-token")
    firebase_admin._apps = ["default"]
    verify_firebase_app_check_token("second-token")
    firebase_admin.initialize_app.assert_called_once()
