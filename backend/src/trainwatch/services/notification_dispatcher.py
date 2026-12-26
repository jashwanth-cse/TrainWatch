"""Notification outbox dispatcher service."""

from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, timezone
from hashlib import sha256

from trainwatch.domain.notifications import NotificationDeliveryStatus, NotificationRecord
from trainwatch.ports.devices import DeviceRepository
from trainwatch.ports.fcm import FcmSender
from trainwatch.ports.notifications import NotificationOutbox

_logger = logging.getLogger(__name__)


def _token_hash(token: str) -> str:
    """Fingerprint a token without persisting or logging its raw value."""
    return sha256(token.encode("utf-8")).hexdigest()[:20]


def _log_delivery(event: str, record: NotificationRecord, **values: object) -> None:
    """Emit one structured event for a state transition, never for each poll."""
    _logger.info(json.dumps({"event": event, "notification_id": record.notification_id, **values}))


@dataclass(frozen=True, slots=True)
class DispatchBatchResult:
    """Outcome of processing an outbox batch."""

    claimed_count: int
    delivered_count: int
    failed_count: int
    retry_scheduled_count: int


class NotificationDispatcherService:
    """Processes pending outbox items and dispatches via FCM."""

    def __init__(
        self,
        *,
        outbox: NotificationOutbox,
        device_repository: DeviceRepository,
        fcm_sender: FcmSender,
        max_attempts: int = 5,
    ) -> None:
        """Initialize with dependencies."""
        self.outbox = outbox
        self.device_repository = device_repository
        self.fcm_sender = fcm_sender
        self.max_attempts = max_attempts

    async def dispatch_pending(
        self,
        *,
        batch_size: int = 20,
        lease_seconds: int = 60,
        now: datetime | None = None,
    ) -> DispatchBatchResult:
        """Claim and deliver pending notifications."""
        current_time = now or datetime.now(UTC)
        claimed = await self.outbox.claim_pending_notifications(
            batch_size=batch_size,
            lease_seconds=lease_seconds,
            now=current_time,
        )

        delivered = 0
        failed = 0
        retry_scheduled = 0

        semaphore = asyncio.Semaphore(5)

        async def send_one(item: NotificationRecord) -> str:
            async with semaphore:
                return await self.process_single(record=item, now=current_time)

        for result in await asyncio.gather(*(send_one(item) for item in claimed)):
            if result == "delivered":
                delivered += 1
            elif result == "failed":
                failed += 1
            else:
                retry_scheduled += 1

        if len(claimed) == batch_size:
            _logger.warning(json.dumps({"event": "notification_batch_full", "size": batch_size}))

        return DispatchBatchResult(
            claimed_count=len(claimed),
            delivered_count=delivered,
            failed_count=failed,
            retry_scheduled_count=retry_scheduled,
        )

    async def process_single(
        self,
        *,
        record: NotificationRecord,
        now: datetime,
    ) -> str:
        """Process one notification record; return 'delivered', 'failed', or 'retry'."""
        if record.status is NotificationDeliveryStatus.DELIVERED:
            return "delivered"

        ttl_seconds = 86400
        expiry_text = record.data.get("expires_at")
        if expiry_text:
            try:
                expiry = datetime.fromisoformat(expiry_text)
                ttl_seconds = max(0, min(ttl_seconds, int((expiry - now).total_seconds())))
            except (TypeError, ValueError):
                _log_delivery("invalid_alert_expiry", record)
        if ttl_seconds == 0:
            await self.outbox.mark_failed(
                idempotency_key=record.idempotency_key,
                error="alert_expired_before_send",
                retry_at=None,
                now=now,
            )
            _log_delivery("alert_expired_before_send", record)
            return "failed"

        devices = await self.device_repository.get_user_devices(record.owner_id)
        previously_accepted = set(record.accepted_token_hashes)
        active_tokens = [
            d.fcm_token
            for d in devices
            if d.active and d.fcm_token and _token_hash(d.fcm_token) not in previously_accepted
        ]

        if not active_tokens and previously_accepted:
            await self.outbox.mark_delivered(
                idempotency_key=record.idempotency_key,
                sent_at=datetime.now(UTC),
                delivery_details={
                    "acceptedTokenHashes": sorted(previously_accepted),
                    "fcmAcceptedCount": len(previously_accepted),
                    "fcmRejectedCount": 0,
                },
            )
            _log_delivery("fcm_accepted", record, accepted=len(previously_accepted))
            return "delivered"

        if not active_tokens:
            # An update may create an alert before its FCM token is registered.
            # Retain it briefly for registration without sending stale seat data later.
            if now - record.created_at >= timedelta(hours=2):
                await self.outbox.mark_failed(
                    idempotency_key=record.idempotency_key,
                    error="no_registered_devices",
                    retry_at=None,
                    now=now,
                )
                _log_delivery("no_registered_device", record, terminal=True)
                return "failed"
            await self.outbox.mark_failed(
                idempotency_key=record.idempotency_key,
                error="waiting_for_device_registration",
                retry_at=now + timedelta(minutes=15),
                now=now,
            )
            _log_delivery("waiting_for_device", record)
            return "retry"

        try:
            # Preserve the observed count and route. Label the observation time:
            # an offline phone may receive the push later, before its expiry.
            push_body = record.body
            if record.data.get("type") == "alert_triggered":
                checked_at = record.created_at.astimezone(
                    timezone(timedelta(hours=5, minutes=30))
                ).strftime("%d %b, %I:%M %p IST")
                push_body = f"{record.body}\nChecked {checked_at}. Recheck before booking."
            res = await self.fcm_sender.send_multicast(
                tokens=active_tokens,
                title=record.title,
                body=push_body,
                data=record.data,
                ttl_seconds=ttl_seconds,
            )
        except Exception as err:
            if record.attempts >= self.max_attempts:
                await self.outbox.mark_failed(
                    idempotency_key=record.idempotency_key,
                    error=type(err).__name__,
                    retry_at=None,
                    now=now,
                )
                _log_delivery("fcm_send_failed", record, terminal=True, reason=type(err).__name__)
                return "failed"

            backoff_secs = min(300, 30 * (2 ** (record.attempts - 1)))
            retry_at = now + timedelta(seconds=backoff_secs)
            await self.outbox.mark_failed(
                idempotency_key=record.idempotency_key,
                error=type(err).__name__,
                retry_at=retry_at,
                now=now,
            )
            _log_delivery("fcm_send_retry", record, reason=type(err).__name__)
            return "retry"

        # Cleanup invalid tokens if any
        for invalid_token in res.unregistered_tokens:
            await self.device_repository.deactivate_token(invalid_token, record.owner_id)

        accepted = previously_accepted | {_token_hash(t) for t in res.accepted_tokens}
        details = {
            "acceptedTokenHashes": sorted(accepted),
            "fcmAcceptedCount": res.success_count,
            "fcmRejectedCount": res.failure_count,
            "errorCodes": sorted(set(res.error_codes))[:10],
        }

        if res.failure_count == 0 and (res.success_count > 0 or accepted):
            await self.outbox.mark_delivered(
                idempotency_key=record.idempotency_key,
                sent_at=datetime.now(UTC),
                delivery_details=details,
            )
            _log_delivery("fcm_accepted", record, accepted=len(accepted))
            return "delivered"

        # If all failed without exception (e.g. all unregistered)
        if record.attempts >= self.max_attempts:
            await self.outbox.mark_failed(
                idempotency_key=record.idempotency_key,
                error="some_tokens_rejected" if accepted else "all_tokens_rejected",
                retry_at=None,
                now=now,
                delivery_details=details,
            )
            _log_delivery(
                "fcm_rejected",
                record,
                terminal=True,
                accepted=len(accepted),
                rejected=res.failure_count,
            )
            return "failed"

        retry_at = now + timedelta(seconds=60)
        await self.outbox.mark_failed(
            idempotency_key=record.idempotency_key,
            error="some_tokens_rejected" if accepted else "all_tokens_rejected",
            retry_at=retry_at,
            now=now,
            delivery_details=details,
        )
        _log_delivery("fcm_retry", record, accepted=len(accepted), rejected=res.failure_count)
        return "retry"
