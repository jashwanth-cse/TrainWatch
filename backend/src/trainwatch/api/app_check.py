"""Firebase App Check boundary for requests from the mobile application."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from fastapi import Header, Request
from starlette.concurrency import run_in_threadpool

from trainwatch.api.errors import ApiError

MAX_APP_CHECK_TOKEN_LENGTH = 8192


def verify_firebase_app_check_token(token: str) -> dict[str, Any]:
    """Validate the signed token against the configured Firebase project."""
    import firebase_admin
    from firebase_admin import app_check

    if not firebase_admin._apps:
        firebase_admin.initialize_app()
    return app_check.verify_token(token)  # type: ignore[no-any-return]


async def require_app_check(
    request: Request,
    x_firebase_appcheck: str | None = Header(default=None, alias="X-Firebase-AppCheck"),
) -> None:
    """Reject missing or invalid app attestations before executing a mobile route."""
    if request.app.state.settings.app_env not in {"staging", "production"}:
        return
    if not x_firebase_appcheck or len(x_firebase_appcheck) > MAX_APP_CHECK_TOKEN_LENGTH:
        raise ApiError(status_code=401, code="invalid_app", message="App verification required")
    verifier: Callable[[str], dict[str, Any]] = request.app.state.app_check_verifier
    try:
        claims = await run_in_threadpool(verifier, x_firebase_appcheck)
        allowed = request.app.state.settings.app_check_allowed_app_ids
        if not allowed or claims.get("sub") not in allowed:
            raise ValueError("App is not allowlisted")
    except Exception:
        raise ApiError(
            status_code=401, code="invalid_app", message="App verification required"
        ) from None
