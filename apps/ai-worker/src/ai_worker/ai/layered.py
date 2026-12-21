"""M3.4 (ADR 0032): layered try-on of several garments, experimental until proven.

No allowed adapter takes several garments with a layer order (ADR 0010), so the pieces are put on
one after another, in layer order, each with the ordinary `consumer_tryon` capability on the
output of the step before. Each step has its own QC; after the last step the final image is checked
again against the reference of every piece, and one failing piece fails the job: nothing partial
is ever shown (phase file M3.4 item 2).

«Locking» the fixed pieces when one is swapped: the API sends `startFrom` with the stored output of
the step below the swapped piece (an earlier job of the same session), so the pieces under it are
not generated again and stay pixel for pixel as they were (item 1).

Every intermediate image is the shopper's: it goes only to the shopper bucket under
`tryon/{job.id}/`, so deleting the photo or its expiry removes it with the result (rule 7)."""

from dataclasses import replace
from itertools import pairwise
from typing import Any, Literal

from ai_worker import metrics
from ai_worker.ai.request import AiJobInput, build_request_for, prepare_refs, qc_input
from ai_worker.ai.tryon_retry import TryonRetry
from ai_worker.log import log
from ai_worker.output import normalise
from ai_worker.preprocess import InputQualityLow
from ai_worker.qc import Evaluation
from ai_worker.queue import Job
from ai_worker.router import Attempt, RouterOutcome, job_key_hash
from ai_worker.router.types import RefRole

LAYERED_VERSION = "layered-2026-12-16.1"
# TRYON_LAYER_RANK in @stylist/contracts: a lower rank is worn under a higher one.
LAYER_RANK = {"BOTTOM": 0, "INNER": 1, "TOP": 2, "OUTER": 3}
_STATUS_RANK = {"SUCCEEDED": 0, "NEEDS_REVIEW": 1}


def handle_layered(job: Job, deps: Any, spec: AiJobInput, capability: str) -> str:
    """Runs the layered try-on of one claimed job; returns the outcome (logs, tests)."""
    from ai_worker.ai.job import Finish, TraceRow, _adapter_name, _error_code, _fail

    store = deps.shopper_storage
    layers = spec.layers or []
    if store is None or not layers:
        return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"reason": "NOT_LAYERED"}})
    person_ref = next((r for r in spec.refs if r.role == "PERSON"), None)
    photo = deps.repo.load_shopper_photo(job.shop_id, person_ref.media_id) if person_ref else None
    person = store.get(photo.storage_key) if photo else None
    if person is None:
        return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"missing": "PERSON"}})
    try:
        original = prepare_refs([("PERSON", person)], deps.qc.config.input)[0].prepared.image
    except InputQualityLow as low:
        return _fail(job, deps, low.code, {"input": {"reason": low.reason}})
    if not deps.fake:
        problem = deps.qc.tryon_problem(original)
        if problem:
            return _fail(
                job,
                deps,
                {"QC_UNAVAILABLE": "QC_FAILED", "CONTENT_BLOCKED": "CONTENT_BLOCKED"}.get(
                    problem, "INPUT_QUALITY_LOW"
                ),
                {"input": {"reason": problem}},
            )
    # Only the API resolves garment ids from published products of participating shops.
    # The shopper photo above always comes from the principal tenant.
    garments: list[bytes] = []
    for ref in spec.refs:
        if ref.role != "GARMENT":
            continue
        media_id = ref.media_id
        row = deps.repo.load_refs(ref.garment_shop_id or job.shop_id, [media_id]).get(media_id)
        raw = deps.storage.get(row.storage_key) if row else None
        if raw is None:
            return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"missing": media_id}})
        garments.append(raw)
    if any(layer.garment != i for i, layer in enumerate(layers)) or len(layers) != len(garments):
        return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"reason": "LAYERS_REFS"}})
    if any(LAYER_RANK[a.layer] >= LAYER_RANK[b.layer] for a, b in pairwise(layers)):
        return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"reason": "LAYER_ORDER"}})

    start = 0
    current = person
    if spec.start_from is not None:
        # The pieces under the swapped one are locked: start from their stored image.
        locked = store.get(spec.start_from.key)
        if locked is None or not spec.start_from.key.startswith(f"tryon/{spec.start_from.job_id}/"):
            return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"missing": "START_FROM"}})
        start, current = spec.start_from.step, locked
        if not 0 < start < len(layers):
            return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"reason": "START_STEP"}})

    router = deps.router_for()
    base = deps.repo.trace_count(job)
    written: list[str] = []
    traces: list[Any] = []
    steps: list[dict[str, Any]] = []
    prompt_versions: dict[str, str] = {}
    hashes: list[str] = []
    final_outcome: RouterOutcome | None = None
    counter = 0

    def record(outcome: RouterOutcome, step: int, key: str | None) -> None:
        nonlocal counter
        for attempt in outcome.attempts:
            metrics.adapter_call(attempt, deps.fake)
            counter += 1
            traces.append(
                trace_of(attempt, base + counter, step, key if attempt is outcome.final else None)
            )

    def trace_of(attempt: Attempt, number: int, step: int, key: str | None) -> Any:
        ev = attempt.evaluation if isinstance(attempt.evaluation, Evaluation) else None
        result = attempt.result
        return TraceRow(
            attempt=number,
            adapter=_adapter_name(attempt, deps.fake),
            provider_model=(
                result.provider_model if result and result.provider_model else attempt.route.model
            ),
            prompt_version=prompt_versions.get(f"{step}:{attempt.route.key}"),
            qc_results=[{**r, "step": step} for r in ev.as_json()] if ev else [],
            final_verdict=ev.decision.verdict if ev and attempt.ok else "FAIL",
            fallback_reason=attempt.fallback_reason,
            run_ms=attempt.run_ms,
            provider_ms=result.provider_ms if result else None,
            provider_cost=result.cost if result else None,
            provider_cost_unit=result.cost_unit if result else None,
            output_key=key if attempt.ok else None,
            account_id=attempt.account_id,
        )

    def finish(status: str, code: str | None, qc: dict[str, Any], keys: list[str]) -> str:
        common = {
            "routerConfigVersion": final_outcome.config_version if final_outcome else None,
            "qcConfigVersion": deps.qc.version,
            "workerVersion": deps.worker_version,
            "inputHashes": hashes,
            "structuredInput": {
                "capability": capability,
                "layered": LAYERED_VERSION,
                "layers": [layer.model_dump(by_alias=True) for layer in layers],
                "startFrom": spec.start_from.step if spec.start_from else None,
                "refs": [{"mediaId": r.media_id, "role": r.role} for r in spec.refs],
            },
            "queueMs": job.queue_ms,
            "experimentKey": final_outcome.experiment_key if final_outcome else None,
        }
        final = final_outcome.final if final_outcome else None
        done = Finish(
            status,  # type: ignore[arg-type]
            code,
            {
                "routerConfigVersion": common["routerConfigVersion"],
                "promptVersion": next(iter(prompt_versions.values()), None),
                "qcConfigVersion": deps.qc.version,
                "layered": LAYERED_VERSION,
                "steps": steps,
                **qc,
            },
            keys,
            provider=final.route.provider if final else None,
            provider_model=final.route.model if final else None,
            traces=traces,
            trace_common=common,
        )
        if not deps.repo.finish(job, done):
            store.delete(written)
            log("job lock lost", jobId=job.id, shopId=job.shop_id)
            return "lock-lost"
        if status == "FAILED":
            # Nothing partial survives a failed layered try-on.
            store.delete(written)
        return status if code is None else code

    if spec.start_from is not None:
        # The locked image is copied under this job, so a later swap of this result can start
        # from it too, and deleting the photo removes it with this job (rule 7).
        locked_key = f"tryon/{job.id}/a{job.attempts}-s{start - 1}.lock"
        store.put(locked_key, current, "application/octet-stream")
        written.append(locked_key)
        steps.append({"step": start - 1, "layer": layers[start - 1].layer, "key": locked_key})

    for step in range(start, len(layers)):
        layer = layers[step]
        try:
            prepared = prepare_refs(
                [("PERSON", current), ("GARMENT", garments[layer.garment])],
                deps.qc.config.input,
            )
        except InputQualityLow as low:
            return finish("FAILED", low.code, {"input": {"reason": low.reason, "step": step}}, [])
        if not deps.fake and step == start and start > 0:
            locked_qc = qc_input(prepared, layer.structured, "tryon", capability)
            identity = deps.qc.evaluate(
                replace(locked_qc, person=original, garment=None, structured={}), (current,)
            )
            if identity.hard_fail:
                return finish(
                    "FAILED", "QC_FAILED", {"failedStep": step, "checks": identity.as_json()}, []
                )
        hashes.extend(r.sha256 for r in prepared)
        step_spec = spec.model_copy(
            update={"structured": layer.structured, "layers": None, "start_from": None}
        )
        # Compare every step with the original shopper, preventing cumulative identity drift.
        qc_in = replace(qc_input(prepared, layer.structured, "tryon", capability), person=original)
        versions: dict[str, str] = {}
        request_for = build_request_for(
            capability,
            deps.prompts,
            prepared,
            step_spec,
            user_ref=job_key_hash(job.id),
            versions=versions,
            find_face=deps.qc.find_face,
        )
        retry = TryonRetry(
            request_for, lambda result, route, q=qc_in: deps.qc.evaluate(q, result.images), versions
        )
        outcome = router.run(
            capability,
            retry.request,
            personal_images=True,
            job_key=f"{job.id}:{step}",
            evaluate=retry.evaluate,
        )
        prompt_versions.update({f"{step}:{k}": v for k, v in versions.items()})
        final_outcome = outcome
        final = outcome.final
        if not (
            outcome.succeeded
            and final
            and final.result
            and isinstance(final.evaluation, Evaluation)
        ):
            record(outcome, step, None)
            return finish("FAILED", _error_code(outcome), {"failedStep": step, "checks": []}, [])
        stored = normalise(final.result.images[final.evaluation.chosen or 0])
        key = f"tryon/{job.id}/a{job.attempts}-s{step}.{stored.extension}"
        store.put(key, stored.data, stored.content_type)
        written.append(key)
        record(outcome, step, key)
        steps.append({"step": step, "layer": layer.layer, "key": key})
        current = stored.data

    # Item 2: the final image against every piece; one failing piece fails the whole result.
    checks: list[dict[str, Any]] = []
    status: Literal["SUCCEEDED", "NEEDS_REVIEW"] = "SUCCEEDED"
    label: str | None = None
    for i, layer in enumerate(layers):
        refs: list[tuple[RefRole, bytes]] = [("PERSON", person), ("GARMENT", garments[i])]
        try:
            prepared_final = prepare_refs(refs, deps.qc.config.input)
        except InputQualityLow as low:
            return finish("FAILED", low.code, {"input": {"reason": low.reason, "piece": i}}, [])
        q = qc_input(prepared_final, layer.structured, "tryon", capability)
        # Per-step context was checked against that step's input. Other layers
        # deliberately changed the original outfit, so do not compare it here.
        ev = deps.qc.evaluate(replace(q, scene=None), (current,))
        checks.extend({**r, "piece": i} for r in ev.as_json())
        if ev.decision.hard_fail or ev.decision.status is None:
            return finish("FAILED", "QC_FAILED", {"failedPiece": i, "checks": checks}, [])
        if _STATUS_RANK[ev.decision.status] > _STATUS_RANK[status]:
            status = ev.decision.status
        label = label or ev.decision.label
    outputs = [{"key": written[-1], "pieces": len(layers)}] if written else []
    # The final image first: it is the result; the intermediates are kept for a later swap.
    keys = [written[-1], *written[:-1]] if written else []
    return finish(status, None, {"checks": checks, "label": label, "outputs": outputs}, keys)
