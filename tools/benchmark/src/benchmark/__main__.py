"""`uv run benchmark` (docs/05 §4, phase 0 P0.1).

    benchmark run --manifest golden/manifest.jsonl --capability garment_on_model \\
        --routes all --seeds 3 --out runs/<name> [--prompt-dir DIR] [--research] [--limit N]
    benchmark make-sample --out samples/synthetic [--count 20]

FAKE_PROVIDER=1 (the default, as in the worker) makes no provider call. With FAKE_PROVIDER=0 the
real adapters run with the API keys from the environment.

Exit codes: 0 the run finished (provider errors and QC rejections are results, not failures);
1 manifest, route or configuration error; 2 a research route without --research."""

import argparse
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

from ai_worker.log import log
from ai_worker.router import ConfigError

from benchmark.manifest import ManifestError, load_manifest
from benchmark.report import write_csv, write_html
from benchmark.routes import ResearchNotAllowed, RouteError, resolve_routes
from benchmark.runner import build_env, run_benchmark
from benchmark.sample import make_sample

EXIT_OK = 0
EXIT_CONFIG = 1
EXIT_RESEARCH = 2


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
    run.add_argument("--limit", type=int, help="only the first N cases")
    sample = sub.add_parser("make-sample", help="write a synthetic manifest (no real photo)")
    sample.add_argument("--out", type=Path, required=True)
    sample.add_argument("--count", type=int, default=20)
    return parser


def _fake() -> bool:
    return os.environ.get("FAKE_PROVIDER", "1").strip().lower() not in ("0", "false", "no")


def _run(args: argparse.Namespace) -> int:
    if args.seeds < 1 or (args.limit is not None and args.limit < 1):
        log("benchmark: --seeds and --limit must be at least 1", level="ERROR")
        return EXIT_CONFIG
    fake = _fake()
    try:
        cases = load_manifest(args.manifest)
        env = build_env(fake=fake, prompts_dir=args.prompt_dir, api_keys=dict(os.environ))
        routes = resolve_routes(
            args.routes, args.capability, env.router.config, research=args.research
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
    rows = run_benchmark(cases, args.capability, routes, args.seeds, args.out, env)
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
    log("benchmark: done", rows=len(rows), accepted=sum(r.accepted for r in rows))
    return EXIT_OK


def main(argv: list[str]) -> int:
    args = _parser().parse_args(argv)
    if args.command == "make-sample":
        manifest = make_sample(args.out, args.count)
        log("benchmark: sample written", cases=args.count, manifest=manifest.name)
        return EXIT_OK
    return _run(args)


def entry() -> None:
    sys.exit(main(sys.argv[1:]))


if __name__ == "__main__":
    entry()
