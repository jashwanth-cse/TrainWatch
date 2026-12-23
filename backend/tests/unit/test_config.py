"""Tests for credential-free process configuration."""

import pytest

from trainwatch.config import AppSettings


def test_settings_use_safe_local_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    """Use credential-free defaults when supported variables are absent."""
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("LOG_LEVEL", raising=False)
    monkeypatch.delenv("TRAIN_API_BASE_URL", raising=False)
    monkeypatch.delenv("TRAIN_SCHEDULE_CDN_BASE_URL", raising=False)
    monkeypatch.delenv("GOOGLE_CLOUD_PROJECT", raising=False)
    monkeypatch.delenv("GCP_PROJECT", raising=False)
    monkeypatch.delenv("FIRESTORE_DATABASE_ID", raising=False)

    assert AppSettings.from_environment() == AppSettings(
        app_env="local",
        log_level="INFO",
        train_api_base_url="https://example.invalid",
        train_schedule_cdn_base_url="https://trains.jashh.me",
        project_id="",
        firestore_database_id="(default)",
    )


def test_settings_normalize_supported_values(monkeypatch: pytest.MonkeyPatch) -> None:
    """Normalize accepted environment and logging values consistently."""
    monkeypatch.setenv("APP_ENV", "TEST")
    monkeypatch.setenv("LOG_LEVEL", "warning")
    monkeypatch.setenv("TRAIN_API_BASE_URL", "https://trains.example.test/")
    monkeypatch.setenv("TRAIN_SCHEDULE_CDN_BASE_URL", "https://cdn.example.test/")
    monkeypatch.setenv("GOOGLE_CLOUD_PROJECT", "trainwatch-test")
    monkeypatch.setenv("FIRESTORE_DATABASE_ID", "custom-db")

    assert AppSettings.from_environment() == AppSettings(
        app_env="test",
        log_level="WARNING",
        train_api_base_url="https://trains.example.test",
        train_schedule_cdn_base_url="https://cdn.example.test",
        project_id="trainwatch-test",
        firestore_database_id="custom-db",
    )


def test_settings_falls_back_to_gcp_project(monkeypatch: pytest.MonkeyPatch) -> None:
    """Read GCP_PROJECT when GOOGLE_CLOUD_PROJECT is unset."""
    monkeypatch.delenv("GOOGLE_CLOUD_PROJECT", raising=False)
    monkeypatch.setenv("GCP_PROJECT", "fallback-project")

    settings = AppSettings.from_environment()
    assert settings.project_id == "fallback-project"


def test_alert_registration_guard_defaults_on_for_deployed_backends(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "staging")
    monkeypatch.delenv("REQUIRE_REGISTERED_DEVICE_FOR_ALERTS", raising=False)
    assert AppSettings.from_environment().require_registered_device_for_alerts is True
    monkeypatch.setenv("REQUIRE_REGISTERED_DEVICE_FOR_ALERTS", "false")
    assert AppSettings.from_environment().require_registered_device_for_alerts is False


@pytest.mark.parametrize(
    ("name", "value", "message"),
    [
        ("APP_ENV", "unknown", "APP_ENV must be one of"),
        ("LOG_LEVEL", "verbose", "LOG_LEVEL must be one of"),
        ("TRAIN_API_BASE_URL", "not-a-url", "TRAIN_API_BASE_URL must be an HTTP"),
        ("TRAIN_SCHEDULE_CDN_BASE_URL", "not-a-url", "TRAIN_SCHEDULE_CDN_BASE_URL must be an HTTP"),
    ],
)
def test_settings_reject_unknown_values(
    monkeypatch: pytest.MonkeyPatch,
    name: str,
    value: str,
    message: str,
) -> None:
    """Reject unsupported configuration rather than silently accepting it."""
    monkeypatch.setenv(name, value)

    with pytest.raises(ValueError, match=message):
        AppSettings.from_environment()


@pytest.mark.parametrize(
    ("name", "value", "message"),
    [
        ("RATE_LIMIT_PER_MINUTE", "0", "RATE_LIMIT_PER_MINUTE"),
        ("RATE_LIMIT_PER_MINUTE", "bad", "RATE_LIMIT_PER_MINUTE"),
        ("AUTH_ATTEMPTS_PER_MINUTE", "0", "AUTH_ATTEMPTS_PER_MINUTE"),
        ("AUTH_ATTEMPTS_PER_MINUTE", "bad", "AUTH_ATTEMPTS_PER_MINUTE"),
        ("REQUEST_TIMEOUT_SECONDS", "0", "REQUEST_TIMEOUT_SECONDS"),
        ("REQUEST_TIMEOUT_SECONDS", "nan", "REQUEST_TIMEOUT_SECONDS"),
        ("REQUEST_TIMEOUT_SECONDS", "bad", "REQUEST_TIMEOUT_SECONDS"),
        ("ENABLE_RATE_LIMITER", "bad", "ENABLE_RATE_LIMITER"),
    ],
)
def test_settings_reject_unsafe_limits(
    monkeypatch: pytest.MonkeyPatch, name: str, value: str, message: str
) -> None:
    monkeypatch.setenv(name, value)
    with pytest.raises(ValueError, match=message):
        AppSettings.from_environment()


def test_settings_read_security_configuration(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENABLE_RATE_LIMITER", "false")
    monkeypatch.setenv("APP_CHECK_ALLOWED_APP_IDS", " android-app , , web-app ")
    monkeypatch.setenv("SCHEDULER_SERVICE_ACCOUNT", "scheduler@example.test")
    monkeypatch.setenv("SCHEDULER_OIDC_AUDIENCE", "https://service.run.app")
    monkeypatch.setenv("INTERNAL_SERVICE_KEY", "local-test-only")
    settings = AppSettings.from_environment()
    assert settings.enable_rate_limiter is False
    assert settings.app_check_allowed_app_ids == ("android-app", "web-app")
    assert settings.scheduler_service_account == "scheduler@example.test"
    assert settings.scheduler_oidc_audience == "https://service.run.app"
    assert settings.internal_service_key == "local-test-only"
