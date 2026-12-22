"""One AI job: preprocessing → Model Router (with QC per attempt) → output in shop-private →
GenerationTrace per attempt + final status, in one fenced transaction (docs/01 §4, docs/06 §2).

The worker writes only `jobs` and `generation_traces` (Decision Q20). The API listener of
`jobs_done` creates the Media rows from `job.qc.outputs`."""

from collections.abc import Callable
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any, Literal, Protocol

from pydantic import ValidationError

from ai_worker import metrics
from ai_worker.ai.request import (
    CELEBRITY_DETAILS,
    AiJobInput,
    build_request_for,
    prepare_refs,
    qc_input,
)
from ai_worker.ai.tryon_retry import TryonRetry
from ai_worker.log import log
from ai_worker.output import normalise
from ai_worker.preprocess import InputQualityLow
from ai_worker.prompts import Prompts
from ai_worker.qc import Evaluation, QualityControl
from ai_worker.queue import Job
from ai_worker.router import (
    Attempt,
    ErrorKind,
    Router,
    RouterOutcome,
    job_key_hash,
)
from ai_worker.router.types import RefRole
from ai_worker.storage import Storage

# docs/02 JobType → docs/03 capability.
CAPABILITIES = {
    "STUDIO_DRESS": "garment_on_model",
    "CONSUMER_TRYON": "consumer_tryon",
    "STUDIO_MODEL_CREATE": "model_create",
    "STUDIO_PRODUCT_SHOT": "product_shot",
    "PHOTOSHOOT_SHOT": "photoshoot_shot",
    "IDENTITY_PACK_CREATE": "identity_pack_create",
    # M2.5 (ADR 0024)
    "STUDIO_GARMENT_EXTRACT": "garment_extract",
    "STUDIO_RESTYLE": "restyle",
    "STUDIO_RACK": "rack_layout",
}
# The shopper's own photo goes out only with this type (Decision Q94).
PERSONAL_IMAGE_TYPES = frozenset({"CONSUMER_TRYON"})


@dataclass(frozen=True)
class RefRow:
    media_id: str
    storage_key: str


@dataclass
class TraceRow:
    attempt: int
    adapter: str
    provider_model: str
    prompt_version: str | None
    qc_results: list[dict[str, Any]]
    final_verdict: str
    fallback_reason: str | None
    run_ms: int
    provider_ms: int | None
    provider_cost: Decimal | None
    provider_cost_unit: str | None
    output_key: str | None
    # ADR 0075: the console account the call used (None: env key, fake or no call).
    account_id: str | None = None


@dataclass
class Finish:
    status: Literal["SUCCEEDED", "NEEDS_REVIEW", "FAILED"]
    error_code: str | None
    qc: dict[str, Any]
    output_keys: list[str]
    provider: str | None = None
    provider_model: str | None = None
    traces: list[TraceRow] = field(default_factory=list)
    trace_common: dict[str, Any] = field(default_factory=dict)


class AiJobRepo(Protocol):
    def load_refs(self, shop_id: str, media_ids: list[str]) -> dict[str, RefRow]: ...
    def load_shopper_photo(self, shop_id: str, photo_id: str) -> RefRow | None:
        """An APPROVED, not deleted, not expired shopper photo (M1.9); None otherwise."""
        ...

    def trace_count(self, job: Job) -> int: ...
    def finish(self, job: Job, finish: Finish) -> bool:
        """Writes traces and the final status in one transaction, fenced on (id, attempts,
        RUNNING). False when this worker no longer owns the job: nothing is written."""
        ...


@dataclass
class AiDeps:
    repo: AiJobRepo
    storage: Storage
    router_for: Callable[[], Router]
    qc: QualityControl
    prompts: Prompts
    worker_version: str
    fake: bool
    # shopper-private: the shopper's photo and the try-on result (CLAUDE.md rule 7, M1.9).
    shopper_storage: Storage | None = None


def _error_code(outcome: RouterOutcome) -> str:
    kind = outcome.error
    if kind is ErrorKind.QC_HARD_FAIL:
        last = outcome.final
        ev = last.evaluation if last else None
        return (
            "CONTENT_BLOCKED" if isinstance(ev, Evaluation) and ev.decision.blocked else "QC_FAILED"
        )
    return {
        ErrorKind.TIMEOUT: "PROVIDER_TIMEOUT",
        ErrorKind.CONTENT_REFUSED: "CONTENT_REFUSED",
        # The provider answered, but with another model's picture: it is not down.
        ErrorKind.MODEL_SUBSTITUTED: "MODEL_SUBSTITUTED",
    }.get(kind, "PROVIDER_ERROR")


def _adapter_name(attempt: Attempt, fake: bool) -> str:
    name = f"{attempt.route.provider}/{attempt.route.protocol or 'local'}"
    return f"fake:{name}" if fake else name


def _fail(job: Job, deps: AiDeps, code: str, qc: dict[str, Any]) -> str:
    deps.repo.finish(job, Finish("FAILED", code, qc, []))
    return code


def handle_ai_job(job: Job, deps: AiDeps) -> str:
    """Runs one claimed AI job; returns the outcome (logs, tests)."""
    capability = CAPABILITIES[job.type]
    try:
        spec = AiJobInput.model_validate(job.input)
    except ValidationError:
        return _fail(job, deps, "JOB_INPUT_INVALID", {})
    if spec.studio is not None and spec.details and CELEBRITY_DETAILS.search(spec.details):
        # No provider call, no credit: a famous person's likeness is never made.
        return _fail(job, deps, "CONTENT_REFUSED", {"input": {"reason": "LIKENESS_REQUEST"}})

    personal = job.type in PERSONAL_IMAGE_TYPES
    if spec.layers is not None or spec.start_from is not None:
        if job.type != "CONSUMER_TRYON":
            return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"reason": "NOT_LAYERED"}})
        from ai_worker.ai.layered import handle_layered

        return handle_layered(job, deps, spec, capability)
    if personal and deps.shopper_storage is None:
        return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"reason": "NO_SHOPPER_STORAGE"}})
    rows = deps.repo.load_refs(
        job.shop_id, [r.media_id for r in spec.refs if not (personal and r.role == "PERSON")]
    )
    raws: list[tuple[RefRole, bytes]] = []
    for ref in spec.refs:
        if personal and ref.role == "PERSON" and deps.shopper_storage is not None:
            # The shopper's own photo: its own table and bucket, never shop media (rule 7).
            photo = deps.repo.load_shopper_photo(job.shop_id, ref.media_id)
            raw = deps.shopper_storage.get(photo.storage_key) if photo else None
            if raw is None:
                return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"missing": "PERSON"}})
            raws.append((ref.role, raw))
            continue
        row = rows.get(ref.media_id)
        raw = deps.storage.get(row.storage_key) if row else None
        if raw is None:
            return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"missing": ref.media_id}})
        raws.append((ref.role, raw))
    try:
        prepared = prepare_refs(
            raws, deps.qc.config.input, any_photo=job.type not in PERSONAL_IMAGE_TYPES
        )
    except InputQualityLow as low:
        # No provider call, no credit (docs/03 §2).
        return _fail(job, deps, low.code, {"input": {"reason": low.reason}})

    router = deps.router_for()
    mode: Literal["studio", "tryon"] = "tryon" if job.type in PERSONAL_IMAGE_TYPES else "studio"
    structured = spec.structured.model_dump(by_alias=True)
    qc_in = qc_input(prepared, spec.structured, mode, capability)
    if personal and not deps.fake:
        problem = deps.qc.tryon_problem(qc_in.person)
        if problem:
            return _fail(
                job,
                deps,
                {"QC_UNAVAILABLE": "QC_FAILED", "CONTENT_BLOCKED": "CONTENT_BLOCKED"}.get(
                    problem, "INPUT_QUALITY_LOW"
                ),
                {"input": {"reason": problem}},
            )
    prompt_versions: dict[str, str] = {}
    request_for = build_request_for(
        capability,
        deps.prompts,
        prepared,
        spec,
        user_ref=job_key_hash(job.id),
        versions=prompt_versions,
        find_face=deps.qc.find_face,
    )

    retry = (
        TryonRetry(
            request_for,
            lambda result, route: deps.qc.evaluate(qc_in, result.images),
            prompt_versions,
        )
        if capability == "consumer_tryon"
        else None
    )
    outcome = router.run(
        capability,
        retry.request if retry else request_for,
        personal_images=job.type in PERSONAL_IMAGE_TYPES,
        job_key=job.id,
        evaluate=retry.evaluate
        if retry
        else lambda result, route: deps.qc.evaluate(qc_in, result.images),
    )
    for attempt in outcome.attempts:
        metrics.adapter_call(attempt, deps.fake)

    final = outcome.final
    out_store = deps.shopper_storage if personal and deps.shopper_storage else deps.storage
    written: list[str] = []
    outputs: list[dict[str, Any]] = []
    output_key: str | None = None
    if outcome.succeeded and final and final.result and isinstance(final.evaluation, Evaluation):
        chosen = final.evaluation.chosen or 0
        stored = normalise(final.result.images[chosen])
        if personal and deps.shopper_storage is not None:
            # Try-on result: shopper bucket, no shop or person data in the key (docs/04 §3).
            output_key = f"tryon/{job.id}/a{job.attempts}-0.{stored.extension}"
        else:
            output_key = f"shops/{job.shop_id}/jobs/{job.id}/a{job.attempts}-0.{stored.extension}"
        out_store.put(output_key, stored.data, stored.content_type)
        written.append(output_key)
        outputs.append(
            {
                "key": output_key,
                "width": stored.width,
                "height": stored.height,
                "bytes": len(stored.data),
                "sha256": stored.sha256,
                "contentType": stored.content_type,
                "provenanceKept": stored.provenance_kept,
            }
        )

    base = deps.repo.trace_count(job)
    traces = []
    for attempt in outcome.attempts:
        ev = attempt.evaluation if isinstance(attempt.evaluation, Evaluation) else None
        result = attempt.result
        traces.append(
            TraceRow(
                attempt=base + attempt.index,
                adapter=_adapter_name(attempt, deps.fake),
                provider_model=(
                    result.provider_model
                    if result and result.provider_model
                    else attempt.route.model
                ),
                prompt_version=prompt_versions.get(attempt.route.key),
                qc_results=ev.as_json() if ev else [],
                final_verdict=ev.decision.verdict if ev and attempt.ok else "FAIL",
                fallback_reason=attempt.fallback_reason,
                run_ms=attempt.run_ms,
                provider_ms=result.provider_ms if result else None,
                provider_cost=result.cost if result else None,
                provider_cost_unit=result.cost_unit if result else None,
                output_key=output_key if attempt is final and attempt.ok else None,
                account_id=attempt.account_id,
            )
        )
    final_ev = final.evaluation if final and isinstance(final.evaluation, Evaluation) else None
    qc_json: dict[str, Any] = {
        "routerConfigVersion": outcome.config_version,
        "promptVersion": prompt_versions.get(final.route.key) if final else None,
        "qcConfigVersion": deps.qc.version,
        "input": {"warnings": sorted({w for r in prepared for w in r.prepared.warnings})},
        "checks": final_ev.as_json() if final_ev else [],
        "label": final_ev.decision.label if final_ev and outcome.succeeded else None,
        "attempts": [
            {
                "route": a.route.key,
                "error": a.error.value if a.error else None,
                # Fixed adapter codes only (HTTP status, exception class, MODEL_UNAVAILABLE…), never
                # a response body: a terminal PROVIDER_ERROR is otherwise undiagnosable.
                "errorDetail": a.error_detail,
                "fallbackReason": a.fallback_reason,
            }
            for a in outcome.attempts
        ],
        "skipped": [{"route": r.key, "reason": why} for r, why in outcome.skipped],
        "outputs": outputs,
    }
    if outcome.succeeded and final_ev and final_ev.decision.status:
        status: Literal["SUCCEEDED", "NEEDS_REVIEW", "FAILED"] = final_ev.decision.status
        code = None
    else:
        status, code = "FAILED", _error_code(outcome)
    common = {
        "routerConfigVersion": outcome.config_version,
        "qcConfigVersion": deps.qc.version,
        "workerVersion": deps.worker_version,
        "inputHashes": [r.sha256 for r in prepared],
        "structuredInput": {
            "capability": capability,
            "structured": structured,
            "details": spec.details,
            "refs": [{"mediaId": r.media_id, "role": r.role} for r in spec.refs],
            "warnings": qc_json["input"]["warnings"],
        },
        "queueMs": job.queue_ms,
        "experimentKey": outcome.experiment_key,
    }
    finish = Finish(
        status,
        code,
        qc_json,
        written,
        provider=final.route.provider if final else None,
        provider_model=final.route.model if final else None,
        traces=traces,
        trace_common=common,
    )
    if not deps.repo.finish(job, finish):
        # Lock lost: another worker owns the job now; leave nothing behind.
        out_store.delete(written)
        log("job lock lost", jobId=job.id, shopId=job.shop_id)
        return "lock-lost"
    return status if code is None else code
