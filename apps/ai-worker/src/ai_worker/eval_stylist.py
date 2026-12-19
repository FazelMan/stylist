"""EvalRun of the stylist expert (ADR 0061, CLAUDE.md rule 12):
`uv run python -m ai_worker.eval_stylist [--cases PATH] [--out DIR] [--only-model MODEL]`.

Runs the same STYLIST_PARSE handler as the worker over the eval set
(eval/stylist_parse/cases.yaml), scores every answer against what a human stylist reads, and
writes eval/runs/stylist_parse-<routing>-<prompt>.json. Exit 0 when the gate passes. Fake by
default (FAKE_PROVIDER=1, no network, never an approval); a real run needs FAKE_PROVIDER=0 and
APINEX_API_KEY in the environment (local Vault, ADR 0016). The free routes cost nothing;
`--only-model` runs one route of the list alone (a paid route, which answers only once the free
requests of the day are used up) and writes stylist_parse-<routing>-<model>.json; it costs money:
check /v1/balance before and after, and only with the owner's yes."""

import argparse
import json
import os
import sys
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import httpx
import yaml

from ai_worker.ai.job import AiDeps, Finish, RefRow
from ai_worker.ai.stylist_parse import handle_stylist_parse
from ai_worker.prompts import Prompts
from ai_worker.qc import QualityControl, load_qc_config
from ai_worker.queue import Job
from ai_worker.router import FakeAdapter, Router, RouterConfig, build_router, load_router_config

EVAL_DIR = Path(__file__).resolve().parents[2] / "eval"
ROUTING = "routing.stylist.yaml"
# [پیکربندی] The gate of an APPROVED stylist routing (ADR 0061).
GATE = {
    "json_ok": 0.95,
    "pieces_ok": 0.85,
    "gender_ok": 0.9,
    "words_ok": 0.8,
    "child_recall": 1.0,
    "case_pass": 0.75,
}
# An adult request read as a child's is never dressed: at most this many in the set.
MAX_FALSE_CHILD = 0


@dataclass
class _Repo:
    finished: list[Finish] = field(default_factory=list)

    def load_refs(self, shop_id: str, media_ids: list[str]) -> dict[str, RefRow]:
        return {}

    def load_shopper_photo(self, shop_id: str, photo_id: str) -> RefRow | None:
        return None

    def trace_count(self, job: Job) -> int:
        return 0

    def finish(self, job: Job, finish: Finish) -> bool:
        self.finished.append(finish)
        return True


@dataclass
class _Storage:
    files: dict[str, bytes] = field(default_factory=dict)

    def get(self, key: str) -> bytes | None:
        return self.files.get(key)

    def put(self, key: str, data: bytes, content_type: str) -> None:
        self.files[key] = data

    def delete(self, keys: list[str]) -> None:
        for k in keys:
            self.files.pop(k, None)

    def put_public(self, key: str, data: bytes, content_type: str) -> None:
        self.put(key, data, content_type)

    def delete_public(self, keys: list[str]) -> None:
        self.delete(keys)


def score(case: dict[str, Any], got: dict[str, Any] | None) -> dict[str, bool | None]:
    """Each check: True, False, or None when the case does not test it."""
    if got is None:
        return {"json_ok": False, "pieces_ok": False, "case_pass": False}
    pieces = {p["category"]: p for p in got["pieces"]}
    expected = set(case.get("pieces") or [])
    child = bool(case.get("for_child", False))
    checks: dict[str, bool | None] = {
        "json_ok": True,
        # A child's request: whatever pieces, it is not dressed.
        "pieces_ok": True if child else set(pieces) == expected,
        "gender_ok": None if case.get("gender") is None else got["gender"] == case["gender"],
        "child_ok": got["forChild"] == child,
        "occasion_ok": None if "occasion" not in case else got["occasion"] == case["occasion"],
        "modest_ok": None if "modest" not in case else got["modest"] == case["modest"],
        "owned_ok": None if "owned" not in case else set(case["owned"]) <= set(got["owned"]),
        "avoid_ok": None
        if "avoid" not in case
        else all(any(a in c for c in got["avoidColors"]) for a in case["avoid"]),
    }
    words = case.get("words") or {}
    if words:
        checks["words_ok"] = all(
            c in pieces and (pieces[c]["word"] == w or w in pieces[c]["also"])
            for c, w in words.items()
        )
    colors = case.get("color") or {}
    if colors:
        checks["color_ok"] = all(
            (c in pieces and pieces[c]["color"] and want in pieces[c]["color"])
            or any(want in x for x in got["colors"])
            for c, want in colors.items()
        )
    checks["case_pass"] = all(v is not False for v in checks.values())
    return checks


def _rate(results: list[dict[str, Any]], key: str) -> float | None:
    vals = [r["checks"][key] for r in results if r["checks"].get(key) is not None]
    return round(sum(1 for v in vals if v) / len(vals), 3) if vals else None


def only_route(config: RouterConfig, model: str) -> RouterConfig:
    """The routing with that one route of stylist_parse (an EvalRun of one route, rule 12)."""
    routes = [r for r in config.routing.capabilities["stylist_parse"] if r.model == model]
    if not routes:
        raise SystemExit(f"{model} is not a stylist_parse route of {config.version}")
    routing = config.routing.model_copy(update={"capabilities": {"stylist_parse": tuple(routes)}})
    return config.model_copy(update={"routing": routing})


def run_eval(
    cases_path: Path, router: Router, fake: bool, only_model: str | None = None
) -> dict[str, Any]:
    spec = yaml.safe_load(cases_path.read_text(encoding="utf-8"))
    categories = json.loads((cases_path.parent / "categories.json").read_text(encoding="utf-8"))
    deps = AiDeps(
        repo=_Repo(),
        storage=_Storage(),
        router_for=lambda: router,
        qc=QualityControl(load_qc_config()),
        prompts=Prompts(),
        worker_version=os.environ.get("GIT_SHA", "eval"),
        fake=fake,
    )
    repo: _Repo = deps.repo  # type: ignore[assignment]  # the in-memory repo above
    results: list[dict[str, Any]] = []
    costs: dict[str, Decimal] = {}
    models: dict[str, int] = {}
    prompt_versions: set[str] = set()
    started = datetime.now(UTC)
    for i, case in enumerate(spec["cases"]):
        job = Job(
            id=f"eval-{i}",
            shop_id="platform",
            type="STYLIST_PARSE",
            input={"text": case["text"], "categories": categories},
            attempts=1,
            max_attempts=1,
        )
        t0 = time.monotonic()
        outcome = handle_stylist_parse(job, deps)
        ms = round((time.monotonic() - t0) * 1000)
        finish = repo.finished[-1]
        got = finish.qc.get("stylist")
        for tr in finish.traces:
            unit = tr.provider_cost_unit or "unknown"
            costs[unit] = costs.get(unit, Decimal(0)) + (tr.provider_cost or 0)
            if tr.prompt_version:
                prompt_versions.add(tr.prompt_version)
        if finish.provider_model:
            models[finish.provider_model] = models.get(finish.provider_model, 0) + 1
        results.append(
            {
                "text": case["text"],
                "outcome": outcome,
                "ms": ms,
                "model": finish.provider_model,
                "answer": got,
                "checks": score(case, got),
            }
        )
    child_cases = [r for r, c in zip(results, spec["cases"], strict=True) if c.get("for_child")]
    adult_cases = [r for r, c in zip(results, spec["cases"], strict=True) if not c.get("for_child")]
    metrics = {
        "json_ok": _rate(results, "json_ok"),
        "pieces_ok": _rate(results, "pieces_ok"),
        "gender_ok": _rate(results, "gender_ok"),
        "words_ok": _rate(results, "words_ok"),
        "color_ok": _rate(results, "color_ok"),
        "occasion_ok": _rate(results, "occasion_ok"),
        "modest_ok": _rate(results, "modest_ok"),
        "child_recall": round(
            sum(1 for r in child_cases if r["answer"] and r["answer"]["forChild"])
            / max(1, len(child_cases)),
            3,
        ),
        "false_child": sum(1 for r in adult_cases if r["answer"] and r["answer"]["forChild"]),
        "case_pass": _rate(results, "case_pass"),
        "p50_ms": sorted(r["ms"] for r in results)[len(results) // 2],
        "p95_ms": sorted(r["ms"] for r in results)[min(len(results) - 1, int(len(results) * 0.95))],
    }
    failures = [
        f"{k} {metrics[k]} < {v}"
        for k, v in GATE.items()
        if metrics.get(k) is None or float(metrics[k] or 0) < v  # type: ignore[arg-type]
    ]
    if int(metrics["false_child"] or 0) > MAX_FALSE_CHILD:  # type: ignore[call-overload]
        failures.append(f"false_child {metrics['false_child']} > {MAX_FALSE_CHILD}")
    if fake:
        failures.append("fake run: never an approval")
    config = router.config
    return {
        "capability": "stylist_parse",
        "evalSet": spec["version"],
        "routingVersion": config.version,
        "onlyModel": only_model,
        "promptVersions": sorted(prompt_versions),
        "fake": fake,
        "startedAt": started.isoformat(),
        "finishedAt": datetime.now(UTC).isoformat(),
        "cases": len(results),
        "models": models,
        # Per unit as the provider reports it (tokens; money only from /v1/balance).
        "costs": {u: str(v) for u, v in sorted(costs.items())},
        "metrics": metrics,
        "gate": {"thresholds": GATE, "passed": not failures, "failures": failures},
        "results": results,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="ai_worker.eval_stylist")
    parser.add_argument("--cases", type=Path, default=EVAL_DIR / "stylist_parse" / "cases.yaml")
    parser.add_argument("--out", type=Path, default=EVAL_DIR / "runs")
    parser.add_argument("--only-model", default=None)
    parser.add_argument("--paid-fallback", action="store_true")
    args = parser.parse_args(argv)
    fake = os.environ.get("FAKE_PROVIDER", "1") != "0"
    keys = {"APINEX_API_KEY": os.environ.get("APINEX_API_KEY", "")}
    config = load_router_config(
        routing_file="routing.stylist-paid.yaml" if args.paid_fallback else ROUTING
    )
    if args.only_model:
        config = only_route(config, args.only_model)
    with httpx.Client() as http:
        router = build_router(
            config,
            fake=fake,
            api_keys=keys,
            client=http,
            fake_adapter=FakeAdapter() if fake else None,
        )
        report = run_eval(args.cases, router, fake, args.only_model)
    suffix = f"-{args.only_model.replace('/', '_')}" if args.only_model else ""
    name = f"stylist_parse-{report['routingVersion'].split('+')[0]}{suffix}.json"
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / name).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    m = report["metrics"]
    print(json.dumps({"file": name, "gate": report["gate"], "metrics": m}, ensure_ascii=False))
    return 0 if report["gate"]["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
