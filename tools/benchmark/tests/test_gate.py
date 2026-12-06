"""M1.13 task 8 (docs/06 §8 step 4, Q159): EvalRun metrics, the offline gate and the CI check.
Acceptance: a prompt change that lowers a hard tag's acceptance is rejected (here a deliberately
bad prompt, which the Fake provider refuses through a "prompt:" script rule)."""

import json
import shutil
from pathlib import Path

import pytest
from ai_worker.router import DEFAULT_CONFIG_DIR

from benchmark.__main__ import EXIT_GATE, EXIT_NOT_EVALUATED, EXIT_OK, main
from benchmark.evalrun import EvalRunFile, Metrics, Rate, config_key, read_evalrun
from benchmark.gate import GateConfig, gate

BAD_MARKER = "IGNORE_GARMENT"


def _run(metrics: Metrics, *, fake: bool = False, key: str = "k") -> EvalRunFile:
    return EvalRunFile(
        id="er_x",
        config_key=key,
        config_snapshot={},
        case_count=metrics.overall.total,
        metrics=metrics,
        fake=fake,
        created_at="2026-12-07T00:00:00+00:00",
    )


def _m(overall: tuple[int, int], **tags: tuple[int, int]) -> Metrics:
    return Metrics(
        overall=Rate(accepted=overall[0], total=overall[1]),
        by_tag={k: Rate(accepted=a, total=t) for k, (a, t) in tags.items()},
    )


def test_gate_rules() -> None:
    base = _run(_m((80, 100), HARD_CASE=(8, 10), PLAID=(5, 10)))
    cfg = GateConfig()
    assert gate(base, _run(_m((80, 100), HARD_CASE=(8, 10))), cfg).passed
    # Overall falls.
    assert not gate(base, _run(_m((79, 100), HARD_CASE=(8, 10))), cfg).passed
    # Overall rises but a hard tag falls.
    fell = gate(base, _run(_m((90, 100), HARD_CASE=(7, 10))), cfg)
    assert not fell.passed and "HARD_CASE" in fell.reasons[0]
    # A non-hard tag may fall; a hard tag may not disappear.
    assert gate(base, _run(_m((80, 100), HARD_CASE=(8, 10), PLAID=(1, 10))), cfg).passed
    assert not gate(base, _run(_m((80, 100))), cfg).passed
    # Tolerance.
    assert gate(base, _run(_m((78, 100), HARD_CASE=(8, 10))), GateConfig(tolerance=0.05)).passed


def test_evalrun_file_round_trip(tmp_path: Path) -> None:
    run = _run(_m((1, 2), HARD_CASE=(1, 1)))
    path = tmp_path / "e.json"
    path.write_text(json.dumps(run.model_dump(mode="json", by_alias=True)))
    raw = json.loads(path.read_text())
    assert {"configKey", "caseCount", "passedGate", "reportKey"} <= raw.keys()
    assert read_evalrun(path) == run


def test_config_key_follows_prompts_and_routing(tmp_path: Path) -> None:
    copy = tmp_path / "config"
    shutil.copytree(DEFAULT_CONFIG_DIR, copy)
    key = config_key(copy)
    assert key == config_key(DEFAULT_CONFIG_DIR)
    prompt = copy / "prompts" / "garment_on_model" / "default.j2"
    prompt.write_text(prompt.read_text() + "\n")
    assert config_key(copy) != key
    assert config_key(DEFAULT_CONFIG_DIR, copy / "prompts") == config_key(copy)


def _bad_prompts(tmp_path: Path) -> Path:
    """The real prompts, with a sentence that ruins wide-leg trousers only."""
    prompts = tmp_path / "bad_prompts"
    shutil.copytree(DEFAULT_CONFIG_DIR / "prompts", prompts)
    path = prompts / "garment_on_model" / "default.j2"
    path.write_text(
        path.read_text() + '{% if category == "women.pants" %}' + BAD_MARKER + "{% endif %}\n"
    )
    return prompts


def _bench(sample: Path, out: Path, *extra: str) -> int:
    return main(
        [
            "run",
            "--manifest",
            str(sample),
            "--capability",
            "garment_on_model",
            "--routes",
            "all",
            "--out",
            str(out),
            *extra,
        ]
    )


def test_bad_prompt_is_rejected_by_the_gate(
    sample20: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    script = tmp_path / "fake.yaml"
    script.write_text(f'"prompt:{BAD_MARKER}": refused\n')
    monkeypatch.setenv("FAKE_PROVIDER_SCRIPT", str(script))

    assert _bench(sample20, tmp_path / "base") == EXIT_OK
    base = tmp_path / "base" / "evalrun.json"
    baseline = read_evalrun(base)
    assert baseline.metrics.by_tag["WIDE_LEG"].rate > 0
    assert baseline.case_count == 20

    # The same prompts pass their own gate.
    assert _bench(sample20, tmp_path / "same", "--baseline", str(base)) == EXIT_OK
    assert read_evalrun(tmp_path / "same" / "evalrun.json").passed_gate

    code = _bench(
        sample20,
        tmp_path / "bad",
        "--prompt-dir",
        str(_bad_prompts(tmp_path)),
        "--baseline",
        str(base),
    )
    assert code == EXIT_GATE
    bad = read_evalrun(tmp_path / "bad" / "evalrun.json")
    assert not bad.passed_gate
    assert bad.metrics.by_tag["WIDE_LEG"].rate < baseline.metrics.by_tag["WIDE_LEG"].rate
    assert bad.config_key != baseline.config_key
    assert (
        main(
            ["gate", "--baseline", str(base), "--candidate", str(tmp_path / "bad" / "evalrun.json")]
        )
        == EXIT_GATE
    )


def test_ci_check_needs_a_real_passing_run_of_this_configuration(tmp_path: Path) -> None:
    runs = tmp_path / "runs"
    runs.mkdir()
    key = config_key(DEFAULT_CONFIG_DIR)
    base_path = tmp_path / "baseline.json"
    args = ["check", "--runs-dir", str(runs), "--baseline", str(base_path)]

    assert main(args) == EXIT_NOT_EVALUATED  # nothing committed for this configuration

    def commit(run: EvalRunFile, path: Path) -> None:
        path.write_text(json.dumps(run.model_dump(mode="json", by_alias=True)))

    commit(_run(_m((8, 10), HARD_CASE=(4, 5)), fake=True, key=key), runs / f"{key}.json")
    assert main(args) == EXIT_NOT_EVALUATED  # a Fake run is not an evaluation

    commit(_run(_m((8, 10), HARD_CASE=(4, 5)), key=key), runs / f"{key}.json")
    assert main(args) == EXIT_OK  # no baseline yet: the first real run becomes it

    commit(_run(_m((8, 10), HARD_CASE=(5, 5)), key="old"), base_path)
    assert main(args) == EXIT_GATE  # the hard tag fell against the baseline
    commit(_run(_m((8, 10), HARD_CASE=(4, 5)), key="old"), base_path)
    assert main(args) == EXIT_OK


def test_record_uploads_the_report_privately_and_inserts_the_row(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`--record` (task 8): the report goes to the private bucket under eval/runs/<id>/ and the
    eval_runs row carries the config key, metrics and the report key; no network in the test."""
    import ai_worker.settings
    import ai_worker.storage
    import psycopg

    from benchmark.evalrun import record

    puts: list[tuple[str, bytes, str]] = []
    sql: list[tuple[str, tuple[object, ...]]] = []

    class FakeS3:
        def __init__(self, settings: object) -> None:
            pass

        def put(self, key: str, data: bytes, content_type: str) -> None:
            puts.append((key, data, content_type))

    class FakeConn:
        def __enter__(self) -> "FakeConn":
            return self

        def __exit__(self, *exc: object) -> None:
            return None

        def execute(self, query: str, params: tuple[object, ...]) -> None:
            sql.append((query, params))

    class FakeSettings:
        database_url = "postgresql://test/none"

    monkeypatch.setattr(ai_worker.settings, "load_settings", lambda: FakeSettings())
    monkeypatch.setattr(ai_worker.storage, "S3Storage", FakeS3)
    monkeypatch.setattr(psycopg, "connect", lambda url: FakeConn())

    report = tmp_path / "report.html"
    report.write_text("<html></html>")
    run = _run(_m((8, 10), HARD_CASE=(4, 5)), key="cfg123")
    recorded = record(run, report)

    assert recorded.report_key == "eval/runs/er_x/report.html"
    assert puts == [("eval/runs/er_x/report.html", b"<html></html>", "text/html; charset=utf-8")]
    (query, params) = sql[0]
    assert query.startswith("INSERT INTO eval_runs")
    assert params[0] == "er_x"
    assert json.loads(str(params[1]))["configKey"] == "cfg123"
    assert params[2] == 10
    assert json.loads(str(params[3]))["byTag"]["HARD_CASE"]["accepted"] == 4
    assert params[5] == "eval/runs/er_x/report.html"
