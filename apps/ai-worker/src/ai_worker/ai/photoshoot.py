"""Virtual photoshoot jobs (docs/08 §2, M1.7 الف): PHOTOSHOOT_SHOT and IDENTITY_PACK_CREATE; and
STUDIO_MODEL_CREATE of the simple studio tools (M1.7 ب), which shares the persona code.

PHOTOSHOOT_SHOT, each step in its own GenerationTrace row (rule 11):
1. references prepared (a back shot without a BACK garment photo is refused: second line of
   defence after the API's preflight);
2. geometry plan as a prompt sentence (APInex has no mask, ADR 0018);
3. candidates from `photoshoot_shot` (versioned prompt, reference collage, count from
   routing.yaml), QC on each;
4. one detail pass (`photoshoot_detail_fix`) only for a candidate whose detail checks are
   borderline, then QC again;
5. deterministic LAB colour correction toward the target colour;
6. ranking (fidelity 0.7, naturalness 0.3 from qc.yaml); hard fails are dropped;
7. finishing (Brand Kit width, grain, sRGB JPEG) keeping the provider's provenance segments.

The worker writes only `jobs` and `generation_traces` (Q20); the API makes the Media rows from
`job.qc.outputs`, in this order (best first)."""

import hashlib
import io
import re
import time
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any, Literal

from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ai_worker import metrics
from ai_worker.ai.collage import COLLAGE_VERSION, collage_preamble, compose
from ai_worker.ai.job import (
    AiDeps,
    Finish,
    TraceRow,
    _adapter_name,
    _error_code,
    _fail,
)
from ai_worker.ai.photo_finish import (
    COLOR_VERSION,
    DELTA_E_GOAL,
    DELTA_E_MAX,
    FINISH_VERSION,
    correct_color,
    finish,
    garment_lab,
    geometry_phrase,
    hex_to_lab,
)
from ai_worker.ai.request import (
    HEADWEAR_WORDS,
    MODEL_STYLING,
    ROLE_WORDS,
    Headwear,
    PersonaDescription,
    PreparedRef,
    Structured,
    describe_person,
    model_look,
    prepare_refs,
    qc_input,
)
from ai_worker.log import log
from ai_worker.preprocess import InputQualityLow
from ai_worker.qc import Evaluation, QcInput, QcResult, decide
from ai_worker.queue import Job
from ai_worker.router import (
    Attempt,
    GenerationRequest,
    RefImage,
    Route,
    RouterOutcome,
    job_key_hash,
)

SHOT_CAPABILITY = "photoshoot_shot"
DETAIL_CAPABILITY = "photoshoot_detail_fix"
PACK_CAPABILITY = "identity_pack_create"

SHOT_PHRASES = {
    "FRONT_FULL": "full-length front view, standing straight, arms relaxed",
    "BACK_FULL": (
        "full-length back view, the model turned away from the camera, "
        "back of the garment fully visible"
    ),
    "THREE_QUARTER": "full-length three-quarter view, body turned about 45 degrees",
    "HALF_BODY": "half-body front view from the head to the mid-thigh",
    "DETAIL_CLOSEUP": (
        "close-up of the garment detail and fabric texture, the face may be out of frame"
    ),
}
# Merchant's regeneration reason → what the next attempt must fix (docs/08 §4).
FIX_HINTS = {
    "SHAPE_CHANGED": "the garment silhouette and proportions must match the garment photo exactly",
    "LENGTH_CHANGED": "the garment length must match the garment photo and the stated hem position",
    "COLOR_WRONG": "the garment colour must match the garment photo exactly",
    "FACE_CHANGED": "the model's face must match the model reference exactly",
    "DETAIL_LOST": "logos, prints, buttons and stitching must match the garment photo exactly",
    "TEXTURE_SCALE": "the knit or print must keep the same scale as in the garment photo",
    "LOOKS_AI": "make it look like a real camera photograph: natural skin, fabric and light",
    "HANDS_WRONG": "hands must be natural with five fingers, or kept out of frame",
    "IDENTITY_DRIFT": "the model must be exactly the same person as the model reference",
    "LOW_QUALITY": "sharp, high quality catalogue photograph",
}
_SCORE = {"PASS": 1.0, "BORDERLINE": 0.5, "FAIL": 0.0}
TOP_OUTPUTS = 2


# ---------- inputs (same shapes as @stylist/contracts photoshoot.ts) ----------


class _In(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")


class ShotRef(_In):
    media_id: str = Field(alias="mediaId", min_length=1, max_length=64)
    role: Literal["PERSONA", "GARMENT", "DETAIL"]
    photo_role: Literal["FRONT", "BACK", "DETAIL", "COLOR_REFERENCE"] | None = Field(
        default=None, alias="photoRole"
    )


class Garment(_In):
    category: str
    garment_kind: str = Field(alias="garmentKind")
    fit: str | None = None
    length_class: str | None = Field(default=None, alias="lengthClass")
    leg_shape: str | None = Field(default=None, alias="legShape")
    neckline: str | None = None
    sleeve_type: str | None = Field(default=None, alias="sleeveType")
    pattern: str | None = None
    stretch: str | None = None
    knit_type: str = Field(alias="knitType")
    thickness: str


class Background(_In):
    type: Literal["COLOR", "SCENE"]
    value: str


class Brand(_In):
    background: Background
    lighting: Literal["SOFT_STUDIO", "DAYLIGHT"]
    aspect_ratio: str = Field(alias="aspectRatio")
    output_width_px: int = Field(alias="outputWidthPx", ge=800, le=3000)
    headroom_pct: int = Field(alias="headroomPct", ge=0, le=20)
    grain_level: int = Field(alias="grainLevel", ge=0, le=5)


class Regenerate(_In):
    reason: str
    comment: str | None = None


class ShotInput(_In):
    product_id: str = Field(alias="productId")
    batch_id: str = Field(alias="batchId")
    shot_type: Literal[
        "FRONT_FULL", "BACK_FULL", "THREE_QUARTER", "HALF_BODY", "DETAIL_CLOSEUP"
    ] = Field(alias="shotType")
    color_name: str | None = Field(default=None, alias="colorName")
    refs: list[ShotRef] = Field(min_length=2, max_length=6)
    garment: Garment
    measurements: dict[str, float]
    model_size: str = Field(alias="modelSize")
    model_height_cm: int = Field(alias="modelHeightCm", ge=150, le=200)
    brand: Brand
    color_target: str | None = Field(default=None, alias="colorTarget")
    regenerate: Regenerate | None = None


class PackInput(_In):
    pack_id: str = Field(alias="packId", min_length=1, max_length=64)
    description: PersonaDescription
    text: str | None = Field(default=None, max_length=240)
    count: int = Field(ge=6, le=8)


# ---------- helpers ----------


def candidate_score(
    results: list[QcResult],
    fidelity: tuple[str, ...],
    natural: tuple[str, ...],
    weights: tuple[float, float],
) -> float:
    """Combined score (docs/08 §2 step 7): mean verdict score of each group, weighted."""

    def mean(names: tuple[str, ...]) -> float:
        vals = [_SCORE[r.verdict] for r in results if r.check in names and r.verdict in _SCORE]
        return sum(vals) / len(vals) if vals else 1.0

    return weights[0] * mean(fidelity) + weights[1] * mean(natural)


@dataclass
class _Steps:
    """Trace rows of one job, numbered after the traces of earlier attempts."""

    base: int
    rows: list[TraceRow] = field(default_factory=list)

    def next_index(self) -> int:
        return self.base + len(self.rows)

    def router(
        self,
        outcome: RouterOutcome,
        versions: dict[str, str],
        fake: bool,
        output_key: str | None = None,
    ) -> None:
        for attempt in outcome.attempts:
            ev = attempt.evaluation if isinstance(attempt.evaluation, Evaluation) else None
            result = attempt.result
            self.rows.append(
                TraceRow(
                    attempt=self.next_index(),
                    adapter=_adapter_name(attempt, fake),
                    provider_model=(
                        result.provider_model
                        if result and result.provider_model
                        else attempt.route.model
                    ),
                    prompt_version=versions.get(attempt.route.key),
                    qc_results=ev.as_json() if ev else [],
                    final_verdict=ev.decision.verdict if ev and attempt.ok else "FAIL",
                    fallback_reason=attempt.fallback_reason,
                    run_ms=attempt.run_ms,
                    provider_ms=result.provider_ms if result else None,
                    provider_cost=result.cost if result else None,
                    provider_cost_unit=result.cost_unit if result else None,
                    output_key=output_key if attempt is outcome.final and attempt.ok else None,
                    account_id=attempt.account_id,
                )
            )

    def local(
        self,
        step: str,
        version: str,
        details: list[dict[str, Any]],
        run_ms: int,
        verdict: str = "PASS",
        output_key: str | None = None,
    ) -> None:
        self.rows.append(
            TraceRow(
                attempt=self.next_index(),
                adapter=f"local/{step}",
                provider_model="local",
                prompt_version=version,
                qc_results=details,
                final_verdict=verdict,
                fallback_reason=None,
                run_ms=run_ms,
                provider_ms=None,
                provider_cost=Decimal("0"),
                provider_cost_unit="local",
                output_key=output_key,
            )
        )


def _ms(start: float) -> int:
    return int((time.monotonic() - start) * 1000)


def _load(job: Job, deps: AiDeps, media_ids: list[str]) -> dict[str, bytes] | str:
    rows = deps.repo.load_refs(job.shop_id, media_ids)
    out: dict[str, bytes] = {}
    for media_id in media_ids:
        row = rows.get(media_id)
        raw = deps.storage.get(row.storage_key) if row else None
        if raw is None:
            return media_id
        out[media_id] = raw
    return out


def _qc_json(
    outcome: RouterOutcome | None,
    deps: AiDeps,
    versions: dict[str, str],
    prepared: list[PreparedRef],
    checks: list[QcResult],
    label: str | None,
    outputs: list[dict[str, Any]],
    extra: dict[str, Any],
) -> dict[str, Any]:
    final = outcome.final if outcome else None
    return {
        "routerConfigVersion": outcome.config_version if outcome else None,
        "promptVersion": versions.get(final.route.key) if final else None,
        "qcConfigVersion": deps.qc.version,
        "input": {"warnings": sorted({w for r in prepared for w in r.prepared.warnings})},
        "checks": [r.as_json() for r in checks],
        "label": label,
        "attempts": [
            {
                "route": a.route.key,
                "error": a.error.value if a.error else None,
                "fallbackReason": a.fallback_reason,
            }
            for a in (outcome.attempts if outcome else [])
        ],
        "skipped": [
            {"route": r.key, "reason": why} for r, why in (outcome.skipped if outcome else [])
        ],
        "outputs": outputs,
        **extra,
    }


def _finish_job(job: Job, deps: AiDeps, finish_row: Finish, written: list[str]) -> str:
    if not deps.repo.finish(job, finish_row):
        deps.storage.delete(written)
        log("job lock lost", jobId=job.id, shopId=job.shop_id)
        return "lock-lost"
    return finish_row.status if finish_row.error_code is None else finish_row.error_code


# ---------- PHOTOSHOOT_SHOT ----------


@dataclass
class _Candidate:
    index: int
    data: bytes  # provider bytes (provenance source)
    results: list[QcResult]
    verdict: str
    score: float
    detail_fixed: bool = False


def handle_photoshoot_shot(job: Job, deps: AiDeps) -> str:
    try:
        spec = ShotInput.model_validate(job.input)
    except ValidationError:
        return _fail(job, deps, "JOB_INPUT_INVALID", {})
    garment_ref = next((r for r in spec.refs if r.role == "GARMENT"), None)
    if garment_ref is None:
        return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"reason": "GARMENT_MISSING"}})
    # docs/phases M1.7 الف: a back shot is never made from a front photo.
    if spec.shot_type == "BACK_FULL" and garment_ref.photo_role != "BACK":
        return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"reason": "BACK_PHOTO_MISSING"}})

    loaded = _load(job, deps, [r.media_id for r in spec.refs])
    if isinstance(loaded, str):
        return _fail(job, deps, "JOB_INPUT_INVALID", {"input": {"missing": loaded}})
    t_prep = time.monotonic()
    try:
        prepared = prepare_refs(
            [(r.role, loaded[r.media_id]) for r in spec.refs], deps.qc.config.input
        )
    except InputQualityLow as low:
        return _fail(job, deps, low.code, {"input": {"reason": low.reason}})

    steps = _Steps(deps.repo.trace_count(job))
    # Step 1: reference preprocessing (docs/08 §2), its own trace row like every later step.
    steps.local(
        "prepare_refs",
        "prepare@1",
        [
            {
                "check": "prepare_refs",
                "role": r.role,
                "width": r.prepared.image.width,
                "height": r.prepared.image.height,
                "blur": round(r.prepared.blur, 2),
                "brightness": round(r.prepared.brightness, 2),
                "warnings": list(r.prepared.warnings),
            }
            for r in prepared
        ],
        _ms(t_prep),
    )
    ranking = deps.qc.config.ranking
    weights = (ranking.fidelity, ranking.naturalness)
    g = spec.garment
    structured = Structured(
        category=g.category,
        lengthClass=g.length_class,
        fit=g.fit,
        legShape=g.leg_shape,
        lengthCm=spec.measurements.get("length"),
        modelHeightCm=spec.model_height_cm,
    )
    qc_in = qc_input(prepared, structured, "studio", SHOT_CAPABILITY)

    # Step 2: geometry plan.
    t0 = time.monotonic()
    geometry = geometry_phrase(g.garment_kind, spec.measurements, spec.model_height_cm)
    steps.local(
        "geometry", "geometry@1", [{"check": "geometry", "detail": geometry or ""}], _ms(t0)
    )

    # Step 3: candidates.
    images = tuple(RefImage(r.prepared.data, r.prepared.mime, r.role) for r in prepared)
    roles = [ROLE_WORDS[r.role] for r in prepared]
    background = (
        f"plain seamless studio backdrop in colour {spec.brand.background.value}"
        if spec.brand.background.type == "COLOR"
        else f"{spec.brand.background.value} setting"
    )
    fix = None
    if spec.regenerate is not None:
        fix = FIX_HINTS.get(spec.regenerate.reason)
    variables = {
        "roles": roles,
        "shot_phrase": SHOT_PHRASES[spec.shot_type],
        "category": g.category,
        "length_class": g.length_class,
        "fit": g.fit,
        "leg_shape": g.leg_shape,
        "neckline": g.neckline,
        "sleeve_type": g.sleeve_type,
        "pattern": g.pattern,
        "stretch": g.stretch,
        "knit": g.knit_type.lower(),
        "thickness": g.thickness.lower(),
        "geometry": geometry,
        "background": background,
        "lighting": "soft even studio light"
        if spec.brand.lighting == "SOFT_STUDIO"
        else "natural daylight",
        "headroom": spec.brand.headroom_pct,
        "fix": fix,
    }
    versions: dict[str, str] = {}
    user_ref = job_key_hash(job.id)

    def shot_request(route: Route) -> GenerationRequest:
        text, version = deps.prompts.render(SHOT_CAPABILITY, route.model, variables)
        sent = images
        if route.compose_refs and len(images) > 1:
            sent = (compose(images),)
            text = collage_preamble(len(images)) + text
            version = f"{version}+{COLLAGE_VERSION}"
        versions[route.key] = version
        return GenerationRequest(
            prompt=text, images=sent, user_ref=user_ref, aspect_ratio=spec.brand.aspect_ratio
        )

    router = deps.router_for()
    outcome = router.run(
        SHOT_CAPABILITY,
        shot_request,
        personal_images=False,
        job_key=job.id,
        evaluate=lambda result, route: deps.qc.evaluate(qc_in, result.images),
    )
    for attempt in outcome.attempts:
        metrics.adapter_call(attempt, deps.fake)
    steps.router(outcome, versions, deps.fake)
    final = outcome.final
    if not (
        outcome.succeeded and final and final.result and isinstance(final.evaluation, Evaluation)
    ):
        qc = _qc_json(outcome, deps, versions, prepared, [], None, [], {})
        return _finish_job(
            job,
            deps,
            Finish(
                "FAILED",
                _error_code(outcome),
                qc,
                [],
                provider=final.route.provider if final else None,
                provider_model=final.route.model if final else None,
                traces=steps.rows,
                trace_common=_common(job, deps, outcome, prepared, spec),
            ),
            [],
        )

    # Step 4: QC of every candidate; hard fails dropped; ranking.
    ev = final.evaluation
    per_image = ev.candidates or [ev.results]
    candidates: list[_Candidate] = []
    for i, results in enumerate(per_image):
        decision = decide(results, "studio")
        if decision.hard_fail or i >= len(final.result.images):
            continue
        candidates.append(
            _Candidate(
                i,
                final.result.images[i],
                results,
                decision.verdict,
                candidate_score(
                    results, ranking.fidelity_checks, ranking.naturalness_checks, weights
                ),
            )
        )
    candidates.sort(key=lambda c: (-c.score, c.index))

    # Step 5: one detail pass, only for a best candidate with borderline detail checks.
    detail_info: dict[str, Any] = {"ran": False}
    details = [r for r in prepared if r.role == "DETAIL"]
    best = candidates[0] if candidates else None
    detail_outcome: RouterOutcome | None = None
    if (
        best is not None
        and details
        and any(
            r.check in ranking.detail_checks and r.verdict == "BORDERLINE" for r in best.results
        )
    ):
        fix_images = (
            RefImage(best.data, "image/png", "PERSONA"),
            *(RefImage(d.prepared.data, d.prepared.mime, "DETAIL") for d in details),
        )
        fix_roles = ["catalogue photo"] + [ROLE_WORDS["DETAIL"]] * len(details)
        detail_versions: dict[str, str] = {}

        def detail_request(route: Route) -> GenerationRequest:
            text, version = deps.prompts.render(
                DETAIL_CAPABILITY, route.model, {"roles": fix_roles, "detail": 2}
            )
            sent = fix_images
            if route.compose_refs and len(fix_images) > 1:
                sent = (compose(fix_images),)
                text = collage_preamble(len(fix_images)) + text
                version = f"{version}+{COLLAGE_VERSION}"
            detail_versions[route.key] = version
            return GenerationRequest(
                prompt=text, images=sent, user_ref=user_ref, aspect_ratio=spec.brand.aspect_ratio
            )

        detail_outcome = router.run(
            DETAIL_CAPABILITY,
            detail_request,
            personal_images=False,
            job_key=f"{job.id}:detail",
            evaluate=lambda result, route: deps.qc.evaluate(qc_in, result.images),
        )
        for attempt in detail_outcome.attempts:
            metrics.adapter_call(attempt, deps.fake)
        steps.router(detail_outcome, detail_versions, deps.fake)
        detail_info = {"ran": True, "improved": False}
        d_final = detail_outcome.final
        if (
            detail_outcome.succeeded
            and d_final
            and d_final.result
            and isinstance(d_final.evaluation, Evaluation)
            and not d_final.evaluation.hard_fail
            and d_final.evaluation.chosen is not None
        ):
            results = d_final.evaluation.results
            score = candidate_score(
                results, ranking.fidelity_checks, ranking.naturalness_checks, weights
            )
            if score >= best.score:
                best.data = d_final.result.images[d_final.evaluation.chosen]
                best.results = results
                best.verdict = d_final.evaluation.decision.verdict
                best.score = score
                best.detail_fixed = True
                detail_info["improved"] = True
        candidates.sort(key=lambda c: (-c.score, c.index))

    # The ranking (QC config `ranking`, docs/08 §2 step 4) as its own trace row.
    steps.local(
        "ranking",
        deps.qc.config.version,
        [
            {
                "check": "ranking",
                "candidate": c.index,
                "rank": rank,
                "score": round(c.score, 3),
                "verdict": c.verdict,
                "detailFixed": c.detail_fixed,
            }
            for rank, c in enumerate(candidates)
        ],
        0,
        verdict="PASS" if candidates else "FAIL",
    )

    if not candidates:
        qc = _qc_json(outcome, deps, versions, prepared, ev.results, None, [], {})
        return _finish_job(
            job,
            deps,
            Finish(
                "FAILED",
                "QC_FAILED",
                qc,
                [],
                provider=final.route.provider,
                provider_model=final.route.model,
                traces=steps.rows,
                trace_common=_common(job, deps, outcome, prepared, spec),
            ),
            [],
        )

    # Step 6: colour correction toward the target (HEX from production, else the front photo).
    t0 = time.monotonic()
    if spec.color_target:
        target = hex_to_lab(spec.color_target)
        target_source = "colorTarget"
    else:
        garment_img = next(r.prepared.image for r in prepared if r.role == "GARMENT")
        target = garment_lab(garment_img)
        target_source = "frontPhoto"
    corrected: list[tuple[_Candidate, Image.Image, dict[str, Any]]] = []
    color_rows: list[dict[str, Any]] = []
    for rank, cand in enumerate(candidates):
        with Image.open(io.BytesIO(cand.data)) as src:
            src.load()
            fixed = correct_color(src.convert("RGB"), target)
        info = {
            "check": "color_correction",
            "rank": rank,
            "target": target_source,
            "deltaEBefore": round(fixed.delta_e_before, 2),
            "deltaEAfter": round(fixed.delta_e_after, 2),
            "shiftAb": [round(v, 2) for v in fixed.shift_ab],
            "areaShare": round(fixed.area_share, 3),
            "skipped": fixed.skipped,
            # Q13: hard limit after correction; above it the shot goes to review.
            "verdict": "PASS" if fixed.delta_e_after <= DELTA_E_MAX else "FAIL",
            "goalMet": fixed.delta_e_after <= DELTA_E_GOAL,
        }
        color_rows.append(info)
        corrected.append((cand, fixed.image, info))
    steps.local("color_lab", COLOR_VERSION, color_rows, _ms(t0))

    # Step 7 and 8: finishing and outputs, best first.
    t0 = time.monotonic()
    written: list[str] = []
    outputs: list[dict[str, Any]] = []
    for rank, (cand, image, info) in enumerate(corrected):
        done = finish(
            image,
            cand.data,
            aspect_ratio=spec.brand.aspect_ratio,
            width=spec.brand.output_width_px,
            grain_level=spec.brand.grain_level,
            seed=int(job_key_hash(f"{job.id}:{rank}")[:8], 16),
        )
        key = f"shops/{job.shop_id}/jobs/{job.id}/a{job.attempts}-{rank}.jpg"
        deps.storage.put(key, done.data, "image/jpeg")
        written.append(key)
        outputs.append(
            {
                "key": key,
                "width": done.width,
                "height": done.height,
                "bytes": len(done.data),
                "sha256": hashlib.sha256(done.data).hexdigest(),
                "contentType": "image/jpeg",
                "provenanceKept": done.provenance_kept,
                "rank": rank,
                "top": rank < TOP_OUTPUTS,
                "score": round(cand.score, 3),
                "verdict": cand.verdict,
                "detailFixed": cand.detail_fixed,
                "deltaEAfter": info["deltaEAfter"],
            }
        )
    steps.local(
        "finishing",
        FINISH_VERSION,
        [
            {
                "check": "finishing",
                "rank": o["rank"],
                "provenanceKept": o["provenanceKept"],
                "width": o["width"],
                "height": o["height"],
            }
            for o in outputs
        ],
        _ms(t0),
        output_key=written[0] if written else None,
    )

    top = candidates[0]
    color_ok = bool(color_rows) and color_rows[0]["verdict"] == "PASS"
    decision_status: Literal["SUCCEEDED", "NEEDS_REVIEW"] = (
        "SUCCEEDED" if top.verdict == "PASS" and color_ok else "NEEDS_REVIEW"
    )
    extra = {
        "photoshoot": {
            "shotType": spec.shot_type,
            "geometry": geometry,
            "detailPass": detail_info,
            "colorCorrection": color_rows,
            "ranking": [
                {"candidate": c.index, "score": round(c.score, 3), "verdict": c.verdict}
                for c in candidates
            ],
            "versions": {"color": COLOR_VERSION, "finish": FINISH_VERSION},
        }
    }
    qc = _qc_json(
        outcome,
        deps,
        versions,
        prepared,
        top.results,
        None if decision_status == "SUCCEEDED" else "NEEDS_REVIEW",
        outputs,
        extra,
    )
    return _finish_job(
        job,
        deps,
        Finish(
            decision_status,
            None,
            qc,
            written,
            provider=final.route.provider,
            provider_model=final.route.model,
            traces=steps.rows,
            trace_common=_common(job, deps, outcome, prepared, spec),
        ),
        written,
    )


def _common(
    job: Job, deps: AiDeps, outcome: RouterOutcome, prepared: list[PreparedRef], spec: ShotInput
) -> dict[str, Any]:
    return {
        "routerConfigVersion": outcome.config_version,
        "qcConfigVersion": deps.qc.version,
        "workerVersion": deps.worker_version,
        "inputHashes": [r.sha256 for r in prepared],
        "structuredInput": {
            "capability": SHOT_CAPABILITY,
            "shotType": spec.shot_type,
            "garment": spec.garment.model_dump(by_alias=True),
            "measurements": spec.measurements,
            "modelSize": spec.model_size,
            "modelHeightCm": spec.model_height_cm,
            "brand": spec.brand.model_dump(by_alias=True),
            "colorTarget": spec.color_target,
            "regenerate": spec.regenerate.reason if spec.regenerate else None,
            "refs": [
                {"mediaId": r.media_id, "role": r.role, "photoRole": r.photo_role}
                for r in spec.refs
            ],
        },
        "queueMs": job.queue_ms,
        "experimentKey": outcome.experiment_key,
    }


# ---------- IDENTITY_PACK_CREATE ----------

# A request to look like someone real is refused (docs/08 §1.2; CLAUDE.md prohibitions).
_LIKENESS = re.compile(
    r"شبیه|مثل|بازیگر|خواننده|سلبریتی|مشهور|معروف|look(s)? like|resembl|celebrit|actor|actress|"
    r"singer|famous|lookalike",
    re.IGNORECASE,
)
# Q182: six fixed angles, one request each; the first image is the reference of the others.
# identity_pack_create@3 (owner request 2026-12-20): relaxed catalogue poses, a warm expression.
PACK_POSES = (
    "Full-length front view from head to shoes, standing relaxed with the weight on one leg, "
    "one hand casually in a pocket, a warm natural smile",
    "Full-length three-quarter view from the left, body turned 45 degrees, one hand resting "
    "lightly on the hip, a soft smile",
    "Full-length three-quarter view from the right, body turned 45 degrees, caught mid-step, "
    "arms moving naturally, a relaxed look",
    "Half-body front view, from the head to the hips, relaxed shoulders, a friendly confident "
    "smile",
    "Full-length back view, standing relaxed, the back of the head and body visible",
    "Close-up of the face, head and shoulders, front view, a warm natural smile",
)
_PACK_QC_CHECKS = ("output_valid", "safety")


def handle_identity_pack(job: Job, deps: AiDeps) -> str:
    try:
        spec = PackInput.model_validate(job.input)
    except ValidationError:
        return _fail(job, deps, "JOB_INPUT_INVALID", {})
    if spec.text and _LIKENESS.search(spec.text):
        return _fail(job, deps, "CONTENT_REFUSED", {"input": {"reason": "LIKENESS_REQUEST"}})

    steps = _Steps(deps.repo.trace_count(job))
    router = deps.router_for()
    person = describe_person(spec.description)
    user_ref = job_key_hash(job.id)
    qc_in = QcInput(garment=None, person=None, structured={}, mode="studio")
    first: bytes | None = None
    made: list[bytes] = []
    last_outcome: RouterOutcome | None = None
    versions: dict[str, str] = {}

    def evaluate(result: Any, route: Route) -> Evaluation:
        ev = deps.qc.evaluate(qc_in, result.images)
        kept = [r for r in ev.results if r.check in _PACK_QC_CHECKS]
        return Evaluation(decide(kept, "studio"), kept, ev.chosen, ev.candidates)

    for i in range(spec.count):
        pose = PACK_POSES[i % len(PACK_POSES)]
        refs: tuple[RefImage, ...] = (
            (RefImage(first, "image/png", "PERSONA"),) if first is not None else ()
        )

        def request(
            route: Route, refs: tuple[RefImage, ...] = refs, pose: str = pose
        ) -> GenerationRequest:
            text, version = deps.prompts.render(
                PACK_CAPABILITY,
                route.model,
                {
                    "roles": ["model"] if refs else [],
                    "person": person,
                    "pose": pose,
                    "styling": MODEL_STYLING[spec.description.gender],
                    # The merchant's free text (240 chars), after the likeness check above.
                    "notes": spec.text,
                },
            )
            versions[route.key] = version
            return GenerationRequest(
                prompt=text, images=refs, user_ref=user_ref, aspect_ratio="2:3"
            )

        outcome = router.run(
            PACK_CAPABILITY,
            request,
            personal_images=False,
            job_key=f"{job.id}:{i}",
            evaluate=evaluate,
        )
        for attempt in outcome.attempts:
            metrics.adapter_call(attempt, deps.fake)
        steps.router(outcome, versions, deps.fake)
        last_outcome = outcome
        final: Attempt | None = outcome.final
        if (
            outcome.succeeded
            and final
            and final.result
            and isinstance(final.evaluation, Evaluation)
        ):
            image = final.result.images[final.evaluation.chosen or 0]
            made.append(image)
            if first is None:
                first = image
        elif first is None:
            break  # without the first image there is no identity to repeat

    if last_outcome is None:  # count >= 6: the loop always runs
        return _fail(job, deps, "JOB_INPUT_INVALID", {})
    if len(made) < 6:
        qc = _qc_json(last_outcome, deps, versions, [], [], None, [], {"pack": {"made": len(made)}})
        code = _error_code(last_outcome) if not last_outcome.succeeded else "QC_FAILED"
        return _finish_job(
            job,
            deps,
            Finish(
                "FAILED",
                code,
                qc,
                [],
                traces=steps.rows,
                trace_common=_pack_common(job, deps, last_outcome, spec),
            ),
            [],
        )

    t0 = time.monotonic()
    written: list[str] = []
    outputs: list[dict[str, Any]] = []
    for rank, data in enumerate(made):
        with Image.open(io.BytesIO(data)) as src:
            src.load()
            done = finish(
                src.convert("RGB"), data, aspect_ratio="2:3", width=1024, grain_level=0, seed=rank
            )
        key = f"shops/{job.shop_id}/jobs/{job.id}/a{job.attempts}-{rank}.jpg"
        deps.storage.put(key, done.data, "image/jpeg")
        written.append(key)
        outputs.append(
            {
                "key": key,
                "width": done.width,
                "height": done.height,
                "bytes": len(done.data),
                "sha256": hashlib.sha256(done.data).hexdigest(),
                "contentType": "image/jpeg",
                "provenanceKept": done.provenance_kept,
                "rank": rank,
            }
        )
    steps.local(
        "finishing",
        FINISH_VERSION,
        [
            {"check": "finishing", "rank": o["rank"], "provenanceKept": o["provenanceKept"]}
            for o in outputs
        ],
        _ms(t0),
        output_key=written[0],
    )
    final = last_outcome.final
    qc = _qc_json(
        last_outcome, deps, versions, [], [], None, outputs, {"pack": {"made": len(made)}}
    )
    return _finish_job(
        job,
        deps,
        Finish(
            "SUCCEEDED",
            None,
            qc,
            written,
            provider=final.route.provider if final else None,
            provider_model=final.route.model if final else None,
            traces=steps.rows,
            trace_common=_pack_common(job, deps, last_outcome, spec),
        ),
        written,
    )


# ---------- STUDIO_MODEL_CREATE (M1.7 ب «ساخت مدل اختصاصی») ----------

MODEL_CAPABILITY = "model_create"


class ModelCreateInput(_In):
    """Same shape as modelCreateJobInputSchema in @stylist/contracts."""

    persona_id: str = Field(alias="personaId", min_length=1, max_length=64)
    description: PersonaDescription
    text: str | None = Field(default=None, max_length=240)
    # «پوشش سر» (owner request 2026-12-08).
    headwear: Headwear | None = None


def handle_model_create(job: Job, deps: AiDeps) -> str:
    """One full-length image of a fictional model: the shop persona's face and body from now on."""
    try:
        spec = ModelCreateInput.model_validate(job.input)
    except ValidationError:
        return _fail(job, deps, "JOB_INPUT_INVALID", {})
    if spec.text and _LIKENESS.search(spec.text):
        return _fail(job, deps, "CONTENT_REFUSED", {"input": {"reason": "LIKENESS_REQUEST"}})

    steps = _Steps(deps.repo.trace_count(job))
    qc_in = QcInput(garment=None, person=None, structured={}, mode="studio")
    versions: dict[str, str] = {}
    person = describe_person(spec.description)
    # model_create@4: a natural pose and expression, varied across the shop's models.
    look = model_look(spec.description.gender, spec.persona_id)

    def evaluate(result: Any, route: Route) -> Evaluation:
        ev = deps.qc.evaluate(qc_in, result.images)
        kept = [r for r in ev.results if r.check in _PACK_QC_CHECKS]
        return Evaluation(decide(kept, "studio"), kept, ev.chosen, ev.candidates)

    def request(route: Route) -> GenerationRequest:
        text, version = deps.prompts.render(
            MODEL_CAPABILITY,
            route.model,
            {
                "person": person,
                "model_height_cm": spec.description.height_cm,
                # The merchant's free text (240 chars), after the likeness check above.
                "notes": spec.text,
                "details": None,
                "headwear": HEADWEAR_WORDS[spec.headwear] if spec.headwear else None,
                "pose": look.pose,
                "expression": look.expression,
                "styling": look.styling,
                "face": look.face,
            },
        )
        versions[route.key] = version
        return GenerationRequest(
            prompt=text, images=(), user_ref=job_key_hash(job.id), aspect_ratio="2:3"
        )

    outcome = deps.router_for().run(
        MODEL_CAPABILITY, request, personal_images=False, job_key=job.id, evaluate=evaluate
    )
    for attempt in outcome.attempts:
        metrics.adapter_call(attempt, deps.fake)
    steps.router(outcome, versions, deps.fake)
    final = outcome.final
    common = {
        "routerConfigVersion": outcome.config_version,
        "qcConfigVersion": deps.qc.version,
        "workerVersion": deps.worker_version,
        "inputHashes": [],
        "structuredInput": {
            "capability": MODEL_CAPABILITY,
            "personaId": spec.persona_id,
            "description": spec.description.model_dump(by_alias=True),
            "hasText": bool(spec.text),
        },
        "queueMs": job.queue_ms,
        "experimentKey": outcome.experiment_key,
    }
    if not (
        outcome.succeeded and final and final.result and isinstance(final.evaluation, Evaluation)
    ):
        qc = _qc_json(outcome, deps, versions, [], [], None, [], {})
        return _finish_job(
            job,
            deps,
            Finish("FAILED", _error_code(outcome), qc, [], traces=steps.rows, trace_common=common),
            [],
        )
    data = final.result.images[final.evaluation.chosen or 0]
    t0 = time.monotonic()
    with Image.open(io.BytesIO(data)) as src:
        src.load()
        done = finish(
            src.convert("RGB"), data, aspect_ratio="2:3", width=1024, grain_level=0, seed=0
        )
    key = f"shops/{job.shop_id}/jobs/{job.id}/a{job.attempts}-0.jpg"
    deps.storage.put(key, done.data, "image/jpeg")
    output = {
        "key": key,
        "width": done.width,
        "height": done.height,
        "bytes": len(done.data),
        "sha256": hashlib.sha256(done.data).hexdigest(),
        "contentType": "image/jpeg",
        "provenanceKept": done.provenance_kept,
        "rank": 0,
    }
    steps.local(
        "finishing",
        FINISH_VERSION,
        [{"check": "finishing", "rank": 0, "provenanceKept": done.provenance_kept}],
        _ms(t0),
        output_key=key,
    )
    status = final.evaluation.decision.status or "SUCCEEDED"
    qc = _qc_json(
        outcome,
        deps,
        versions,
        [],
        final.evaluation.results,
        final.evaluation.decision.label,
        [output],
        {},
    )
    return _finish_job(
        job,
        deps,
        Finish(
            status,
            None,
            qc,
            [key],
            provider=final.route.provider,
            provider_model=final.route.model,
            traces=steps.rows,
            trace_common=common,
        ),
        [key],
    )


def _pack_common(job: Job, deps: AiDeps, outcome: RouterOutcome, spec: PackInput) -> dict[str, Any]:
    return {
        "routerConfigVersion": outcome.config_version,
        "qcConfigVersion": deps.qc.version,
        "workerVersion": deps.worker_version,
        "inputHashes": [],
        "structuredInput": {
            "capability": PACK_CAPABILITY,
            "packId": spec.pack_id,
            "description": spec.description.model_dump(by_alias=True),
            "count": spec.count,
            # the free text is not stored in the trace (it was only checked, never sent)
            "hasText": bool(spec.text),
        },
        "queueMs": job.queue_ms,
        "experimentKey": outcome.experiment_key,
    }
