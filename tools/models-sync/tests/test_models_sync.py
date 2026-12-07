"""tools/models-sync with mocked HTTP (respx): upsert, REMOVED, routed-model warning and exit codes
(PROGRESS.md M1.5 plan; Decision Q34, Q99). No network, no database."""

import json
from collections.abc import Iterable
from datetime import UTC, datetime

import httpx
import pytest
import respx
from ai_worker.router import load_router_config

from models_sync.__main__ import EXIT_FETCH, EXIT_ROUTED_MODEL, run
from models_sync.catalog import routed_model_problems, sync_provider
from models_sync.fetch import CatalogEntry, SyncError, fetch_provider

OR = "https://openrouter.ai/api/v1"
AX = "https://api.apinex.bond/v1"
KEYS = {"OPENROUTER_API_KEY": "k-or", "APINEX_API_KEY": "k-ax"}
NOW = datetime(2026, 12, 5, tzinfo=UTC)
CONFIG = load_router_config()
ROUTED = {
    (r.provider, r.model)
    for routes in CONFIG.routing.capabilities.values()
    for r in routes
    if r.provider in CONFIG.providers
}


class MemoryRepo:
    def __init__(self, rows: dict[tuple[str, str], str] | None = None) -> None:
        self.checks: list[tuple[datetime, list[str]]] = []
        self.rows = dict(rows or {})
        self.entries: dict[tuple[str, str], CatalogEntry] = {}

    def statuses(self, provider: str) -> dict[str, str]:
        return {m: s for (p, m), s in self.rows.items() if p == provider}

    def upsert(self, entries: list[CatalogEntry], seen_at: datetime) -> None:
        for e in entries:
            self.rows[(e.provider, e.model_id)] = "DEPRECATED" if e.deprecated else "ACTIVE"
            self.entries[(e.provider, e.model_id)] = e

    def record_check(self, checked_at: datetime, problems: list[str]) -> None:
        self.checks.append((checked_at, problems))

    def mark_removed(self, provider: str, model_ids: Iterable[str]) -> None:
        for m in model_ids:
            self.rows[(provider, m)] = "REMOVED"


def model(mid: str, out: str = "text", inp: tuple[str, ...] = ("text",), **extra: object) -> dict:
    return {
        "id": mid,
        "architecture": {"input_modalities": list(inp), "output_modalities": [out]},
        "pricing": {"prompt": "0.000003"},
        "supported_parameters": [],
        **extra,
    }


def mock_lists(
    mock: respx.MockRouter,
    *,
    images: list[dict] | None = None,
    text: list[dict] | None = None,
    apinex: list[dict] | None = None,
) -> None:
    routed_or = [m for p, m in ROUTED if p == "openrouter"]
    routed_ax = [m for p, m in ROUTED if p == "apinex"]
    images = (
        images
        if images is not None
        else [model(m, "image", ("text", "image"), max_input_images=4) for m in routed_or]
    )
    mock.get(f"{OR}/images/models").respond(200, json={"data": images})
    mock.get(f"{OR}/models", params={"output_modalities": "image"}).respond(
        200, json={"data": images}
    )
    text = text if text is not None else [model(m, inp=("text", "image")) for m in routed_or]
    mock.get(f"{OR}/models").respond(200, json={"data": text})
    apinex = apinex if apinex is not None else [model(m) for m in routed_ax]
    mock.get(f"{AX}/models").respond(200, json={"data": apinex})


@respx.mock
def test_sync_upserts_both_providers_and_exits_zero(capsys: pytest.CaptureFixture[str]) -> None:
    # An image model listed by OpenRouter whether or not routing uses OpenRouter today (P0.3).
    image_model = "google/gemini-3.1-flash-image"
    routed_or = [m for p, m in ROUTED if p == "openrouter"]
    mock_lists(
        respx.mock,
        images=[
            model(m, "image", ("text", "image"), max_input_images=4)
            for m in {*routed_or, image_model}
        ],
    )
    repo = MemoryRepo()
    with httpx.Client() as client:
        assert run(CONFIG, repo, client, KEYS, lambda: NOW) == 0
    assert {k for k, s in repo.rows.items() if s == "ACTIVE"} >= ROUTED
    image = repo.entries[("openrouter", image_model)]
    assert (
        image.output_modality == "IMAGE" and image.supports_image_in and image.max_ref_images == 4
    )
    logs = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert {entry["provider"] for entry in logs if "provider" in entry} == {"openrouter", "apinex"}
    # Bearer keys never reach the log.
    assert "k-or" not in json.dumps(logs)


@respx.mock
def test_auth_header_and_extra_headers_are_sent() -> None:
    mock_lists(respx.mock)
    with httpx.Client() as client:
        run(CONFIG, MemoryRepo(), client, KEYS, lambda: NOW)
    first = respx.mock.calls[0].request
    assert first.headers["Authorization"] == "Bearer k-or"
    assert "HTTP-Referer" in first.headers


def test_unlisted_models_become_removed_and_new_ones_are_reported() -> None:
    repo = MemoryRepo({("openrouter", "old/model"): "ACTIVE", ("openrouter", "gone/x"): "REMOVED"})
    entries = [CatalogEntry("openrouter", "new/model", "TEXT", False)]
    report = sync_provider(repo, "openrouter", entries, NOW)
    assert report.added == ["new/model"] and report.removed == ["old/model"]
    assert repo.rows[("openrouter", "old/model")] == "REMOVED"
    # A model that comes back is ACTIVE again.
    sync_provider(repo, "openrouter", [CatalogEntry("openrouter", "old/model", "TEXT", False)], NOW)
    assert repo.rows[("openrouter", "old/model")] == "ACTIVE"


@respx.mock
def test_removed_routed_model_warns_and_exits_2(capsys: pytest.CaptureFixture[str]) -> None:
    # Any model routing uses today (APInex-only since P0.3) disappears from its provider's list.
    provider, dropped = sorted(ROUTED)[0]
    routed_or = sorted(m for p, m in ROUTED if p == "openrouter" and m != dropped)
    routed_ax = sorted(m for p, m in ROUTED if p == "apinex" and m != dropped)
    mock_lists(
        respx.mock,
        images=[model(m, "image", ("text", "image")) for m in routed_or],
        text=[model(m, inp=("text", "image")) for m in routed_or],
        apinex=[model(m) for m in routed_ax],
    )
    repo = MemoryRepo({(provider, dropped): "ACTIVE"})
    before = CONFIG.model_dump()
    with httpx.Client() as client:
        assert run(CONFIG, repo, client, KEYS, lambda: NOW) == EXIT_ROUTED_MODEL
    assert repo.rows[(provider, dropped)] == "REMOVED"
    # The problems are stored for the admin alert (Q99).
    assert repo.checks and repo.checks[-1][0] == NOW and dropped in repo.checks[-1][1][0]
    warns = [json.loads(line) for line in capsys.readouterr().out.splitlines() if '"WARN"' in line]
    assert warns and all(dropped in w["detail"] and "REMOVED" in w["detail"] for w in warns)
    # Routing is never changed automatically.
    assert CONFIG.model_dump() == before


@respx.mock
def test_deprecated_routed_model_warns() -> None:
    routed_ax = sorted(m for p, m in ROUTED if p == "apinex")
    mock_lists(
        respx.mock,
        apinex=[model(m, expiration_date="2027-01-01") for m in routed_ax],
    )
    repo = MemoryRepo()
    with httpx.Client() as client:
        assert run(CONFIG, repo, client, KEYS, lambda: NOW) == EXIT_ROUTED_MODEL
    problems = routed_model_problems(CONFIG, repo)
    assert problems and all("DEPRECATED" in p for p in problems)


@pytest.mark.parametrize(
    "failure",
    [
        httpx.Response(500),
        httpx.Response(401),
        httpx.Response(200, text="not json"),
        httpx.Response(200, json={"models": []}),
        httpx.ConnectTimeout("t"),
    ],
)
@respx.mock
def test_failed_list_removes_nothing_and_exits_1(failure: object) -> None:
    mock_lists(respx.mock)
    route = respx.mock.get(f"{AX}/models")
    if isinstance(failure, Exception):
        route.mock(side_effect=failure)
    else:
        route.mock(return_value=failure)
    repo = MemoryRepo({("apinex", "claude-sonnet-5.5"): "ACTIVE"})
    with httpx.Client() as client:
        code = run(CONFIG, repo, client, KEYS, lambda: NOW)
    assert repo.rows[("apinex", "claude-sonnet-5.5")] == "ACTIVE"
    assert code == EXIT_FETCH


@respx.mock
def test_missing_key_exits_1_without_calling_that_provider() -> None:
    mock_lists(respx.mock)
    with httpx.Client() as client:
        code = run(CONFIG, MemoryRepo(), client, {"OPENROUTER_API_KEY": "k"}, lambda: NOW)
    assert code in (EXIT_FETCH, EXIT_ROUTED_MODEL)
    assert not any(str(c.request.url).startswith(AX) for c in respx.mock.calls)


@respx.mock
def test_fetch_provider_raises_sync_error_on_bad_shape() -> None:
    respx.mock.get(f"{AX}/models").respond(200, json={"data": [{"no_id": 1}]})
    with httpx.Client() as client, pytest.raises(SyncError):
        fetch_provider(client, "apinex", CONFIG.providers["apinex"], "k")
