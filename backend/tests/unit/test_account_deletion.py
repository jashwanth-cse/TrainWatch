"""Account deletion must be owner scoped and remove push destinations first."""

import sys
from unittest.mock import AsyncMock, MagicMock

import pytest

from tests.asgi import request
from trainwatch.config import AppSettings
from trainwatch.main import create_app
from trainwatch.ports.identity import AuthenticatedUser
from trainwatch.services.account_deletion import UserDataDeletionService


@pytest.mark.anyio
async def test_deletion_service_removes_owned_records_before_auth() -> None:
    operations: list[str] = []
    client = MagicMock()
    user_ref = client.collection.return_value.document.return_value

    async def delete_device() -> None:
        operations.append("device")

    async def delete_reminder() -> None:
        operations.append("reminder")

    async def delete_arp_reminder() -> None:
        operations.append("arp_reminder")

    async def delete_outbox() -> None:
        operations.append("outbox")

    collections = []
    for operation in (delete_device, delete_reminder, delete_arp_reminder, delete_outbox):
        item = MagicMock()
        item.reference.delete = AsyncMock(side_effect=operation)
        collection = MagicMock()
        collection.limit.return_value.get = AsyncMock(side_effect=[[item], []])
        collections.append(collection)
    user_ref.collection.side_effect = collections[:3]
    client.collection.return_value.where.return_value = collections[3]
    user_ref.delete = AsyncMock(side_effect=lambda: operations.append("user_doc"))

    service = UserDataDeletionService(client, lambda uid: operations.append(f"auth:{uid}"))
    await service.delete_account("owner-1")

    assert operations == [
        "device",
        "reminder",
        "arp_reminder",
        "outbox",
        "user_doc",
        "auth:owner-1",
    ]
    assert user_ref.collection.call_args_list[0].args == ("devices",)
    assert user_ref.collection.call_args_list[1].args == ("reminders",)
    assert user_ref.collection.call_args_list[2].args == ("arpReminders",)
    client.collection.return_value.document.assert_called_once_with("owner-1")


@pytest.mark.anyio
async def test_account_endpoint_requires_app_check_and_identity() -> None:
    verifier = MagicMock()
    verifier.verify = AsyncMock(return_value=AuthenticatedUser(uid="owner-1"))
    deletion = MagicMock()
    deletion.delete_account = AsyncMock()
    app = create_app(
        AppSettings(app_env="test"),
        token_verifier=verifier,
        account_deletion_service=deletion,
        app_check_verifier=lambda token: {"sub": "allowed-app"},
    )
    app.state.settings = AppSettings(app_env="staging", app_check_allowed_app_ids=("allowed-app",))
    assert (await request(app, "DELETE", "/api/v1/users/me")).status_code == 401
    missing_identity = await request(
        app, "DELETE", "/api/v1/users/me", headers={"X-Firebase-AppCheck": "ok"}
    )
    assert missing_identity.status_code == 401
    response = await request(
        app,
        "DELETE",
        "/api/v1/users/me",
        headers={"X-Firebase-AppCheck": "ok", "Authorization": "Bearer valid-token"},
    )
    assert response.status_code == 204
    deletion.delete_account.assert_awaited_once_with("owner-1")


@pytest.mark.anyio
async def test_deletion_rejects_invalid_account_identifier() -> None:
    service = UserDataDeletionService(MagicMock(), lambda uid: None)
    for uid in ("", "bad/uid", "x" * 129):
        with pytest.raises(ValueError, match="Invalid account identifier"):
            await service.delete_account(uid)


@pytest.mark.anyio
async def test_account_endpoint_reports_unavailable_deletion_service() -> None:
    verifier = MagicMock()
    verifier.verify = AsyncMock(return_value=AuthenticatedUser(uid="owner-1"))
    app = create_app(
        AppSettings(app_env="test"),
        token_verifier=verifier,
        app_check_verifier=lambda token: {"sub": "allowed-app"},
    )
    app.state.settings = AppSettings(app_env="staging", app_check_allowed_app_ids=("allowed-app",))
    response = await request(
        app,
        "DELETE",
        "/api/v1/users/me",
        headers={"X-Firebase-AppCheck": "ok", "Authorization": "Bearer valid-token"},
    )
    assert response.status_code == 503


def test_firebase_auth_user_deletion_initializes_and_ignores_missing_user(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    initialized: list[str] = []
    deleted: list[str] = []
    fake_firebase = MagicMock()
    fake_auth = MagicMock()
    fake_firebase._apps = {}
    fake_firebase.auth = fake_auth
    fake_firebase.initialize_app.side_effect = lambda: initialized.append("initialized")
    fake_auth.delete_user.side_effect = lambda uid: deleted.append(uid)
    monkeypatch.setitem(sys.modules, "firebase_admin", fake_firebase)
    monkeypatch.setitem(sys.modules, "firebase_admin.auth", fake_auth)
    UserDataDeletionService._delete_firebase_auth_user("owner-1")
    assert initialized == ["initialized"]
    assert deleted == ["owner-1"]

    fake_firebase._apps = {"default": object()}

    class MissingUserError(Exception):
        pass

    fake_auth.UserNotFoundError = MissingUserError
    fake_auth.delete_user.side_effect = MissingUserError("missing")
    UserDataDeletionService._delete_firebase_auth_user("owner-1")
