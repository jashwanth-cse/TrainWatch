"""Authenticated train autocomplete and advance reservation reminder routes."""

from __future__ import annotations

from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from trainwatch.api.app_check import require_app_check
from trainwatch.api.errors import ApiError
from trainwatch.api.v1.watches import get_current_user
from trainwatch.domain.watch import TrainQuery
from trainwatch.infrastructure.train_api.cdn_schedule import TrainScheduleError
from trainwatch.ports.identity import AuthenticatedUser
from trainwatch.services.arp import ArpService, ArpValidationError, TrainSuggestionClient

router = APIRouter(prefix="/arp", tags=["arp"], dependencies=[Depends(require_app_check)])


class ArpQueryPayload(BaseModel):
    train_number: str
    source: str
    destination: str
    journey_date: date
    travel_class: str


def _query(payload: ArpQueryPayload) -> TrainQuery:
    try:
        return TrainQuery(
            train_number=payload.train_number,
            source=payload.source,
            destination=payload.destination,
            journey_date=payload.journey_date,
            travel_class=payload.travel_class,
            quota="GN",
        )
    except ValueError as exc:
        raise ApiError(status_code=422, code="validation_error", message=str(exc)) from exc


def _service(request: Request) -> ArpService:
    service: ArpService | None = getattr(request.app.state, "arp_service", None)
    if service is None:
        raise ApiError(
            status_code=503, code="service_unavailable", message="ARP reminders are unavailable"
        )
    return service


def _suggestions(request: Request) -> TrainSuggestionClient:
    service: TrainSuggestionClient | None = getattr(
        request.app.state, "train_suggestion_service", None
    )
    if service is None:
        raise ApiError(
            status_code=503, code="service_unavailable", message="Train suggestions are unavailable"
        )
    return service


@router.get("/trains/suggest")
async def suggest_trains(
    query: str,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    client: Annotated[TrainSuggestionClient, Depends(_suggestions)],
) -> list[dict[str, str]]:
    del user
    try:
        return await client.suggest(query)
    except ArpValidationError as exc:
        raise ApiError(status_code=422, code="validation_error", message=str(exc)) from exc
    except Exception as exc:
        raise ApiError(
            status_code=503,
            code="service_unavailable",
            message="Train suggestions are temporarily unavailable",
        ) from exc


@router.get("/trains/{train_number}")
async def train_details(
    train_number: str,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[ArpService, Depends(_service)],
) -> dict[str, Any]:
    del user
    try:
        return await service.train_details(train_number)
    except ArpValidationError as exc:
        raise ApiError(status_code=422, code="validation_error", message=str(exc)) from exc
    except TrainScheduleError as exc:
        raise ApiError(
            status_code=503,
            code="service_unavailable",
            message="Train schedule is temporarily unavailable",
        ) from exc


@router.post("/preview")
async def preview_arp(
    payload: ArpQueryPayload,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[ArpService, Depends(_service)],
) -> dict[str, Any]:
    del user
    try:
        return await service.preview(_query(payload))
    except (ArpValidationError, ValueError) as exc:
        raise ApiError(status_code=422, code="validation_error", message=str(exc)) from exc
    except TrainScheduleError as exc:
        raise ApiError(
            status_code=503,
            code="service_unavailable",
            message="Train schedule is temporarily unavailable",
        ) from exc


@router.post("/reminders", status_code=201)
async def create_arp(
    payload: ArpQueryPayload,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[ArpService, Depends(_service)],
) -> dict[str, Any]:
    try:
        return await service.create(user.uid, _query(payload))
    except (ArpValidationError, ValueError) as exc:
        raise ApiError(status_code=422, code="validation_error", message=str(exc)) from exc
    except TrainScheduleError as exc:
        raise ApiError(
            status_code=503,
            code="service_unavailable",
            message="Train schedule is temporarily unavailable",
        ) from exc


@router.get("/reminders")
async def list_arp(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[ArpService, Depends(_service)],
) -> list[dict[str, Any]]:
    return await service.list_for_user(user.uid)


@router.delete("/reminders/{reminder_id}", status_code=204)
async def delete_arp(
    reminder_id: str,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[ArpService, Depends(_service)],
) -> None:
    try:
        found = await service.delete(user.uid, reminder_id)
    except ArpValidationError as exc:
        raise ApiError(status_code=422, code="validation_error", message=str(exc)) from exc
    if not found:
        raise ApiError(status_code=404, code="not_found", message="Reminder not found")
