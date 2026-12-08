"""M4.1 (ADR 0036): a domestic route becomes the default only with >= 90 % of the best external
route's golden acceptance, in the same real run; CI refuses a routing.yaml that leads with it
otherwise."""

import json
import shutil
from pathlib import Path

import yaml
from ai_worker.router import DEFAULT_CONFIG_DIR

from benchmark.__main__ import EXIT_GATE, EXIT_NOT_EVALUATED, EXIT_OK, main
from benchmark.evalrun import EvalRunFile, Metrics, Rate, config_key
from benchmark.gate import domestic_gate

GPU = "local_gpu:openai_images:open-edit-v1"
AX = "apinex:openai_images:free/nano-banana-2"


def _run(
    routes: dict[str, tuple[int, int]],
    *,
    fake: bool = False,
    key: str = "k",
    capability: str = "consumer_tryon",
) -> EvalRunFile:
    total = sum(t for _, t in routes.values())
    return EvalRunFile(
        id="er_d",
        config_key=key,
        config_snapshot={"capability": capability},
        case_count=total,
        metrics=Metrics(
            overall=Rate(accepted=sum(a for a, _ in routes.values()), total=total),
            by_route={k: Rate(accepted=a, total=t) for k, (a, t) in routes.items()},
        ),
        fake=fake,
        created_at="2026-12-08T00:00:00+00:00",
    )


def test_ninety_percent_of_the_best_external_route_passes() -> None:
    # 0.72 >= 0.9 x 0.80
    assert domestic_gate(_run({GPU: (36, 50), AX: (40, 50)}), {"local_gpu"}).passed


def test_below_ninety_percent_fails() -> None:
    result = domestic_gate(_run({GPU: (35, 50), AX: (40, 50)}), {"local_gpu"})
    assert not result.passed and "0.700 < 0.90" in result.reasons[0]


def test_too_few_golden_cases_or_a_fake_run_say_nothing() -> None:
    assert not domestic_gate(_run({GPU: (10, 10), AX: (5, 10)}), {"local_gpu"}).passed
    assert not domestic_gate(_run({GPU: (50, 50), AX: (40, 50)}, fake=True), {"local_gpu"}).passed


def test_an_in_process_cpu_route_never_stands_in_for_the_gpu_model() -> None:
    cpu = "local:-:background_removal_onnx"
    result = domestic_gate(_run({cpu: (50, 50), AX: (40, 50)}), {"local_gpu"})
    assert not result.passed and "no domestic route in the run" in result.reasons


def test_both_sides_are_needed() -> None:
    assert not domestic_gate(_run({GPU: (50, 50)}), {"local_gpu"}).passed
    assert not domestic_gate(_run({AX: (50, 50)}), {"local_gpu"}).passed


def _config_leading_with_gpu(tmp: Path) -> Path:
    cfg = tmp / "config"
    shutil.copytree(DEFAULT_CONFIG_DIR, cfg)
    routing = yaml.safe_load((cfg / "routing.yaml").read_text(encoding="utf-8"))
    gpu = {"provider": "local_gpu", "protocol": "openai_images", "model": "open-edit-v1"}
    routing["capabilities"]["consumer_tryon"].insert(0, gpu)
    (cfg / "routing.yaml").write_text(yaml.safe_dump(routing), encoding="utf-8")
    return cfg


def _commit(run: EvalRunFile, runs: Path) -> None:
    runs.mkdir(parents=True, exist_ok=True)
    (runs / f"{run.config_key}.json").write_text(
        json.dumps(run.model_dump(mode="json", by_alias=True)), encoding="utf-8"
    )


def test_ci_refuses_a_domestic_default_without_the_gate(tmp_path: Path) -> None:
    cfg = _config_leading_with_gpu(tmp_path)
    key = config_key(cfg)
    runs = tmp_path / "runs"
    _commit(_run({GPU: (30, 50), AX: (40, 50)}, key=key), runs)
    args = ["check", "--runs-dir", str(runs), "--baseline", str(tmp_path / "none.json")]
    assert main([*args, "--config-dir", str(cfg)]) == EXIT_GATE
    # The same configuration with a passing golden run is accepted.
    _commit(_run({GPU: (38, 50), AX: (40, 50)}, key=key), runs)
    assert main([*args, "--config-dir", str(cfg)]) == EXIT_OK


def test_ci_needs_a_golden_run_of_the_capability_it_leads(tmp_path: Path) -> None:
    cfg = _config_leading_with_gpu(tmp_path)
    runs = tmp_path / "runs"
    # A passing run, but of another capability: not evidence for consumer_tryon.
    run = _run({GPU: (45, 50), AX: (40, 50)}, key=config_key(cfg), capability="garment_on_model")
    _commit(run, runs)
    args = ["check", "--runs-dir", str(runs), "--baseline", str(tmp_path / "none.json")]
    assert main([*args, "--config-dir", str(cfg)]) == EXIT_NOT_EVALUATED


def test_domestic_gate_command(tmp_path: Path) -> None:
    path = tmp_path / "evalrun.json"
    path.write_text(
        json.dumps(_run({GPU: (45, 50), AX: (46, 50)}).model_dump(mode="json", by_alias=True)),
        encoding="utf-8",
    )
    assert main(["domestic-gate", "--run", str(path)]) == EXIT_OK
