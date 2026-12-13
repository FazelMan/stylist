"""`uv run benchmark` (docs/05 §4, phase 0 P0.1).

    benchmark run --manifest golden/manifest.jsonl --capability garment_on_model \\
        --routes all --seeds 3 --out runs/<name> [--prompt-dir DIR] [--research] [--limit N]
    benchmark make-sample --out samples/synthetic [--count 20]
    benchmark gate --baseline base.json --candidate evalrun.json [--gate-config gate.yaml]
    benchmark check --runs-dir eval/runs --baseline eval/baseline.json [--gate-config gate.yaml]
    benchmark rescore --run runs/<name> --manifest m.jsonl [--capability C] [--models-dir DIR]
    benchmark label-sheet --run runs/<name> [--title TEXT]
    benchmark calibrate --run runs/<name> --labels a.txt [b.txt] [--out DIR]
    benchmark enrich-accuracy --manifest labelled/manifest.jsonl --categories categories.json \
        --out runs/<name> [--target 0.8]

`run` always writes evalrun.json (docs/06 §5); `--record` also stores it in eval_runs and the
report in the private bucket; `--baseline` applies the offline gate (docs/06 §8, M1.13).

FAKE_PROVIDER=1 (the default, as in the worker) makes no provider call. With FAKE_PROVIDER=0 the
real adapters run with the API keys from the environment.

Exit codes: 0 the run finished (provider errors and QC rejections are results, not failures);
1 manifest, route or configuration error; 2 a research route without --research; 3 the gate
rejected the candidate (enrich-accuracy: category accuracy under the target); 4 no committed
result for the current configuration (rule 12)."""

import argparse
import csv
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

from ai_worker.log import log
from ai_worker.router import DEFAULT_CONFIG_DIR, ConfigError, load_router_config

from benchmark.calibrate import CalibrationError, agreement, calibrate, load_items
from benchmark.calibrate import write_report as write_calibration
from benchmark.enrich_accuracy import (
    DEFAULT_TARGET,
    AccuracyError,
    load_cases,
    load_categories,
    run_accuracy,
    score,
    write_report,
)
from benchmark.evalrun import build_evalrun, config_key, read_evalrun, record, write_evalrun
from benchmark.gate import domestic_gate, gate, load_gate_config
from benchmark.labels import LabelError, read_labels, write_label_sheet
from benchmark.manifest import ManifestError, load_manifest
from benchmark.report import write_csv, write_html
from benchmark.routes import ResearchNotAllowed, RouteError, resolve_routes
from benchmark.runner import build_env, rescore, run_benchmark
from benchmark.sample import make_sample

EXIT_OK = 0
EXIT_CONFIG = 1
EXIT_RESEARCH = 2
EXIT_GATE = 3
EXIT_NOT_EVALUATED = 4


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="benchmark")
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser("run", help="run every case x route x seed and write the report")
    run.add_argument("--manifest", type=Path, required=True)
    run.add_argument("--capability", default="garment_on_model")
    run.add_argument("--routes", default="all", help="all, or provider:model[,provider:model]")
    run.add_argument("--seeds", type=int, default=1)
    run.add_argument("--out", type=Path, required=True)
    run.add_argument("--prompt-dir", type=Path, help="folder shaped like config/prompts")
    run.add_argument("--research", action="store_true", help="allow research:<name> routes")
    run.add_argument(
        "--compose-refs",
        action="store_true",
        help="routes outside routing.yaml get the references as one collage (ai/collage.py)",
    )
    run.add_argument("--limit", type=int, help="only the first N cases")
    run.add_argument(
        "--retries", type=int, default=0, help="extra calls after a timeout, 5xx or rate limit"
    )
    run.add_argument(
        "--models-dir",
        type=Path,
        default=Path(os.environ["LOCAL_MODELS_DIR"])
        if os.environ.get("LOCAL_MODELS_DIR")
        else None,
        help="licensed local QC models (ADR 0043); default LOCAL_MODELS_DIR",
    )
    run.add_argument("--record", action="store_true", help="store in eval_runs and upload report")
    run.add_argument("--baseline", type=Path, help="evalrun.json to gate against")
    run.add_argument("--gate-config", type=Path, help="hard tags and tolerance (gate.yaml)")
    g = sub.add_parser("gate", help="compare a candidate EvalRun with the baseline")
    g.add_argument("--baseline", type=Path, required=True)
    g.add_argument("--candidate", type=Path, required=True)
    g.add_argument("--gate-config", type=Path)
    c = sub.add_parser("check", help="CI: the current configuration has a passing EvalRun")
    c.add_argument("--runs-dir", type=Path, required=True)
    c.add_argument("--baseline", type=Path, required=True)
    c.add_argument("--gate-config", type=Path)
    c.add_argument("--config-dir", type=Path, default=DEFAULT_CONFIG_DIR)
    d = sub.add_parser(
        "domestic-gate", help="M4.1: a domestic route reaches 90 %% of the best external one"
    )
    d.add_argument("--run", type=Path, required=True, help="evalrun.json of a real golden run")
    d.add_argument("--config-dir", type=Path, default=DEFAULT_CONFIG_DIR)
    acc = sub.add_parser("enrich-accuracy", help="M1.8: category, fit, length_class accuracy")
    acc.add_argument("--manifest", type=Path, required=True)
    acc.add_argument("--categories", type=Path, required=True)
    acc.add_argument("--out", type=Path, required=True)
    acc.add_argument("--target", type=float, default=DEFAULT_TARGET)
    acc.add_argument("--limit", type=int, help="only the first N cases")
    rs = sub.add_parser("rescore", help="QC again on a run's stored outputs (no provider call)")
    rs.add_argument("--run", type=Path, required=True)
    rs.add_argument("--manifest", type=Path, required=True)
    rs.add_argument("--capability", default="garment_on_model")
    rs.add_argument(
        "--models-dir",
        type=Path,
        default=Path(os.environ["LOCAL_MODELS_DIR"])
        if os.environ.get("LOCAL_MODELS_DIR")
        else None,
    )
    ls = sub.add_parser("label-sheet", help="P0.4: offline page for two human raters")
    ls.add_argument("--run", type=Path, required=True)
    ls.add_argument("--title", default="داوری خروجی‌های AI")
    cal = sub.add_parser("calibrate", help="P0.4: QC precision/recall against human labels")
    cal.add_argument("--run", type=Path, required=True)
    cal.add_argument("--labels", type=Path, nargs="+", required=True)
    cal.add_argument("--out", type=Path, help="default: <run>/calibration")
    sample = sub.add_parser("make-sample", help="write a synthetic manifest (no real photo)")
    sample.add_argument("--out", type=Path, required=True)
    sample.add_argument("--count", type=int, default=20)
    return parser


def _fake() -> bool:
    return os.environ.get("FAKE_PROVIDER", "1").strip().lower() not in ("0", "false", "no")


def _run(args: argparse.Namespace) -> int:
    if args.seeds < 1 or (args.limit is not None and args.limit < 1) or args.retries < 0:
        log(
            "benchmark: --seeds and --limit must be at least 1, --retries at least 0", level="ERROR"
        )
        return EXIT_CONFIG
    fake = _fake()
    try:
        cases = load_manifest(args.manifest)
        env = build_env(
            fake=fake,
            prompts_dir=args.prompt_dir,
            api_keys=dict(os.environ),
            models_dir=args.models_dir,
        )
        routes = resolve_routes(
            args.routes,
            args.capability,
            env.router.config,
            research=args.research,
            compose_refs=args.compose_refs,
        )
    except ResearchNotAllowed as err:
        log("benchmark: research route refused", level="ERROR", detail=str(err))
        return EXIT_RESEARCH
    except (ManifestError, RouteError, ConfigError) as err:
        log("benchmark: cannot start", level="ERROR", detail=str(err))
        return EXIT_CONFIG
    if args.limit:
        cases = cases[: args.limit]
    started = datetime.now(UTC).isoformat(timespec="seconds")
    args.out.mkdir(parents=True, exist_ok=True)
    rows = run_benchmark(
        cases, args.capability, routes, args.seeds, args.out, env, retries=args.retries
    )
    write_csv(rows, args.out / "results.csv")
    meta = {
        "capability": args.capability,
        "cases": len({r.case_id for r in rows}),
        "seeds": args.seeds,
        "fake": fake,
        "router_version": env.router.version,
        "qc_version": env.qc.version,
        "started": started,
    }
    write_html(rows, args.out / "report.html", meta)
    config_dir = Path(os.environ.get("AI_CONFIG_DIR") or DEFAULT_CONFIG_DIR)
    run = build_evalrun(
        rows,
        capability=args.capability,
        config_dir=config_dir,
        prompts_dir=args.prompt_dir,
        fake=fake,
    )
    code = EXIT_OK
    if args.baseline:
        result = gate(read_evalrun(args.baseline), run, load_gate_config(args.gate_config))
        run = run.model_copy(update={"passed_gate": result.passed})
        for reason in result.reasons:
            log("benchmark: gate", level="ERROR", detail=reason)
        code = EXIT_OK if result.passed else EXIT_GATE
    if args.record:
        run = record(run, args.out / "report.html")
    write_evalrun(run, args.out / "evalrun.json")
    log(
        "benchmark: done",
        rows=len(rows),
        accepted=sum(r.accepted for r in rows),
        configKey=run.config_key,
        passedGate=run.passed_gate,
    )
    return code


def _gate(args: argparse.Namespace) -> int:
    result = gate(
        read_evalrun(args.baseline),
        read_evalrun(args.candidate),
        load_gate_config(args.gate_config),
    )
    for reason in result.reasons:
        log("benchmark: gate", level="ERROR", detail=reason)
    log("benchmark: gate", passed=result.passed)
    return EXIT_OK if result.passed else EXIT_GATE


def _domestic_providers(config_dir: Path) -> set[str]:
    config = load_router_config(config_dir)
    return {name for name, p in config.providers.items() if p.domestic}


def _leading_domestic(config_dir: Path) -> list[str]:
    """Capabilities whose first route is a domestic provider (M4.1)."""
    config = load_router_config(config_dir)
    domestic = _domestic_providers(config_dir)
    return [
        cap
        for cap, routes in config.routing.capabilities.items()
        if routes and routes[0].provider in domestic
    ]


def _domestic_gate(args: argparse.Namespace) -> int:
    result = domestic_gate(read_evalrun(args.run), _domestic_providers(args.config_dir))
    for reason in result.reasons:
        log("benchmark: domestic gate", level="ERROR", detail=reason)
    log("benchmark: domestic gate", passed=result.passed)
    return EXIT_OK if result.passed else EXIT_GATE


def _check(args: argparse.Namespace) -> int:
    """CI (Q159): the committed real-provider result of this exact configuration must exist, be
    real (not Fake) and pass the gate against the baseline."""
    key = config_key(args.config_dir)
    path = args.runs_dir / f"{key}.json"
    if not path.is_file():
        log(
            "benchmark: no EvalRun for this configuration (CLAUDE.md rule 12)",
            level="ERROR",
            configKey=key,
            expected=str(path),
        )
        return EXIT_NOT_EVALUATED
    candidate = read_evalrun(path)
    if candidate.config_key != key or candidate.fake:
        log("benchmark: committed EvalRun is not a real run of this configuration", level="ERROR")
        return EXIT_NOT_EVALUATED
    leading = _leading_domestic(args.config_dir)
    if leading:
        # M4.1: a domestic route leads a route list only with >= 90 % of the best external one,
        # measured on that capability (an EvalRun covers one capability).
        measured = candidate.config_snapshot.get("capability")
        if leading != [measured]:
            log(
                "benchmark: a domestic default needs a golden run of each such capability",
                level="ERROR",
                capabilities=leading,
                measured=measured,
            )
            return EXIT_NOT_EVALUATED
        dom = domestic_gate(candidate, _domestic_providers(args.config_dir))
        for reason in dom.reasons:
            log("benchmark: domestic gate", level="ERROR", detail=reason, capabilities=leading)
        if not dom.passed:
            return EXIT_GATE
    if not args.baseline.is_file():
        log("benchmark: no baseline yet; the first real run becomes it", level="WARNING")
        return EXIT_OK
    result = gate(read_evalrun(args.baseline), candidate, load_gate_config(args.gate_config))
    for reason in result.reasons:
        log("benchmark: gate", level="ERROR", detail=reason)
    return EXIT_OK if result.passed else EXIT_GATE


def _enrich_accuracy(args: argparse.Namespace) -> int:
    fake = _fake()
    try:
        cases = load_cases(args.manifest)
        categories = load_categories(args.categories)
        env = build_env(fake=fake, api_keys=dict(os.environ))
    except (AccuracyError, ConfigError, ValueError) as err:
        log("benchmark: cannot start", level="ERROR", detail=str(err))
        return EXIT_CONFIG
    if args.limit:
        cases = cases[: args.limit]
    results = run_accuracy(
        cases, categories, args.manifest.parent, env.router, env.prompts, env.qc.config.input
    )
    scores = score(cases, results)
    routes = [r.key for r in env.router.config.routing.capabilities.get("attribute_extraction", [])]
    meta = {
        "cases": len(cases),
        "fake": fake,
        "routerConfigVersion": env.router.version,
        "routes": routes,
        "started": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    write_report(args.out, scores, results, meta, args.target)
    cat = scores["category"]
    log(
        "benchmark: enrich accuracy",
        category=round(cat.accuracy, 4),
        fit=round(scores["fit"].accuracy, 4),
        lengthClass=round(scores["length_class"].accuracy, 4),
        failed=sum(1 for r in results if r.error),
    )
    return EXIT_OK if cat.total > 0 and cat.accuracy >= args.target else EXIT_GATE


def _rescore(args: argparse.Namespace) -> int:
    try:
        cases = load_manifest(args.manifest)
        env = build_env(fake=True, models_dir=args.models_dir)
        rows = rescore(cases, args.capability, args.run, env)
    except (OSError, ManifestError, ConfigError) as err:
        log("benchmark: cannot rescore", level="ERROR", detail=str(err))
        return EXIT_CONFIG
    with (args.run / "results.csv").open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(rows[0]) if rows else [])
        writer.writeheader()
        writer.writerows(rows)
    log(
        "benchmark: rescored",
        rows=len(rows),
        accepted=sum(r["accepted"] == "true" for r in rows),
        qcVersion=env.qc.version,
    )
    return EXIT_OK


def _label_sheet(args: argparse.Namespace) -> int:
    try:
        page = write_label_sheet(args.run, args.title)
    except LabelError as err:
        log("benchmark: cannot write the label sheet", level="ERROR", detail=str(err))
        return EXIT_CONFIG
    log("benchmark: label sheet written", page=str(page))
    return EXIT_OK


def _calibrate(args: argparse.Namespace) -> int:
    try:
        keys = json.loads((args.run / "label" / "items.json").read_text(encoding="utf-8"))
        raters = [read_labels(path, keys) for path in args.labels]
        sheets = {r.sheet for r in raters}
        if len(sheets) != 1:
            raise CalibrationError(f"label files come from different sheets: {sorted(sheets)}")
        items = load_items(args.run, raters)
    except (OSError, ValueError, LabelError, CalibrationError) as err:
        log("benchmark: cannot calibrate", level="ERROR", detail=str(err))
        return EXIT_CONFIG
    result = calibrate(items)
    meta = {
        "run": args.run.name,
        "raters": [r.rater for r in raters],
        "outputs": len(keys),
        "agreement": agreement(raters),
        "created": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    write_calibration(args.out or args.run / "calibration", result, meta)
    log("benchmark: calibration written", items=len(items), raters=len(raters))
    return EXIT_OK


def main(argv: list[str]) -> int:
    args = _parser().parse_args(argv)
    if args.command == "rescore":
        return _rescore(args)
    if args.command == "label-sheet":
        return _label_sheet(args)
    if args.command == "calibrate":
        return _calibrate(args)
    if args.command == "enrich-accuracy":
        return _enrich_accuracy(args)
    if args.command == "make-sample":
        manifest = make_sample(args.out, args.count)
        log("benchmark: sample written", cases=args.count, manifest=manifest.name)
        return EXIT_OK
    if args.command == "gate":
        return _gate(args)
    if args.command == "check":
        return _check(args)
    if args.command == "domestic-gate":
        return _domestic_gate(args)
    return _run(args)


def entry() -> None:
    sys.exit(main(sys.argv[1:]))


if __name__ == "__main__":
    entry()
