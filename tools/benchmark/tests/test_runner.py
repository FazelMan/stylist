"""Runner: one row per case x route x seed, errors recorded without stopping, the emergency
switch, seeds, the ai-worker code path, and research adapters."""

import base64
import csv
import io
import json
from pathlib import Path

import httpx
import pytest
import respx
import yaml
from ai_worker.ai import request as worker_request
from ai_worker.router import FakeAdapter, Router
from PIL import Image

from benchmark.__main__ import EXIT_CONFIG, EXIT_OK, EXIT_RESEARCH, main
from benchmark.manifest import load_manifest
from benchmark.routes import resolve_routes
from benchmark.runner import build_env, run_benchmark

OR_GEMINI = "openrouter:google/gemini-3.1-flash-image"
OR_GPT = "openrouter:openai/gpt-image-2.6"
# The garment_on_model routes of routing.yaml (ADR 0018: APInex only, the free model first).
AX_FREE = "apinex:grok-imagine-2"
AX_PAID = "apinex:free/grok-imagine-2"


def run(manifest: Path, out: Path, *extra: str) -> int:
    return main(
        [
            "run",
            "--manifest",
            str(manifest),
            "--capability",
            "garment_on_model",
            "--out",
            str(out),
            *extra,
        ]
    )


def rows(out: Path) -> list[dict[str, str]]:
    with (out / "results.csv").open(encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def test_provider_errors_are_rows_not_crashes(
    sample3: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    script = tmp_path / "fake.yaml"
    script.write_text(yaml.safe_dump({AX_FREE: "timeout", AX_PAID: "refused"}))
    monkeypatch.setenv("FAKE_PROVIDER_SCRIPT", str(script))
    assert run(sample3, tmp_path / "out", "--routes", "all", "--seeds", "2") == EXIT_OK
    result = rows(tmp_path / "out")
    assert len(result) == 3 * 2 * 2
    by_route = {r["route"].split(":", 1)[1]: r["status"] for r in result}
    assert by_route == {
        "openai_images:grok-imagine-2": "TIMEOUT",
        "openai_images:free/grok-imagine-2": "CONTENT_REFUSED",
    }
    assert all(r["accepted"] == "false" and r["output"] == "" for r in result)
    assert "CONTENT_REFUSED" in (tmp_path / "out" / "report.html").read_text(encoding="utf-8")


def test_seeds_give_one_row_each_and_vary_the_fake_output(sample3: Path, tmp_path: Path) -> None:
    out = tmp_path / "out"
    assert run(sample3, out, "--routes", OR_GEMINI, "--seeds", "3", "--limit", "1") == EXIT_OK
    result = rows(out)
    assert [r["seed"] for r in result] == ["1", "2", "3"]
    outputs = {(out / r["output"]).read_bytes() for r in result}
    assert len(outputs) == 3


def test_flat_garment_is_input_quality_low_without_a_call(tmp_path: Path) -> None:
    img = Image.new("RGB", (800, 1200), (30, 30, 30))
    buf = io.BytesIO()
    img.save(buf, "PNG")
    (tmp_path / "flat.png").write_bytes(buf.getvalue())
    manifest = tmp_path / "manifest.jsonl"
    manifest.write_text(
        json.dumps(
            {
                "id": "flat",
                "refs": [{"path": "flat.png", "role": "GARMENT"}],
                "structured": {"category": "women.tops"},
            }
        )
        + "\n"
    )
    fake = FakeAdapter()
    env = build_env(fake=True, fake_adapter=fake)
    routes = resolve_routes("all", "garment_on_model", env.router.config, research=False)
    result = run_benchmark(
        load_manifest(manifest), "garment_on_model", routes, 1, tmp_path / "out", env
    )
    assert {r.status for r in result} == {"INPUT_QUALITY_LOW"} and fake.calls == []


def test_personal_images_switch_is_respected(sample3: Path, tmp_path: Path) -> None:
    cases = [c for c in load_manifest(sample3) if c.has_person]
    assert cases, "the sample has person photos"
    fake = FakeAdapter()
    env = build_env(
        fake=True,
        fake_adapter=fake,
        providers_override={"openrouter": {"allows_personal_images": False}},
    )
    routes = resolve_routes(OR_GEMINI, "garment_on_model", env.router.config, research=False)
    result = run_benchmark(cases[:1], "garment_on_model", routes, 1, tmp_path / "out", env)
    assert [r.status for r in result] == ["PERSONAL_IMAGES_BLOCKED"]
    assert fake.calls == []


def test_uses_the_worker_code(
    sample3: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Same code, not a copy: the request builder and Router.run_route of ai-worker."""
    seen: list[str] = []
    real_build = worker_request.build_request_for
    real_run_route = Router.run_route

    def spy_build(*args, **kwargs):  # type: ignore[no-untyped-def]
        seen.append("build_request_for")
        return real_build(*args, **kwargs)

    def spy_run_route(self, *args, **kwargs):  # type: ignore[no-untyped-def]
        seen.append("run_route")
        return real_run_route(self, *args, **kwargs)

    monkeypatch.setattr(worker_request, "build_request_for", spy_build)
    monkeypatch.setattr(Router, "run_route", spy_run_route)
    assert run(sample3, tmp_path / "out", "--routes", OR_GEMINI, "--limit", "1") == EXIT_OK
    assert seen == ["build_request_for", "run_route"]


def test_prompt_dir_changes_the_prompt_version(sample3: Path, tmp_path: Path) -> None:
    prompts = tmp_path / "prompts" / "garment_on_model"
    prompts.mkdir(parents=True)
    (prompts / "default.j2").write_text(
        "{# version: garment_on_model/simple@1 #}\nPut the garment on the model.\n"
    )
    out = tmp_path / "out"
    assert (
        run(
            sample3,
            out,
            "--routes",
            OR_GEMINI,
            "--limit",
            "1",
            "--prompt-dir",
            str(tmp_path / "prompts"),
        )
        == EXIT_OK
    )
    assert rows(out)[0]["prompt_version"] == "garment_on_model/simple@1"


def test_exit_codes(sample3: Path, tmp_path: Path) -> None:
    assert run(sample3, tmp_path / "a", "--routes", "research:catvton") == EXIT_RESEARCH
    assert run(sample3, tmp_path / "b", "--routes", "nobody:x") == EXIT_CONFIG
    assert run(tmp_path / "missing.jsonl", tmp_path / "c", "--routes", "all") == EXIT_CONFIG


# ---------- research adapters (--research) ----------

RESEARCH_URL = "http://127.0.0.1:7860/run"


def _png_b64() -> str:
    buf = io.BytesIO()
    Image.new("RGB", (512, 768), (20, 40, 160)).save(buf, "PNG")
    return base64.b64encode(buf.getvalue()).decode()


def test_research_route_without_server_is_a_row(sample3: Path, tmp_path: Path) -> None:
    out = tmp_path / "out"
    assert (
        run(sample3, out, "--routes", "research:catvton", "--research", "--limit", "1") == EXIT_OK
    )
    [row] = rows(out)
    assert row["status"] == "PROVIDER_ERROR" and row["research"] == "true"


def test_research_route_calls_the_local_server(
    sample3: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("BENCH_RESEARCH_CATVTON_URL", RESEARCH_URL)
    out = tmp_path / "out"
    with respx.mock() as mock:
        route = mock.post(RESEARCH_URL).mock(
            return_value=httpx.Response(200, json={"images": [_png_b64()]})
        )
        code = run(
            sample3,
            out,
            "--routes",
            "research:catvton",
            "--research",
            "--limit",
            "1",
            "--seeds",
            "2",
        )
    assert code == EXIT_OK
    sent = json.loads(route.calls.last.request.content)
    assert sent["seed"] == 2 and sent["images"][0]["role"] in ("PERSON", "PERSONA", "GARMENT")
    result = rows(out)
    assert {r["status"] for r in result} == {"OK"} and {r["research"] for r in result} == {"true"}
    assert "غیرتجاری" in (out / "report.html").read_text(encoding="utf-8")


# ---------- real adapter path (respx, no network) ----------


def test_real_openrouter_adapter_with_cost_and_seed(
    sample3: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_PROVIDER", "0")
    monkeypatch.setenv("OPENROUTER_API_KEY", "k-test")
    out = tmp_path / "out"
    body = {
        "data": [{"b64_json": _png_b64()}],
        "model": "google/gemini-3.1-flash-image",
        "usage": {"cost": 0.039},
    }
    with respx.mock(assert_all_called=True) as mock:
        route = mock.post("https://openrouter.ai/api/v1/images").mock(
            return_value=httpx.Response(200, json=body)
        )
        code = run(sample3, out, "--routes", OR_GEMINI, "--limit", "1", "--seeds", "1")
    assert code == EXIT_OK
    assert json.loads(route.calls.last.request.content)["seed"] == 1
    [row] = rows(out)
    assert row["status"] == "OK" and row["adapter"] == "openrouter/openrouter_images"
    assert row["cost"] == "0.039" and row["cost_unit"] == "usd"


def test_server_errors_and_malformed_output_are_rows(
    sample3: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    script = tmp_path / "fake.yaml"
    script.write_text(yaml.safe_dump({AX_FREE: "5xx", AX_PAID: "malformed"}))
    monkeypatch.setenv("FAKE_PROVIDER_SCRIPT", str(script))
    assert run(sample3, tmp_path / "out", "--routes", "all") == EXIT_OK
    assert {r["status"] for r in rows(tmp_path / "out")} == {"PROVIDER_5XX", "MALFORMED_OUTPUT"}


def test_csv_identifies_the_inputs_by_hash(sample3: Path, tmp_path: Path) -> None:
    out = tmp_path / "out"
    assert run(sample3, out, "--routes", OR_GEMINI, "--limit", "1") == EXIT_OK
    [row] = rows(out)
    case = load_manifest(sample3)[0]
    import hashlib

    assert row["input_sha256"].split() == [
        hashlib.sha256(r.path.read_bytes()).hexdigest() for r in case.refs
    ]


def test_research_server_must_be_local(
    sample3: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Golden-set photos of real people go only to the researcher's machine (Decision Q112)."""
    monkeypatch.setenv("BENCH_RESEARCH_CATVTON_URL", "https://research.example.com/run")
    out = tmp_path / "out"
    with respx.mock(assert_all_called=False) as mock:
        remote = mock.post("https://research.example.com/run")
        code = run(sample3, out, "--routes", "research:catvton", "--research", "--limit", "1")
    assert code == EXIT_OK and not remote.called
    [row] = rows(out)
    assert row["status"] == "PROVIDER_ERROR" and "local" in row["error_detail"]
