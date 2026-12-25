"""Authenticated anonymous account deletion."""

from __future__ import annotations

from typing import Annotated, cast

from fastapi import APIRouter, Depends, Header, Request, status

from trainwatch.api.app_check import require_app_check
from trainwatch.api.errors import ApiError
from trainwatch.ports.identity import AuthenticatedUser
from trainwatch.services.account_deletion import UserDataDeletionService

router = APIRouter(prefix="/users", tags=["account"], dependencies=[Depends(require_app_check)])


async def get_current_user(
    request: Request, authorization: Annotated[str | None, Header()] = None
) -> AuthenticatedUser:
    dependency = request.app.state.current_user_dependency
    return cast(AuthenticatedUser, await dependency(request=request, authorization=authorization))


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_my_account(
    request: Request,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> None:
    service: UserDataDeletionService | None = getattr(
        request.app.state, "account_deletion_service", None
    )
    if service is None:
        raise ApiError(
            status_code=503,
            code="service_unavailable",
            message="Account deletion is temporarily unavailable. Please contact support.",
        )
    await service.delete_account(user.uid)
