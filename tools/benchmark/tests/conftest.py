"""Shared fixtures: a synthetic sample set (no real photo) and the Fake provider by default."""

from pathlib import Path

import pytest

from benchmark.sample import make_sample


@pytest.fixture(autouse=True)
def _fake_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("FAKE_PROVIDER_SCRIPT", "FAKE_PROVIDER_CALL_LOG", "BENCH_RESEARCH_CATVTON_URL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("FAKE_PROVIDER", "1")


@pytest.fixture(scope="session")
def sample20(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """manifest.jsonl of 20 synthetic cases (the P0.1 acceptance size)."""
    return make_sample(tmp_path_factory.mktemp("sample20"), 20)


@pytest.fixture(scope="session")
def sample3(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return make_sample(tmp_path_factory.mktemp("sample3"), 3)
