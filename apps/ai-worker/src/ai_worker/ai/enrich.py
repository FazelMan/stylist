"""ENRICH_ATTRIBUTES (M1.8, docs/03 §6): attributes, category and an optional better title and
description from the product's main images and the seller's text, through the Model Router
(`attribute_extraction`, JSON output).

The job input is a snapshot made by the API (enrichInputSchema): the worker reads no catalog
table and writes only `jobs` and `generation_traces` (Q20). The cleaned answer goes to
`job.qc.enrichment`; the API listener proposes it with source AI_EXTRACTED and never over a
merchant value (CLAUDE.md rule 6). Each attempt is traced like an image attempt (rule 11)."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ai_worker import metrics
from ai_worker.ai.attributes import Cleaned, clean, json_schema
from ai_worker.ai.job import AiDeps, Finish, _error_code, _fail
from ai_worker.ai.llm import llm_traces
from ai_worker.ai.request import PreparedRef, prepare_refs
from ai_worker.log import log
from ai_worker.preprocess import InputQualityLow
from ai_worker.prompts import Prompts
from ai_worker.queue import Job
from ai_worker.router import (
    GenerationRequest,
    GenerationResult,
    RefImage,
    Route,
    Router,
    RouterOutcome,
    job_key_hash,
)

CAPABILITY = "attribute_extraction"
SYSTEM = (
    "You are a careful fashion cataloguer. You only report what is visible in the images or "
    "written by the seller, and you answer with JSON that follows the given schema."
)


class _Ref(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    media_id: str = Field(alias="mediaId", min_length=1, max_length=64)
    role: Literal["GARMENT"]


class _Category(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=1, max_length=60)


class EnrichInput(BaseModel):
    """Same shape as enrichInputSchema in @stylist/contracts."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    product_id: str = Field(alias="productId", min_length=1, max_length=64)
    refs: list[_Ref] = Field(min_length=1, max_length=3)
    title: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=4000)
    category_id: str = Field(alias="categoryId", min_length=1, max_length=60)
    categories: list[_Category] = Field(min_length=1, max_length=200)


@dataclass(frozen=True)
class JsonCheck:
    """QC of one LLM attempt: the answer must be a JSON object of the schema's shape. A broken
    answer is a hard fail, so the Router tries the next route."""

    hard_fail: bool


def _check(result: GenerationResult, _route: Route) -> JsonCheck:
    answer = result.json
    ok = isinstance(answer, dict) and isinstance(answer.get("attributes"), dict)
    return JsonCheck(hard_fail=not ok)


def extract(
    router: Router,
    prompts: Prompts,
    spec: EnrichInput,
    prepared: Sequence[PreparedRef],
    *,
    job_key: str,
    user_ref: str | None,
    seller_category: bool = True,
) -> tuple[RouterOutcome, dict[str, str], Cleaned]:
    """One extraction through the Router (worker job and benchmark enrich-accuracy share it).
    `seller_category=False` leaves the seller's category out of the prompt, so the measured
    category accuracy is the model's own (M1.8 acceptance 2)."""
    category_ids = [c.id for c in spec.categories]
    schema = json_schema(category_ids)
    images = tuple(RefImage(r.prepared.data, r.prepared.mime, r.role) for r in prepared)
    versions: dict[str, str] = {}

    def request_for(route: Route) -> GenerationRequest:
        text, version = prompts.render(
            CAPABILITY,
            route.model,
            {
                "image_count": len(images),
                "title": spec.title,
                "description": spec.description,
                "category_id": spec.category_id if seller_category else None,
                "categories": [c.model_dump() for c in spec.categories],
            },
        )
        versions[route.key] = version
        return GenerationRequest(
            prompt=text,
            images=images,
            system=SYSTEM,
            output="json",
            json_schema=schema,
            user_ref=user_ref,
        )

    outcome = router.run(
        CAPABILITY, request_for, personal_images=False, job_key=job_key, evaluate=_check
    )
    final = outcome.final
    answer = final.result.json if outcome.succeeded and final and final.result else None
    return outcome, versions, clean(answer, category_ids)


def handle_enrich_job(job: Job, deps: AiDeps) -> str:
    try:
        spec = EnrichInput.model_validate(job.input)
    except ValidationError:
        return _fail(job, deps, "JOB_INPUT_INVALID", {})

    rows = deps.repo.load_refs(job.shop_id, [r.media_id for r in spec.refs])
    raws: list[tuple[Literal["GARMENT"], bytes]] = []
    for ref in spec.refs:
        row = rows.get(ref.media_id)
        raw = deps.storage.get(row.storage_key) if row else None
        if raw is None:
            return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"missing": ref.media_id}})
        raws.append(("GARMENT", raw))
    try:
        prepared = prepare_refs(raws, deps.qc.config.input)
    except InputQualityLow as low:
        return _fail(job, deps, low.code, {"input": {"reason": low.reason}})

    router = deps.router_for()
    outcome, versions, cleaned = extract(
        router, deps.prompts, spec, prepared, job_key=job.id, user_ref=job_key_hash(job.id)
    )
    for attempt in outcome.attempts:
        metrics.adapter_call(attempt, deps.fake)

    traces, answer_key = llm_traces(
        job,
        outcome,
        prompt_versions=versions,
        storage=deps.storage,
        fake=deps.fake,
        first_attempt=deps.repo.trace_count(job),
        json_expected=True,
    )
    final = outcome.final
    qc: dict[str, Any] = {
        "routerConfigVersion": outcome.config_version,
        "promptVersion": versions.get(final.route.key) if final else None,
        "qcConfigVersion": deps.qc.version,
        "checks": [{"check": "json_schema", "verdict": "PASS" if outcome.succeeded else "FAIL"}],
        "attempts": [
            {
                "route": a.route.key,
                "error": a.error.value if a.error else None,
                "fallbackReason": a.fallback_reason,
            }
            for a in outcome.attempts
        ],
        "skipped": [{"route": r.key, "reason": why} for r, why in outcome.skipped],
        "outputs": [],
    }
    if outcome.succeeded:
        qc["enrichment"] = cleaned.result
        qc["dropped"] = sorted(set(cleaned.dropped))
        status: Literal["SUCCEEDED", "FAILED"] = "SUCCEEDED"
        code = None
    else:
        status, code = "FAILED", _error_code(outcome)
    finish = Finish(
        status,
        code,
        qc,
        [answer_key] if answer_key else [],
        provider=final.route.provider if final else None,
        provider_model=final.route.model if final else None,
        traces=traces,
        trace_common={
            "routerConfigVersion": outcome.config_version,
            "qcConfigVersion": deps.qc.version,
            "workerVersion": deps.worker_version,
            "inputHashes": [r.sha256 for r in prepared],
            "structuredInput": {
                "capability": CAPABILITY,
                "structured": {"category": spec.category_id},
                "productId": spec.product_id,
                "refs": [{"mediaId": r.media_id, "role": r.role} for r in spec.refs],
                "warnings": sorted({w for r in prepared for w in r.prepared.warnings}),
            },
            "queueMs": job.queue_ms,
            "experimentKey": outcome.experiment_key,
        },
    )
    if not deps.repo.finish(job, finish):
        deps.storage.delete(finish.output_keys)
        log("job lock lost", jobId=job.id, shopId=job.shop_id)
        return "lock-lost"
    return status if code is None else code
