"""SHOPPER_PHOTO_CHECK (M1.9 step 3, docs/03 §2, docs/04 §4): a shopper photo is checked before
any credit is used. File rules first (type, size, corrupt; EXIF removed and the clean file written
back to shopper-private), then one JSON answer from the Model Router (`person_photo_check`,
personal images: only routes that allow them). One person, full or half body, facing the camera,
clearly adult; anything else is refused with a coded reason. The job itself costs nothing."""

import hashlib
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ai_worker import metrics
from ai_worker.ai.job import AiDeps, Finish, _error_code, _fail
from ai_worker.ai.llm import llm_traces
from ai_worker.preprocess import InputQualityLow, prepare_person_image
from ai_worker.queue import Job
from ai_worker.router import GenerationRequest, GenerationResult, RefImage, Route, job_key_hash

CAPABILITY = "person_photo_check"
SYSTEM = "You check whether a photo is usable for a virtual try-on. Answer with JSON only."
SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "people": {"type": "integer"},
        "framing": {"enum": ["FULL_BODY", "HALF_BODY", "FACE_ONLY", "OTHER"]},
        "facing": {"enum": ["FRONT", "SIDE", "BACK"]},
        "age_group": {"enum": ["ADULT", "MINOR", "UNSURE"]},
    },
    "required": ["people", "framing", "facing", "age_group"],
    "additionalProperties": False,
}
_FILE_REASONS = {
    "too_large": "TOO_LARGE",
    "too_many_pixels": "TOO_LARGE",
    "type": "TYPE",
    "corrupt": "CORRUPT",
    "too_small": "TOO_SMALL",
}


class PhotoCheckInput(BaseModel):
    """Same shape as photoCheckInputSchema in @stylist/contracts."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    photo_id: str = Field(alias="photoId", min_length=1, max_length=64)


def _answer_ok(result: GenerationResult, _route: Route) -> Any:
    answer = result.json

    class _Check:
        hard_fail = not (
            isinstance(answer, dict)
            and type(answer.get("people")) is int
            and answer["people"] >= 0
            and answer.get("framing") in SCHEMA["properties"]["framing"]["enum"]
            and answer.get("facing") in SCHEMA["properties"]["facing"]["enum"]
            and answer.get("age_group") in SCHEMA["properties"]["age_group"]["enum"]
        )

    return _Check()


def verdict(answer: dict[str, Any]) -> str | None:
    """None when the photo is usable, else the reject reason (order: most important first)."""
    people = answer.get("people")
    if people == 0:
        return "NO_PERSON"
    if type(people) is not int or people != 1:
        return "MANY_PEOPLE"
    if answer.get("age_group") != "ADULT":
        return "MINOR"  # a child or an uncertain age is never accepted
    if answer.get("framing") not in ("FULL_BODY", "HALF_BODY"):
        return "NOT_FULL_BODY"
    if answer.get("facing") != "FRONT":
        return "NOT_FACING"
    return None


def handle_photo_check(job: Job, deps: AiDeps) -> str:
    try:
        spec = PhotoCheckInput.model_validate(job.input)
    except ValidationError:
        return _fail(job, deps, "JOB_INPUT_INVALID", {})
    store = deps.shopper_storage
    repo: Any = deps.repo
    if store is None:
        # Never leave the photo waiting in CHECKING: the shopper is told to try again later.
        repo.set_shopper_photo(job.shop_id, spec.photo_id, "REJECTED", "CHECK_FAILED")
        return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"reason": "NO_SHOPPER_STORAGE"}})
    row = repo.shopper_photo_for_check(job.shop_id, spec.photo_id)
    if row is None:
        # Deleted (or already decided) meanwhile: nothing to check.
        return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"missing": "PHOTO"}})

    def reject(reason: str, code: str = "PHOTO_REJECTED") -> str:
        repo.set_shopper_photo(job.shop_id, spec.photo_id, "REJECTED", reason)
        return _fail(job, deps, code, {"photo": {"reason": reason}})

    raw = store.get(row.storage_key)
    if raw is None:
        return reject("NOT_UPLOADED")
    try:
        prepared = prepare_person_image(raw, deps.qc.config.input)
    except InputQualityLow as low:
        return reject(_FILE_REASONS.get(low.reason, "CORRUPT"))
    # docs/04 §3: the stored file is the one without EXIF (and re-encoded, so the real type).
    store.put(row.storage_key, prepared.data, prepared.mime)

    if not deps.fake:
        problem = deps.qc.tryon_problem(prepared.image)
        if problem:
            if problem in {"FACE_SMALL", "FACE_LIGHT", "FACE_BLUR", "NOT_FACING"}:
                return reject(problem)
            return reject("NOT_FACING" if problem == "ONE_FACE_REQUIRED" else "CHECK_FAILED")
    versions: dict[str, str] = {}

    def request_for(route: Route) -> GenerationRequest:
        text, version = deps.prompts.render(CAPABILITY, route.model, {})
        versions[route.key] = version
        return GenerationRequest(
            prompt=text,
            images=(RefImage(prepared.data, prepared.mime, "PERSON"),),
            system=SYSTEM,
            output="json",
            json_schema=SCHEMA,
            user_ref=job_key_hash(job.id),
        )

    outcome = deps.router_for().run(
        CAPABILITY, request_for, personal_images=True, job_key=job.id, evaluate=_answer_ok
    )
    for attempt in outcome.attempts:
        metrics.adapter_call(attempt, deps.fake)
    traces, answer_key = llm_traces(
        job,
        outcome,
        prompt_versions=versions,
        storage=store,
        fake=deps.fake,
        first_attempt=deps.repo.trace_count(job),
        json_expected=True,
    )
    final = outcome.final
    answer = final.result.json if outcome.succeeded and final and final.result else None
    reason = verdict(answer) if isinstance(answer, dict) else "CHECK_FAILED"
    status: Literal["SUCCEEDED", "FAILED"] = "SUCCEEDED" if outcome.succeeded else "FAILED"
    code = None if outcome.succeeded else _error_code(outcome)
    qc: dict[str, Any] = {
        "routerConfigVersion": outcome.config_version,
        "promptVersion": versions.get(final.route.key) if final else None,
        "qcConfigVersion": deps.qc.version,
        "checks": [{"check": "json_schema", "verdict": "PASS" if outcome.succeeded else "FAIL"}],
        "photo": {"reason": reason},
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
            "inputHashes": [hashlib.sha256(prepared.data).hexdigest()],
            "structuredInput": {"capability": CAPABILITY, "photoId": spec.photo_id},
            "queueMs": job.queue_ms,
            "experimentKey": outcome.experiment_key,
        },
    )
    if not deps.repo.finish(job, finish):
        store.delete([answer_key] if answer_key else [])
        return "lock-lost"
    repo.set_shopper_photo(
        job.shop_id, spec.photo_id, "APPROVED" if reason is None else "REJECTED", reason
    )
    return status if code is None else code
