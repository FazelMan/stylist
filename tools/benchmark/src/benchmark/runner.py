"""Runs every case x route x seed through the ai-worker code (docs/05 §4, ADR 0014): the same
preprocessing, request builder, Router (`run_route`, no fallback), adapters and QC as a job.
A provider error, a refusal or a low-quality input is a result row; the run goes on."""

import csv
import hashlib
import re
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path
from typing import Any

import httpx
from ai_worker.ai import request as worker_request
from ai_worker.log import log
from ai_worker.output import normalise
from ai_worker.preprocess import InputQualityLow
from ai_worker.prompts import Prompts
from ai_worker.qc import Evaluation, QualityControl, load_qc_config
from ai_worker.qc.backends import load_qc_backends
from ai_worker.qc.checks import CHECK_CLASSES
from ai_worker.router import (
    DEFAULT_CONFIG_DIR,
    AdapterError,
    Attempt,
    ErrorKind,
    FakeAdapter,
    GenerationRequest,
    Route,
    Router,
    build_router,
    job_key_hash,
    load_router_config,
)

from benchmark.manifest import Case
from benchmark.research import research_adapter
from benchmark.routes import RESEARCH

CHECK_NAMES: tuple[str, ...] = tuple(cls.name for cls in CHECK_CLASSES)
# Personal-image capability of the worker (Decision Q94); golden-set PERSON photos count too.
PERSONAL_CAPABILITIES = frozenset({"consumer_tryon"})
_BLOCKED = "PERSONAL_IMAGES_BLOCKED"
_NO_ADAPTER = "MODEL_NOT_LICENSED"
# Transient provider errors worth another call of the same route (--retries); a refusal, a
# malformed output or a QC verdict is a result, never retried.
RETRYABLE = frozenset({ErrorKind.TIMEOUT, ErrorKind.PROVIDER_5XX, ErrorKind.RATE_LIMITED})


@dataclass
class BenchmarkEnv:
    router: Router
    qc: QualityControl
    prompts: Prompts
    fake: bool
    client: httpx.Client | None = None


def build_env(
    *,
    fake: bool,
    config_dir: Path = DEFAULT_CONFIG_DIR,
    prompts_dir: Path | None = None,
    api_keys: Mapping[str, str] | None = None,
    fake_adapter: FakeAdapter | None = None,
    client: httpx.Client | None = None,
    providers_override: dict[str, Any] | None = None,
    models_dir: Path | None = None,
) -> BenchmarkEnv:
    """`models_dir` holds the licensed local QC models (ADR 0043); without it the checks that
    need a model are SKIPPED, as in a worker without the files."""
    config = load_router_config(config_dir, providers_override=providers_override)
    router = build_router(
        config, fake=fake, api_keys=api_keys, fake_adapter=fake_adapter, client=client
    )
    return BenchmarkEnv(
        router=router,
        qc=QualityControl(
            load_qc_config(config_dir), load_qc_backends(models_dir) if models_dir else None
        ),
        prompts=Prompts(config_dir, prompts_dir),
        fake=fake,
        client=client,
    )


@dataclass
class ResultRow:
    case_id: str
    tags: list[str]
    has_person: bool
    capability: str
    route: Route
    adapter: str
    research: bool
    seed: int
    status: str
    router_config_version: str
    qc_config_version: str
    prompt_version: str | None = None
    error_detail: str = ""
    run_ms: int = 0
    provider_ms: int | None = None
    cost: Decimal | None = None
    cost_unit: str | None = None
    provider_model: str | None = None
    qc_verdict: str | None = None
    checks: dict[str, tuple[str, float | None]] = field(default_factory=dict)
    output: str = ""
    attempts: int = 1
    inputs: list[str] = field(default_factory=list)
    input_hashes: list[str] = field(default_factory=list)

    @property
    def accepted(self) -> bool:
        """QC PASS only (Decision Q108); BORDERLINE goes to review, the gate is human (P0.4)."""
        return self.status == "OK" and self.qc_verdict == "PASS"

    @property
    def route_label(self) -> str:
        return f"{self.route.provider}:{self.route.protocol or '-'}:{self.route.model}"


def _slug(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", text).strip("_")


def _adapter_name(route: Route, fake: bool) -> str:
    if route.provider == RESEARCH:
        return f"research/{route.model}"
    name = f"{route.provider}/{route.protocol or 'local'}"
    return f"fake:{name}" if fake else name


def _research_attempt(
    route: Route,
    env: BenchmarkEnv,
    build: Callable[[Route], GenerationRequest],
    evaluate: Any,
) -> Attempt:
    """Same steps as Router._attempt, for an adapter that is not (and may not be) in the Router."""
    adapter = research_adapter(route.model, env.client)
    attempt = Attempt(1, route, adapter.name)
    started = time.monotonic()
    try:
        attempt.result = adapter.run(build(route), route)
        attempt.evaluation = evaluate(attempt.result, route)
        if attempt.evaluation.hard_fail:
            attempt.error = ErrorKind.QC_HARD_FAIL
    except AdapterError as err:
        attempt.error, attempt.error_detail, attempt.result = err.kind, err.detail, None
    attempt.run_ms = round((time.monotonic() - started) * 1000)
    return attempt


def _status(attempt: Attempt) -> str:
    if attempt.ok or (attempt.error is ErrorKind.QC_HARD_FAIL and attempt.result is not None):
        return "OK"  # the call worked; the QC verdict says the rest
    if attempt.error_detail == _BLOCKED:
        return _BLOCKED
    if attempt.error_detail == _NO_ADAPTER:
        return "NO_ADAPTER"  # no API key, or no adapter for the protocol
    return attempt.error.value if attempt.error else "PROVIDER_ERROR"


def run_benchmark(
    cases: Sequence[Case],
    capability: str,
    routes: Sequence[Route],
    seeds: int,
    out_dir: Path,
    env: BenchmarkEnv,
    retries: int = 0,
) -> list[ResultRow]:
    images_dir = out_dir / "images"
    images_dir.mkdir(parents=True, exist_ok=True)
    mode: worker_request.Mode = "tryon" if capability in PERSONAL_CAPABILITIES else "studio"
    rows: list[ResultRow] = []
    for case in cases:
        if case.capability not in (None, capability):
            log("benchmark: case skipped", case=case.id, capability=case.capability)
            continue
        base = {
            "case_id": case.id,
            "tags": case.tags,
            "has_person": case.has_person,
            "capability": capability,
            "router_config_version": env.router.version,
            "qc_config_version": env.qc.version,
        }
        raws = [(r.role, r.path.read_bytes()) for r in case.refs]
        hashes = [hashlib.sha256(raw).hexdigest() for _, raw in raws]
        try:
            prepared = worker_request.prepare_refs(raws, env.qc.config.input)
        except InputQualityLow as low:
            for route in routes:
                for seed in range(1, seeds + 1):
                    rows.append(
                        ResultRow(
                            **base,
                            route=route,
                            adapter=_adapter_name(route, env.fake),
                            research=route.provider == RESEARCH,
                            seed=seed,
                            status=low.code,
                            error_detail=low.reason,
                            input_hashes=hashes,
                        )
                    )
            log("benchmark: input quality low", case=case.id, reason=low.reason)
            continue

        case_dir = images_dir / _slug(case.id)
        case_dir.mkdir(exist_ok=True)
        inputs = []
        for i, ref in enumerate(prepared):
            path = case_dir / f"input-{i}-{ref.role.lower()}.png"
            path.write_bytes(ref.prepared.data)  # re-encoded without EXIF
            inputs.append(path.relative_to(out_dir).as_posix())

        spec = case.job_input()
        # The capability decides whether the face is checked (FACE_CAPABILITIES), as in a job.
        qc_in = worker_request.qc_input(prepared, spec.structured, mode, capability)
        personal = capability in PERSONAL_CAPABILITIES or case.has_person

        def evaluate(result: Any, _route: Route, qc_in: Any = qc_in) -> Evaluation:
            return env.qc.evaluate(qc_in, result.images)

        for route in routes:
            for seed in range(1, seeds + 1):
                versions: dict[str, str] = {}
                build = worker_request.build_request_for(
                    capability,
                    env.prompts,
                    prepared,
                    spec,
                    user_ref=job_key_hash(f"benchmark:{case.id}"),
                    versions=versions,
                    seed=seed,
                    find_face=env.qc.find_face,
                )
                calls = 0
                while True:
                    calls += 1
                    if route.provider == RESEARCH:
                        attempt = _research_attempt(route, env, build, evaluate)
                    else:
                        attempt = env.router.run_route(
                            route, build, evaluate, personal_images=personal
                        )
                    if attempt.error not in RETRYABLE or calls > retries:
                        break
                    log("benchmark: retry", case=case.id, route=route.key, error=attempt.error)
                row = ResultRow(
                    **base,
                    route=route,
                    adapter=_adapter_name(route, env.fake),
                    research=route.provider == RESEARCH,
                    seed=seed,
                    status=_status(attempt),
                    prompt_version=versions.get(route.key),
                    error_detail=attempt.error_detail,
                    run_ms=attempt.run_ms,
                    attempts=calls,
                    inputs=inputs,
                    input_hashes=[r.sha256 for r in prepared],
                )
                result = attempt.result
                if result is not None:
                    row.provider_ms = result.provider_ms
                    row.cost, row.cost_unit = result.cost, result.cost_unit
                    row.provider_model = result.provider_model
                ev = attempt.evaluation
                if isinstance(ev, Evaluation):
                    row.qc_verdict = ev.decision.verdict
                    row.checks = {r.check: (r.verdict, r.score) for r in ev.results}
                if row.status == "OK" and result is not None and result.images:
                    chosen = ev.chosen if isinstance(ev, Evaluation) and ev.chosen else 0
                    stored = normalise(result.images[chosen])
                    route_dir = case_dir / _slug(f"{route.provider}_{route.model}")
                    route_dir.mkdir(exist_ok=True)
                    path = route_dir / f"s{seed}.{stored.extension}"
                    path.write_bytes(stored.data)  # provenance metadata kept (rule 8)
                    row.output = path.relative_to(out_dir).as_posix()
                rows.append(row)
                log(
                    "benchmark: result",
                    case=case.id,
                    route=route.key,
                    seed=seed,
                    status=row.status,
                    verdict=row.qc_verdict,
                )
    return rows


def rescore(
    cases: Sequence[Case], capability: str, out_dir: Path, env: BenchmarkEnv
) -> list[dict[str, str]]:
    """QC again on the outputs a run stored, without any provider call: after a QC fix, a new
    local model or new thresholds. Returns the results.csv rows with the QC columns replaced."""
    with (out_dir / "results.csv").open(encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    by_id = {c.id: c for c in cases}
    mode: worker_request.Mode = "tryon" if capability in PERSONAL_CAPABILITIES else "studio"
    prepared_cache: dict[str, Any] = {}
    for row in rows:
        case = by_id.get(row["case_id"])
        if row["status"] != "OK" or not row["output"] or case is None:
            continue
        if case.id not in prepared_cache:
            raws = [(r.role, r.path.read_bytes()) for r in case.refs]
            prepared = worker_request.prepare_refs(raws, env.qc.config.input)
            spec = case.job_input()
            prepared_cache[case.id] = worker_request.qc_input(
                prepared, spec.structured, mode, capability
            )
        ev = env.qc.evaluate(prepared_cache[case.id], ((out_dir / row["output"]).read_bytes(),))
        row["qc_verdict"] = ev.decision.verdict
        row["qc_config_version"] = env.qc.version
        row["accepted"] = "true" if ev.decision.verdict == "PASS" else "false"
        checks = {r.check: (r.verdict, r.score) for r in ev.results}
        for name in CHECK_NAMES:
            verdict, score = checks.get(name, (None, None))
            row[f"qc_{name}_verdict"] = verdict or ""
            row[f"qc_{name}_score"] = "" if score is None else str(score)
    return rows
