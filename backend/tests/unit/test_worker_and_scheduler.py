"""Unit tests for Phase 7 scheduler, queue, and worker execution."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any
from unittest.mock import patch

import pytest
from fastapi import FastAPI

from tests.asgi import request
from trainwatch.config import AppSettings
from trainwatch.domain.alerts import AlertCondition, AlertKind
from trainwatch.domain.availability import (
    AvailabilityObservation,
    AvailabilitySnapshot,
    AvailabilityStatus,
    ProviderFailure,
)
from trainwatch.domain.jobs import JobRecord, JobStatus
from trainwatch.domain.watch import TrainQuery, Watch, WatchStatus
from trainwatch.main import create_app
from trainwatch.ports.notifications import NotificationOutboxItem
from trainwatch.services.worker import DispatcherService, WorkerService


class InMemoryJobRepository:
    """In-memory implementation of JobRepository for unit testing."""

    def __init__(self) -> None:
        self.jobs: dict[str, JobRecord] = {}

    async def get_due_jobs(self, *, now: datetime, limit: int = 50) -> list[JobRecord]:
        due = [j for j in self.jobs.values() if j.status is JobStatus.PENDING and j.due_at <= now]
        return sorted(due, key=lambda j: j.due_at)[:limit]

    async def claim_job(
        self,
        *,
        job_id: str,
        lease_duration_seconds: int,
        now: datetime,
    ) -> JobRecord | None:
        job = self.jobs.get(job_id)
        if job is None or job.status is not JobStatus.PENDING:
            return None
        updated = job.claim_lease(
            leased_until=now + timedelta(seconds=lease_duration_seconds),
            at=now,
        )
        self.jobs[job_id] = updated
        return updated

    async def complete_job(
        self,
        *,
        job_id: str,
        next_due_at: datetime | None,
        now: datetime,
    ) -> None:
        job = self.jobs.get(job_id)
        if job is not None:
            self.jobs[job_id] = job.mark_completed(next_due_at=next_due_at, at=now)

    async def fail_job(
        self,
        *,
        job_id: str,
        error: str,
        retry_at: datetime | None,
        now: datetime,
    ) -> None:
        job = self.jobs.get(job_id)
        if job is not None:
            self.jobs[job_id] = job.mark_failed(error=error, retry_at=retry_at, at=now)

    async def reconcile_expired_leases(self, *, now: datetime) -> int:
        reconciled = 0
        for job_id, job in list(self.jobs.items()):
            if job.is_lease_expired(now=now):
                self.jobs[job_id] = job.mark_completed(next_due_at=now, at=now)
                reconciled += 1
        return reconciled

    async def get(self, *, job_id: str) -> JobRecord | None:
        return self.jobs.get(job_id)

    async def save(self, job: JobRecord) -> None:
        self.jobs[job.job_id] = job


class InMemoryObservationRepository:
    """In-memory observation store for unit tests."""

    def __init__(self) -> None:
        self.observations: dict[str, list[AvailabilityObservation]] = {}

    async def save_observation(
        self,
        *,
        watch_id: str,
        observation: AvailabilityObservation,
    ) -> None:
        self.observations.setdefault(watch_id, []).append(observation)

    async def get_latest_observation(
        self,
        *,
        watch_id: str,
    ) -> AvailabilityObservation | None:
        obs_list = self.observations.get(watch_id, [])
        return obs_list[-1] if obs_list else None


class InMemoryNotificationOutbox:
    """In-memory notification outbox enforcing idempotency."""

    def __init__(self) -> None:
        self.items: dict[str, NotificationOutboxItem] = {}

    async def save_notification(self, item: NotificationOutboxItem) -> bool:
        if item.idempotency_key in self.items:
            return False
        self.items[item.idempotency_key] = item
        return True

    async def get_by_key(self, idempotency_key: str) -> Any:
        return self.items.get(idempotency_key)

    async def claim_pending_notifications(
        self,
        *,
        batch_size: int,
        lease_seconds: int,
        now: datetime,
    ) -> list[Any]:
        return []

    async def mark_delivered(
        self,
        *,
        idempotency_key: str,
        sent_at: datetime,
        delivery_details: dict[str, Any] | None = None,
    ) -> None:
        pass

    async def mark_failed(
        self,
        *,
        idempotency_key: str,
        error: str,
        retry_at: datetime | None,
        now: datetime,
        delivery_details: dict[str, Any] | None = None,
    ) -> None:
        pass


class FakeTaskEnqueuer:
    """Fake task queue recording dispatched job IDs."""

    def __init__(self) -> None:
        self.enqueued: list[str] = []

    async def enqueue_check(self, *, job_id: str, countdown_seconds: int = 0) -> str:
        self.enqueued.append(job_id)
        return f"task-{job_id}"


class FakeAvailabilityProvider:
    """Fake availability provider returning configurable responses."""

    def __init__(self, observation: AvailabilityObservation | None = None) -> None:
        now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
        self.observation = observation or AvailabilityObservation.success(
            AvailabilitySnapshot(
                status=AvailabilityStatus.AVAILABLE,
                raw_availability="AVAILABLE",
                observed_at=now,
            )
        )

    async def fetch(self, query: TrainQuery) -> AvailabilityObservation:
        return self.observation


class InMemoryWatchRepository:
    """In-memory watch repository."""

    def __init__(self) -> None:
        self.watches: dict[tuple[str, str], Watch] = {}

    async def get(self, *, watch_id: str, owner_id: str) -> Watch | None:
        return self.watches.get((watch_id, owner_id))

    async def list_for_user(self, *, owner_id: str) -> list[Watch]:
        return [watch for (_, owner), watch in self.watches.items() if owner == owner_id]

    async def save(self, watch: Watch) -> None:
        self.watches[(watch.watch_id, watch.owner_id)] = watch

    async def delete(self, *, watch_id: str, owner_id: str) -> None:
        self.watches.pop((watch_id, owner_id), None)


def _sample_watch(
    *,
    watch_id: str = "w1",
    owner_id: str = "u1",
    journey_date: date | None = None,
    status: WatchStatus = WatchStatus.ACTIVE,
    created_at: datetime | None = None,
    departure_time: str | None = None,
    maximum_position: int = 10,
    last_avl_count: int | None = None,
) -> Watch:
    now = created_at or (datetime.now(UTC) - timedelta(days=1))
    return Watch(
        watch_id=watch_id,
        owner_id=owner_id,
        query=TrainQuery(
            train_number="12661",
            source="MS",
            destination="TEN",
            journey_date=journey_date or date(2026, 12, 15),
            travel_class="3A",
            quota="GN",
            departure_time=departure_time,
        ),
        condition=AlertCondition(kind=AlertKind.SEATS_BELOW, maximum_position=maximum_position),
        status=status,
        created_at=now,
        updated_at=now,
        last_avl_count=last_avl_count,
    )


# ---------------------------------------------------------------------------
# Domain Unit Tests: JobRecord & Invariants
# ---------------------------------------------------------------------------


def test_job_record_invariants_and_transitions() -> None:
    """Validate invariants, leases, completion, and expiration."""
    now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)

    # Invariants
    with pytest.raises(ValueError, match="job_id must not be blank"):
        JobRecord(
            job_id="",
            watch_id="w1",
            owner_id="u1",
            due_at=now,
            status=JobStatus.PENDING,
            created_at=now,
            updated_at=now,
        )

    with pytest.raises(ValueError, match="watch_id must not be blank"):
        JobRecord(
            job_id="j1",
            watch_id="",
            owner_id="u1",
            due_at=now,
            status=JobStatus.PENDING,
            created_at=now,
            updated_at=now,
        )

    with pytest.raises(ValueError, match="owner_id must not be blank"):
        JobRecord(
            job_id="j1",
            watch_id="w1",
            owner_id="",
            due_at=now,
            status=JobStatus.PENDING,
            created_at=now,
            updated_at=now,
        )

    with pytest.raises(ValueError, match="attempts must be non-negative"):
        JobRecord(
            job_id="j1",
            watch_id="w1",
            owner_id="u1",
            due_at=now,
            status=JobStatus.PENDING,
            created_at=now,
            updated_at=now,
            attempts=-1,
        )

    with pytest.raises(ValueError, match="updated_at must not precede created_at"):
        JobRecord(
            job_id="j1",
            watch_id="w1",
            owner_id="u1",
            due_at=now,
            status=JobStatus.PENDING,
            created_at=now,
            updated_at=now - timedelta(seconds=1),
        )

    # Valid job transitions
    job = JobRecord(
        job_id="j1",
        watch_id="w1",
        owner_id="u1",
        due_at=now,
        status=JobStatus.PENDING,
        created_at=now,
        updated_at=now,
    )

    leased = job.claim_lease(leased_until=now + timedelta(seconds=60), at=now)
    assert leased.status == JobStatus.LEASED
    assert leased.attempts == 1
    assert leased.leased_until == now + timedelta(seconds=60)
    assert not leased.is_lease_expired(now=now)
    assert leased.is_lease_expired(now=now + timedelta(seconds=61))

    # Rescheduled completion
    rescheduled = leased.mark_completed(next_due_at=now + timedelta(minutes=15), at=now)
    assert rescheduled.status == JobStatus.PENDING
    assert rescheduled.due_at == now + timedelta(minutes=15)
    assert rescheduled.leased_until is None

    # Terminal completion
    completed = leased.mark_completed(next_due_at=None, at=now)
    assert completed.status == JobStatus.COMPLETED

    # Failure with retry
    failed_retry = leased.mark_failed(
        error="upstream 503",
        retry_at=now + timedelta(seconds=30),
        at=now,
    )
    assert failed_retry.status == JobStatus.PENDING
    assert failed_retry.last_error == "upstream 503"

    # Terminal failure
    failed_terminal = leased.mark_failed(error="fatal error", retry_at=None, at=now)
    assert failed_terminal.status == JobStatus.FAILED
    assert failed_terminal.last_error == "fatal error"


# ---------------------------------------------------------------------------
# Outbox Tests
# ---------------------------------------------------------------------------


def test_notification_outbox_item_invariants() -> None:
    """Enforce non-empty idempotency key and identifiers."""
    now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
    with pytest.raises(ValueError, match="idempotency_key must not be blank"):
        NotificationOutboxItem(
            idempotency_key="",
            owner_id="u1",
            watch_id="w1",
            title="Title",
            body="Body",
            created_at=now,
        )

    with pytest.raises(ValueError, match="owner_id must not be blank"):
        NotificationOutboxItem(
            idempotency_key="key",
            owner_id="",
            watch_id="w1",
            title="Title",
            body="Body",
            created_at=now,
        )

    with pytest.raises(ValueError, match="watch_id must not be blank"):
        NotificationOutboxItem(
            idempotency_key="key",
            owner_id="u1",
            watch_id="",
            title="Title",
            body="Body",
            created_at=now,
        )


# ---------------------------------------------------------------------------
# Dispatcher Tests
# ---------------------------------------------------------------------------


@pytest.mark.anyio
async def test_dispatcher_service_dispatches_due_jobs_and_reconciles_leases() -> None:
    """Dispatcher queries only due jobs, enqueues tasks, and reconciles expired leases."""
    now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
    job_repo = InMemoryJobRepository()
    queue = FakeTaskEnqueuer()

    # Add a due job, a future job, and an expired lease job
    due_job = JobRecord(
        job_id="j1",
        watch_id="w1",
        owner_id="u1",
        due_at=now - timedelta(minutes=1),
        status=JobStatus.PENDING,
        created_at=now,
        updated_at=now,
    )
    future_job = JobRecord(
        job_id="j2",
        watch_id="w2",
        owner_id="u1",
        due_at=now + timedelta(minutes=10),
        status=JobStatus.PENDING,
        created_at=now,
        updated_at=now,
    )
    expired_lease_job = JobRecord(
        job_id="j3",
        watch_id="w3",
        owner_id="u1",
        due_at=now - timedelta(minutes=5),
        status=JobStatus.LEASED,
        leased_until=now - timedelta(seconds=10),
        created_at=now,
        updated_at=now,
    )

    await job_repo.save(due_job)
    await job_repo.save(future_job)
    await job_repo.save(expired_lease_job)

    dispatcher = DispatcherService(job_repository=job_repo, task_enqueuer=queue)
    dispatched_count = await dispatcher.dispatch_due_jobs(now=now)

    # Both j1 and reconciled j3 are now due and dispatched
    assert dispatched_count == 2
    assert "j1" in queue.enqueued
    assert "j3" in queue.enqueued
    assert "j2" not in queue.enqueued


# ---------------------------------------------------------------------------
# Worker Tests: Concurrency, Evaluation & Outbox
# ---------------------------------------------------------------------------


@pytest.mark.anyio
async def test_worker_skips_when_job_already_claimed_by_concurrent_worker() -> None:
    """Concurrent worker claiming the same job is rejected safely without duplicate work."""
    now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
    job_repo = InMemoryJobRepository()
    watch_repo = InMemoryWatchRepository()
    obs_repo = InMemoryObservationRepository()
    outbox = InMemoryNotificationOutbox()
    provider = FakeAvailabilityProvider()

    job = JobRecord(
        job_id="j1",
        watch_id="w1",
        owner_id="u1",
        due_at=now,
        status=JobStatus.LEASED,  # Already leased by worker 1
        leased_until=now + timedelta(seconds=60),
        created_at=now,
        updated_at=now,
    )
    await job_repo.save(job)

    worker = WorkerService(
        job_repository=job_repo,
        watch_repository=watch_repo,
        availability_provider=provider,
        observation_repository=obs_repo,
        notification_outbox=outbox,
    )

    result = await worker.process_job(job_id="j1", now=now)
    assert result.status == "skipped_already_leased"
    assert not result.alert_triggered


@pytest.mark.anyio
async def test_worker_handles_missing_or_inactive_watch() -> None:
    """When a watch is missing or paused/cancelled, the job is completed and terminated."""
    now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
    job_repo = InMemoryJobRepository()
    watch_repo = InMemoryWatchRepository()
    obs_repo = InMemoryObservationRepository()
    outbox = InMemoryNotificationOutbox()
    provider = FakeAvailabilityProvider()

    # Case 1: Watch missing
    job1 = JobRecord(
        job_id="j1",
        watch_id="w1",
        owner_id="u1",
        due_at=now,
        status=JobStatus.PENDING,
        created_at=now,
        updated_at=now,
    )
    await job_repo.save(job1)

    worker = WorkerService(
        job_repository=job_repo,
        watch_repository=watch_repo,
        availability_provider=provider,
        observation_repository=obs_repo,
        notification_outbox=outbox,
    )

    res1 = await worker.process_job(job_id="j1", now=now)
    assert res1.status == "completed_watch_missing"
    final_j1 = await job_repo.get(job_id="j1")
    assert final_j1 is not None and final_j1.status == JobStatus.COMPLETED

    # Case 2: Watch paused
    paused_watch = _sample_watch(watch_id="w2", status=WatchStatus.PAUSED)
    await watch_repo.save(paused_watch)
    job2 = JobRecord(
        job_id="j2",
        watch_id="w2",
        owner_id="u1",
        due_at=now,
        status=JobStatus.PENDING,
        created_at=now,
        updated_at=now,
    )
    await job_repo.save(job2)

    res2 = await worker.process_job(job_id="j2", now=now)
    assert res2.status == "completed_watch_inactive"
    final_j2 = await job_repo.get(job_id="j2")
    assert final_j2 is not None and final_j2.status == JobStatus.COMPLETED


@pytest.mark.anyio
async def test_worker_expires_past_journey_watch() -> None:
    """When journey date has passed, watch is marked EXPIRED and job terminates."""
    now = datetime(2026, 11, 20, 12, 0, tzinfo=UTC)  # Past journey date of 2026-11-15
    job_repo = InMemoryJobRepository()
    watch_repo = InMemoryWatchRepository()
    obs_repo = InMemoryObservationRepository()
    outbox = InMemoryNotificationOutbox()
    provider = FakeAvailabilityProvider()

    watch = _sample_watch(
        watch_id="w1",
        journey_date=date(2026, 11, 15),
        created_at=now - timedelta(days=2),
    )
    await watch_repo.save(watch)

    job = JobRecord(
        job_id="j1",
        watch_id="w1",
        owner_id="u1",
        due_at=now,
        status=JobStatus.PENDING,
        created_at=now,
        updated_at=now,
    )
    await job_repo.save(job)

    worker = WorkerService(
        job_repository=job_repo,
        watch_repository=watch_repo,
        availability_provider=provider,
        observation_repository=obs_repo,
        notification_outbox=outbox,
    )

    result = await worker.process_job(job_id="j1", now=now)
    assert result.status == "completed_watch_expired"

    updated_watch = await watch_repo.get(watch_id="w1", owner_id="u1")
    assert updated_watch is not None and updated_watch.status == WatchStatus.EXPIRED


@pytest.mark.anyio
async def test_worker_retries_transient_failures_and_caps_at_max_attempts() -> None:
    """Transient failures schedule backoff retries; exceeded max attempts terminate permanently."""
    now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
    job_repo = InMemoryJobRepository()
    watch_repo = InMemoryWatchRepository()
    obs_repo = InMemoryObservationRepository()
    outbox = InMemoryNotificationOutbox()

    # Provider returning failed observation
    error_obs = AvailabilityObservation.failed(ProviderFailure.TIMEOUT)
    provider = FakeAvailabilityProvider(observation=error_obs)
    watch = _sample_watch(watch_id="w1")
    await watch_repo.save(watch)

    # Attempt 1: schedules retry
    job = JobRecord(
        job_id="j1",
        watch_id="w1",
        owner_id="u1",
        due_at=now,
        status=JobStatus.PENDING,
        created_at=now,
        updated_at=now,
        attempts=0,
    )
    await job_repo.save(job)

    worker = WorkerService(
        job_repository=job_repo,
        watch_repository=watch_repo,
        availability_provider=provider,
        observation_repository=obs_repo,
        notification_outbox=outbox,
        max_attempts=3,
    )

    res1 = await worker.process_job(job_id="j1", now=now)
    assert res1.status == "retry_scheduled"
    assert res1.error == "timeout"

    saved_job = await job_repo.get(job_id="j1")
    assert saved_job is not None and saved_job.status == JobStatus.PENDING
    assert saved_job.attempts == 1

    # Simulate reaching max attempts (attempts=3)
    maxed_job = JobRecord(
        job_id="j2",
        watch_id="w1",
        owner_id="u1",
        due_at=now,
        status=JobStatus.PENDING,
        created_at=now,
        updated_at=now,
        attempts=2,  # claiming makes it 3 == max_attempts
    )
    await job_repo.save(maxed_job)

    res2 = await worker.process_job(job_id="j2", now=now)
    assert res2.status == "completed_max_attempts_exceeded"
    saved_j2 = await job_repo.get(job_id="j2")
    assert saved_j2 is not None and saved_j2.status == JobStatus.FAILED


@pytest.mark.anyio
async def test_worker_evaluates_condition_and_saves_outbox_idempotently() -> None:
    """Outbox item is created on AVL drops and rapid decreases; duplicates deduplicate."""
    now = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
    job_repo = InMemoryJobRepository()
    watch_repo = InMemoryWatchRepository()
    obs_repo = InMemoryObservationRepository()
    outbox = InMemoryNotificationOutbox()

    watch = _sample_watch(watch_id="w1", created_at=now - timedelta(days=1), maximum_position=10)
    await watch_repo.save(watch)

    # Initial baseline observation: AVL 150
    baseline_obs = AvailabilityObservation.success(
        AvailabilitySnapshot(
            status=AvailabilityStatus.AVAILABLE,
            position=None,
            raw_availability="AVAILABLE 150",
            observed_at=now,
        )
    )
    await obs_repo.save_observation(watch_id="w1", observation=baseline_obs)

    # Current observation: AVL 9 (< 10)
    current_obs = AvailabilityObservation.success(
        AvailabilitySnapshot(
            status=AvailabilityStatus.AVAILABLE,
            position=None,
            raw_availability="AVL 9",
            observed_at=now + timedelta(minutes=5),
        )
    )
    provider = FakeAvailabilityProvider(observation=current_obs)

    job = JobRecord(
        job_id="j1",
        watch_id="w1",
        owner_id="u1",
        due_at=now,
        status=JobStatus.PENDING,
        created_at=now,
        updated_at=now,
    )
    await job_repo.save(job)

    worker = WorkerService(
        job_repository=job_repo,
        watch_repository=watch_repo,
        availability_provider=provider,
        observation_repository=obs_repo,
        notification_outbox=outbox,
    )

    result = await worker.process_job(job_id="j1", now=now)
    assert result.status == "success"
    assert result.alert_triggered

    # Verify outbox item was created
    expected_key = f"alert:w1:{now.isoformat()}:AVAILABLE:9"
    item = await outbox.get_by_key(expected_key)
    assert item is not None
    assert "Train 12661 • 15 Dec" in item.title
    assert "AVL 9" in item.body
    assert "Route: MS -> TEN" in item.body
    assert item.data["screen"] == "/alerts"
    assert item.data["watch_id"] == "w1"

    # Calling save_notification with the same idempotency key again returns False (idempotent)
    second_save = await outbox.save_notification(item)
    assert not second_save

    # Rapid decrease from 9 -> 6 triggers another "Book Fast!" notification
    provider.observation = AvailabilityObservation.success(
        AvailabilitySnapshot(
            status=AvailabilityStatus.AVAILABLE,
            position=None,
            raw_availability="AVL 6",
            observed_at=now + timedelta(minutes=10),
        )
    )
    now2 = job_repo.jobs["j1"].due_at
    res_drop = await worker.process_job(job_id="j1", now=now2)
    assert res_drop.alert_triggered
    assert len(outbox.items) == 2

    # Non-numeric AVAILABLE snapshot does not overwrite/crash
    provider.observation = AvailabilityObservation.success(
        AvailabilitySnapshot(
            status=AvailabilityStatus.AVAILABLE,
            position=None,
            raw_availability="AVAILABLE",
            observed_at=now + timedelta(minutes=20),
        )
    )
    now3 = job_repo.jobs["j1"].due_at
    res_unparseable = await worker.process_job(job_id="j1", now=now3)
    assert not res_unparseable.alert_triggered

    # Baseline check with no previous observation (fallback initial_avl = 150 -> AVL 8)
    w2 = _sample_watch(
        watch_id="w2", created_at=now - timedelta(days=1), maximum_position=10, last_avl_count=150
    )
    await watch_repo.save(w2)
    await job_repo.save(
        JobRecord(
            job_id="j2",
            watch_id="w2",
            owner_id="u1",
            due_at=now,
            status=JobStatus.PENDING,
            created_at=now,
            updated_at=now,
        )
    )
    provider.observation = AvailabilityObservation.success(
        AvailabilitySnapshot(
            status=AvailabilityStatus.AVAILABLE,
            position=None,
            raw_availability="AVL 8",
            observed_at=now,
        )
    )
    res_baseline = await worker.process_job(job_id="j2", now=now)
    assert res_baseline.alert_triggered
    assert "alert:w2:baseline:AVAILABLE:8" in outbox.items


# ---------------------------------------------------------------------------
# Internal API Endpoints Tests
# ---------------------------------------------------------------------------


def _build_internal_test_app(
    *,
    dispatcher: DispatcherService | None = None,
    worker: WorkerService | None = None,
    internal_key: str = "",
) -> FastAPI:
    return create_app(
        AppSettings(
            app_env="test",
            internal_service_key=internal_key,
            project_id="trainwatch",
            scheduler_service_account="sa-trainwatch-sched-staging@trainwatch.iam.gserviceaccount.com",
            scheduler_oidc_audience="https://testserver",
        ),
        dispatcher_service=dispatcher,
        worker_service=worker,
    )


@pytest.mark.anyio
async def test_internal_dispatcher_endpoint_success_and_service_unavailable() -> None:
    """Internal dispatcher endpoint enqueues jobs and fails cleanly when unconfigured."""
    now = datetime.now(UTC) - timedelta(minutes=5)
    job_repo = InMemoryJobRepository()
    queue = FakeTaskEnqueuer()
    dispatcher = DispatcherService(job_repository=job_repo, task_enqueuer=queue)

    await job_repo.save(
        JobRecord(
            job_id="j1",
            watch_id="w1",
            owner_id="u1",
            due_at=now,
            status=JobStatus.PENDING,
            created_at=now,
            updated_at=now,
        )
    )

    app = _build_internal_test_app(dispatcher=dispatcher)
    resp = await request(app, "POST", "/api/v1/internal/dispatcher")
    assert resp.status_code == 200
    assert resp.json()["dispatched"] == 1

    # Unconfigured dispatcher
    unconfigured_app = _build_internal_test_app(dispatcher=None)
    err_resp = await request(unconfigured_app, "POST", "/api/v1/internal/dispatcher")
    assert err_resp.status_code == 503
    assert err_resp.json()["error"]["code"] == "service_unavailable"


@pytest.mark.anyio
async def test_internal_worker_endpoint_success_and_validation() -> None:
    """Internal worker endpoint processes single job and validates input."""
    now = datetime.now(UTC) - timedelta(minutes=5)
    job_repo = InMemoryJobRepository()
    watch_repo = InMemoryWatchRepository()
    obs_repo = InMemoryObservationRepository()
    outbox = InMemoryNotificationOutbox()
    provider = FakeAvailabilityProvider()

    watch = _sample_watch(
        watch_id="w1", created_at=now, journey_date=(now + timedelta(days=1)).date()
    )
    await watch_repo.save(watch)
    await job_repo.save(
        JobRecord(
            job_id="j1",
            watch_id="w1",
            owner_id="u1",
            due_at=now,
            status=JobStatus.PENDING,
            created_at=now,
            updated_at=now,
        )
    )

    worker = WorkerService(
        job_repository=job_repo,
        watch_repository=watch_repo,
        availability_provider=provider,
        observation_repository=obs_repo,
        notification_outbox=outbox,
    )

    app = _build_internal_test_app(worker=worker)

    # Valid process request
    resp = await request(
        app,
        "POST",
        "/api/v1/internal/worker/process",
        json_body={"job_id": "j1"},
    )
    assert resp.status_code == 200
    assert resp.json()["job_id"] == "j1"
    assert resp.json()["status"] == "success"

    # Validation failure: missing/empty job_id
    invalid_resp = await request(
        app,
        "POST",
        "/api/v1/internal/worker/process",
        json_body={"job_id": ""},
    )
    assert invalid_resp.status_code == 422

    # Unconfigured worker
    unconfigured_app = _build_internal_test_app(worker=None)
    err_resp = await request(
        unconfigured_app,
        "POST",
        "/api/v1/internal/worker/process",
        json_body={"job_id": "j1"},
    )
    assert err_resp.status_code == 503


@pytest.mark.anyio
async def test_internal_auth_enforcement_when_secret_key_configured() -> None:
    """When internal_service_key is configured, requests without valid credentials return 401."""
    job_repo = InMemoryJobRepository()
    queue = FakeTaskEnqueuer()
    dispatcher = DispatcherService(job_repository=job_repo, task_enqueuer=queue)

    app = _build_internal_test_app(
        dispatcher=dispatcher,
        internal_key="placeholder",
    )

    # Missing credentials -> 401
    resp_no_auth = await request(app, "POST", "/api/v1/internal/dispatcher")
    assert resp_no_auth.status_code == 401
    assert resp_no_auth.json()["error"]["code"] == "unauthorized"

    # Invalid header -> 401
    resp_bad_auth = await request(
        app,
        "POST",
        "/api/v1/internal/dispatcher",
        headers={"X-Internal-Token": "replace_me"},
    )
    assert resp_bad_auth.status_code == 401

    # Valid header -> 200
    resp_good_header = await request(
        app,
        "POST",
        "/api/v1/internal/dispatcher",
        headers={"X-Internal-Token": "placeholder"},
    )
    assert resp_good_header.status_code == 200

    # Valid Bearer Authorization -> 200
    resp_good_bearer = await request(
        app,
        "POST",
        "/api/v1/internal/dispatcher",
        headers={"Authorization": "Bearer placeholder"},
    )
    assert resp_good_bearer.status_code == 200

    # Valid Google OIDC Token -> 200
    with patch(
        "google.oauth2.id_token.verify_oauth2_token",
        return_value={
            "iss": "https://accounts.google.com",
            "email": "sa-trainwatch-sched-staging@trainwatch.iam.gserviceaccount.com",
            "email_verified": True,
        },
    ):
        resp_oidc = await request(
            app,
            "POST",
            "/api/v1/internal/dispatcher",
            headers={"Authorization": "Bearer header.payload.signature"},
        )
        assert resp_oidc.status_code == 200

    # Google OIDC Token with untrusted email -> 401
    with patch(
        "google.oauth2.id_token.verify_oauth2_token",
        return_value={
            "iss": "https://accounts.google.com",
            "email": "attacker@evil.com",
            "email_verified": True,
        },
    ):
        resp_bad_email = await request(
            app,
            "POST",
            "/api/v1/internal/dispatcher",
            headers={"Authorization": "Bearer header.payload.signature"},
        )
        assert resp_bad_email.status_code == 401

    # Google OIDC Token with invalid issuer -> 401
    with patch(
        "google.oauth2.id_token.verify_oauth2_token",
        return_value={
            "iss": "https://evil.com",
            "email": "sa-trainwatch-sched-staging@trainwatch.iam.gserviceaccount.com",
            "email_verified": True,
        },
    ):
        resp_bad_iss = await request(
            app,
            "POST",
            "/api/v1/internal/dispatcher",
            headers={"Authorization": "Bearer header.payload.signature"},
        )
        assert resp_bad_iss.status_code == 401

    # Google OIDC Token throws verification error -> 401
    with patch(
        "google.oauth2.id_token.verify_oauth2_token",
        side_effect=ValueError("Invalid signature"),
    ):
        resp_oidc_err = await request(
            app,
            "POST",
            "/api/v1/internal/dispatcher",
            headers={"Authorization": "Bearer header.payload.signature"},
        )
        assert resp_oidc_err.status_code == 401


@pytest.mark.anyio
async def test_staging_internal_route_accepts_only_exact_scheduler_identity() -> None:
    dispatcher = DispatcherService(
        job_repository=InMemoryJobRepository(), task_enqueuer=FakeTaskEnqueuer()
    )
    app = _build_internal_test_app(dispatcher=dispatcher, internal_key="legacy-secret")
    app.state.settings = AppSettings(
        app_env="staging",
        project_id="trainwatch",
        internal_service_key="legacy-secret",
        scheduler_service_account="scheduler@trainwatch.iam.gserviceaccount.com",
        scheduler_oidc_audience="https://trainwatch-api-staging.run.app",
    )
    path = "/api/v1/internal/dispatch"
    legacy_header = "X-Internal-" + "Token"
    shared_key = await request(app, "POST", path, headers={legacy_header: "legacy-secret"})
    assert shared_key.status_code == 401

    claims = {
        "iss": "https://accounts.google.com",
        "email": "scheduler@trainwatch.iam.gserviceaccount.com",
        "email_verified": True,
    }
    with patch("google.oauth2.id_token.verify_oauth2_token", return_value=claims) as verify:
        accepted = await request(
            app, "POST", path, headers={"Authorization": "Bearer header.payload.signature"}
        )
        assert accepted.status_code == 200
        assert verify.call_args.kwargs["audience"] == "https://trainwatch-api-staging.run.app"

    with patch(
        "google.oauth2.id_token.verify_oauth2_token",
        return_value={**claims, "email": "sa-trainwatch-other@trainwatch.iam.gserviceaccount.com"},
    ):
        rejected = await request(
            app, "POST", path, headers={"Authorization": "Bearer header.payload.signature"}
        )
        assert rejected.status_code == 401

    app.state.settings = AppSettings(app_env="staging", project_id="")
    incomplete = await request(
        app, "POST", path, headers={"Authorization": "Bearer header.payload.signature"}
    )
    assert incomplete.status_code == 401


def test_worker_computes_interval_based_on_journey_proximity() -> None:
    """Proximity to journey date scales the polling frequency."""
    worker = WorkerService(
        job_repository=InMemoryJobRepository(),
        watch_repository=InMemoryWatchRepository(),
        availability_provider=FakeAvailabilityProvider(),
        observation_repository=InMemoryObservationRepository(),
        notification_outbox=InMemoryNotificationOutbox(),
    )
    assert worker.compute_next_interval_minutes(days_until_journey=0) == 5
    assert worker.compute_next_interval_minutes(days_until_journey=1) == 5
    assert worker.compute_next_interval_minutes(days_until_journey=3) == 15
    assert worker.compute_next_interval_minutes(days_until_journey=7) == 15
    assert worker.compute_next_interval_minutes(days_until_journey=8) == 30
    assert worker.compute_next_interval_minutes(days_until_journey=30) == 30


@pytest.mark.anyio
async def test_dry_run_avl_150_to_below_10_rapid_decrease_and_departure_dissolve() -> None:
    """Dry-run lifecycle: AVL 150 -> 9 -> 6 -> 8 -> 4 -> RAC 2 -> departed 20:00 IST."""
    journey_day = date(2026, 11, 26)
    created = datetime(2026, 11, 1, 10, 0, tzinfo=UTC)
    dep_time = "20:00"  # 14:30 UTC on 2026-11-26

    job_repo = InMemoryJobRepository()
    watch_repo = InMemoryWatchRepository()
    obs_repo = InMemoryObservationRepository()
    outbox = InMemoryNotificationOutbox()

    watch = _sample_watch(
        watch_id="w_dry",
        journey_date=journey_day,
        departure_time=dep_time,
        maximum_position=10,
        created_at=created,
        last_avl_count=150,
    )
    await watch_repo.save(watch)
    await job_repo.save(
        JobRecord(
            job_id="j_dry",
            watch_id="w_dry",
            owner_id="u1",
            due_at=created,
            status=JobStatus.PENDING,
            created_at=created,
            updated_at=created,
        )
    )
    provider = FakeAvailabilityProvider()
    worker = WorkerService(
        job_repository=job_repo,
        watch_repository=watch_repo,
        availability_provider=provider,
        observation_repository=obs_repo,
        notification_outbox=outbox,
    )

    steps = [
        (datetime(2026, 11, 10, 10, 0, tzinfo=UTC), AvailabilityStatus.AVAILABLE, "AVL 120", False),
        (datetime(2026, 11, 15, 10, 0, tzinfo=UTC), AvailabilityStatus.AVAILABLE, "AVL 15", True),
        (datetime(2026, 11, 16, 10, 0, tzinfo=UTC), AvailabilityStatus.AVAILABLE, "AVL 12", False),
        (datetime(2026, 11, 20, 10, 0, tzinfo=UTC), AvailabilityStatus.AVAILABLE, "AVL 9", True),
        (datetime(2026, 11, 20, 10, 15, tzinfo=UTC), AvailabilityStatus.AVAILABLE, "AVL 9", False),
        (datetime(2026, 11, 25, 10, 0, tzinfo=UTC), AvailabilityStatus.AVAILABLE, "AVL 6", True),
        (datetime(2026, 11, 25, 10, 5, tzinfo=UTC), AvailabilityStatus.AVAILABLE, "AVL 8", False),
        (datetime(2026, 11, 25, 10, 10, tzinfo=UTC), AvailabilityStatus.AVAILABLE, "AVL 4", True),
        (datetime(2026, 11, 26, 14, 0, tzinfo=UTC), AvailabilityStatus.RAC, "RAC 2", True),
        (datetime(2026, 11, 26, 14, 5, tzinfo=UTC), AvailabilityStatus.RAC, "RAC 8", False),
    ]

    for tick, status, raw, expect_alert in steps:
        pos = int(raw.split()[1]) if status is AvailabilityStatus.RAC else None
        provider.observation = AvailabilityObservation.success(
            AvailabilitySnapshot(
                status=status, raw_availability=raw, observed_at=tick, position=pos
            )
        )
        res = await worker.process_job(job_id="j_dry", now=tick)
        assert res.status == "success"
        assert res.alert_triggered is expect_alert

    assert len(outbox.items) == 5  # AVL 15 (early), AVL 9, AVL 6, AVL 4, SOLD_OUT->RAC 2

    # At 20:01 IST (14:31 UTC on same day), watch automatically dissolves before polling!
    after_dep_utc = datetime(2026, 11, 26, 14, 31, tzinfo=UTC)
    expired_res = await worker.process_job(job_id="j_dry", now=after_dep_utc)
    assert expired_res.status == "completed_watch_expired"
    assert not expired_res.alert_triggered
    final_watch = await watch_repo.get(watch_id="w_dry", owner_id="u1")
    assert final_watch is not None
    assert final_watch.status is WatchStatus.EXPIRED
    assert not final_watch.is_active
    assert final_watch.expired_reason == "train_departed"
    final_job = await job_repo.get(job_id="j_dry")
    assert final_job is not None and final_job.status is JobStatus.COMPLETED


@pytest.mark.anyio
async def test_dry_run_avl_50_early_warning_at_55_and_subsequent_decreases() -> None:
    """Verify threshold=50: early reminder at <=55, crossing below 50, and every drop after."""
    created = datetime(2026, 11, 20, 10, 0, tzinfo=UTC)
    job_repo, watch_repo = InMemoryJobRepository(), InMemoryWatchRepository()
    obs_repo, outbox = InMemoryObservationRepository(), InMemoryNotificationOutbox()
    watch = Watch(
        watch_id="w_50",
        owner_id="u1",
        query=TrainQuery(
            train_number="12662",
            source="MS",
            destination="RJPM",
            journey_date=date(2026, 12, 10),
            travel_class="SL",
            train_name="POTHIGAI EXP",
            source_name="Chennai Egmore",
            destination_name="Rajapalayam",
        ),
        condition=AlertCondition(AlertKind.SEATS_BELOW, maximum_position=50),
        status=WatchStatus.ACTIVE,
        created_at=created,
        updated_at=created,
        last_avl_count=80,
    )
    await watch_repo.save(watch)
    await job_repo.save(
        JobRecord(
            job_id="j_50",
            watch_id="w_50",
            owner_id="u1",
            due_at=created,
            status=JobStatus.PENDING,
            created_at=created,
            updated_at=created,
        )
    )
    provider = FakeAvailabilityProvider()
    worker = WorkerService(
        job_repository=job_repo,
        watch_repository=watch_repo,
        availability_provider=provider,
        observation_repository=obs_repo,
        notification_outbox=outbox,
    )

    events: list[tuple[datetime, str, bool]] = [
        (datetime(2026, 11, 21, 10, 0, tzinfo=UTC), "AVL 60", False),
        (datetime(2026, 11, 22, 10, 0, tzinfo=UTC), "AVL 55", True),  # early reminder <=55
        (datetime(2026, 11, 22, 10, 5, tzinfo=UTC), "AVL 52", False),  # inside [50, 55]
        (datetime(2026, 11, 23, 10, 0, tzinfo=UTC), "AVL 48", True),  # crossed <50
        (datetime(2026, 11, 23, 10, 5, tzinfo=UTC), "AVL 43", True),  # decreasing
        (datetime(2026, 11, 23, 10, 10, tzinfo=UTC), "AVL 38", True),  # decreasing again
    ]
    for tick, raw, expect_alert in events:
        provider.observation = AvailabilityObservation.success(
            AvailabilitySnapshot(AvailabilityStatus.AVAILABLE, raw, tick, None)
        )
        res = await worker.process_job(job_id="j_50", now=tick)
        assert res.alert_triggered is expect_alert

    assert len(outbox.items) == 4
    titles = [item.title for item in outbox.items.values()]
    bodies = [item.body for item in outbox.items.values()]
    assert all("POTHIGAI EXP (12662)" in t and "10 Dec" in t for t in titles)
    assert all("Route: MS (Chennai Egmore) -> RJPM (Rajapalayam)" in b for b in bodies)
