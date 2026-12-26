"""Owner-scoped deletion of an anonymous account's TrainWatch data."""

from __future__ import annotations

from collections.abc import Callable
from contextlib import suppress
from typing import Any

from google.cloud.firestore_v1.base_query import FieldFilter
from starlette.concurrency import run_in_threadpool


class UserDataDeletionService:
    """Remove owned records before deleting the Firebase Auth identity."""

    def __init__(self, client: Any, delete_auth_user: Callable[[str], None] | None = None) -> None:
        self._client = client
        self._delete_auth_user = delete_auth_user or self._delete_firebase_auth_user

    @staticmethod
    def _delete_firebase_auth_user(uid: str) -> None:
        import firebase_admin
        from firebase_admin import auth

        if not firebase_admin._apps:
            firebase_admin.initialize_app()
        with suppress(auth.UserNotFoundError):
            auth.delete_user(uid)

    async def _delete_collection(self, collection: Any) -> None:
        while True:
            docs = await collection.limit(200).get()
            if not docs:
                break
            for doc in docs:
                await doc.reference.delete()

    async def delete_account(self, uid: str) -> None:
        if not uid or "/" in uid or len(uid) > 128:
            raise ValueError("Invalid account identifier")
        user_ref = self._client.collection("users").document(uid)
        # Devices go first: the outbox dispatcher cannot send without an active token.
        await self._delete_collection(user_ref.collection("devices"))
        await self._delete_collection(user_ref.collection("reminders"))
        await self._delete_collection(user_ref.collection("arpReminders"))
        outbox = self._client.collection("notificationOutbox").where(
            filter=FieldFilter("ownerId", "==", uid)  # type: ignore[no-untyped-call]
        )
        await self._delete_collection(outbox)
        await user_ref.delete()
        # Revoke the identity last, so a partial failure can still be retried
        # by the authenticated owner without leaving an unreachable user record.
        await run_in_threadpool(self._delete_auth_user, uid)
