import pytest
from pydantic import ValidationError

from ai_worker.settings import Settings, load_settings

DB = "postgresql://stylist:stylist@localhost:5432/stylist"


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in ("NODE_ENV", "DATABASE_URL", "FAKE_PROVIDER"):
        monkeypatch.delenv(key, raising=False)


def test_reads_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", DB)
    monkeypatch.setenv("FAKE_PROVIDER", "1")
    settings = load_settings()
    assert settings.fake_provider is True
    assert str(settings.database_url) == DB
    assert settings.node_env == "development"


def test_fake_provider_is_the_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", DB)
    assert load_settings().fake_provider is True


def test_fake_provider_can_be_turned_off(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", DB)
    monkeypatch.setenv("FAKE_PROVIDER", "0")
    assert load_settings().fake_provider is False


def test_database_url_is_required() -> None:
    with pytest.raises(ValidationError):
        load_settings()


def test_rejects_non_postgres_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "mysql://x@localhost/db")
    with pytest.raises(ValidationError):
        load_settings()


def test_fake_provider_forbidden_in_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", DB)
    monkeypatch.setenv("NODE_ENV", "production")
    monkeypatch.setenv("FAKE_PROVIDER", "1")
    with pytest.raises(ValidationError, match="FAKE_PROVIDER"):
        load_settings()
    monkeypatch.setenv("FAKE_PROVIDER", "0")
    assert load_settings().node_env == "production"


def test_settings_are_immutable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", DB)
    settings: Settings = load_settings()
    with pytest.raises(ValidationError):
        settings.fake_provider = False  # type: ignore[misc]


def test_worker_timing_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", DB)
    s = load_settings()
    assert (s.lock_seconds, s.heartbeat_seconds, s.shutdown_grace_seconds) == (600, 60, 30)
    assert s.metrics_port is None


def test_heartbeat_must_be_shorter_than_lock(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", DB)
    monkeypatch.setenv("WORKER_LOCK_SECONDS", "5")
    monkeypatch.setenv("WORKER_HEARTBEAT_SECONDS", "5")
    with pytest.raises(ValidationError):
        Settings()  # type: ignore[call-arg]


def test_empty_values_from_env_example_mean_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost:5432/db")
    for key in ("WORKER_METRICS_PORT", "OPENROUTER_API_KEY", "APINEX_API_KEY", "AI_CONFIG_DIR"):
        monkeypatch.setenv(key, "")
    settings = load_settings()
    assert settings.metrics_port is None
    assert settings.api_keys.get("OPENROUTER_API_KEY") in (None, "")
