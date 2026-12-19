"""What an AI job sends and what its output is checked against, as pure functions: input
validation, image preparation, the per-route request and the QC input. Used by the worker
(`handle_ai_job`) and by tools/benchmark, so both run the same code (ADR 0014)."""

import hashlib
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from ai_worker.ai.collage import (
    COLLAGE_VERSION,
    TRYON_LAYOUT_VERSION,
    TRYON_PREAMBLE,
    collage_preamble,
    compose,
    tryon_board,
)
from ai_worker.ai.garment_ref import (
    GARMENT_CROP_VERSION,
    FaceFinder,
    catalog_description,
    without_head,
)
from ai_worker.ai.geometry import hem_plan, leg_opening_phrase, sleeve_plan
from ai_worker.preprocess import PreparedImage, prepare_garment_image, prepare_person_image
from ai_worker.prompts import Prompts
from ai_worker.qc import QcInput
from ai_worker.qc.config import InputThresholds
from ai_worker.router import GenerationRequest, RefImage, Route
from ai_worker.router.types import RefRole

Mode = Literal["studio", "tryon"]

ROLE_WORDS: dict[str, str] = {
    "PERSON": "person",
    "PERSONA": "model",
    "GARMENT": "garment",
    "DETAIL": "garment detail close-up",
}


class Ref(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    media_id: str = Field(alias="mediaId", min_length=1, max_length=64)
    role: RefRole
    garment_shop_id: str | None = Field(
        default=None, alias="garmentShopId", min_length=1, max_length=64
    )


class Structured(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    category: str
    garment_details: dict[str, str] | None = Field(default=None, alias="garmentDetails")
    length_class: str | None = Field(default=None, alias="lengthClass")
    fit: str | None = None
    leg_shape: str | None = Field(default=None, alias="legShape")
    length_cm: float | None = Field(default=None, alias="lengthCm")
    model_height_cm: int | None = Field(default=None, alias="modelHeightCm")
    # M3.2 (ADR 0030): the garment kind and inseam give the geometry plan of a try-on.
    garment_kind: str | None = Field(default=None, alias="garmentKind")
    inseam_cm: float | None = Field(default=None, alias="inseamCm")
    sleeve_cm: float | None = Field(default=None, alias="sleeveCm")
    leg_opening_cm: float | None = Field(default=None, alias="legOpeningCm")


Headwear = Literal[
    "SCARF",
    "SHAWL",
    "SPORTS_HIJAB",
    "TURBAN",
    "HEADBAND",
    "HAIRBAND",
    "CAP",
    "BEANIE",
    "BUCKET_HAT",
]

_COVER = (
    "If the model is a woman, her hair and neck are fully covered by {}; "
    "it does not hide the garment."
)
# HEADWEAR in @stylist/contracts (owner request 2026-12-08): the sentence each choice adds.
HEADWEAR_WORDS: dict[str, str] = {
    "SCARF": _COVER.format("a plain headscarf that suits the outfit"),
    "SHAWL": _COVER.format("a softly draped long shawl that suits the outfit"),
    "SPORTS_HIJAB": _COVER.format("a fitted sports hijab"),
    "TURBAN": _COVER.format("a fashionable turban-style head wrap with a matching neck cover"),
    "HEADBAND": "The model wears a simple wide fabric headband that suits the outfit.",
    "HAIRBAND": "The model wears a simple hairband (alice band) that suits the outfit.",
    "CAP": "The model wears a plain baseball cap that suits the outfit.",
    "BEANIE": "The model wears a plain knitted beanie that suits the outfit.",
    "BUCKET_HAT": "The model wears a plain bucket hat that suits the outfit.",
}


class PersonaDescription(BaseModel):
    """Same shape as personaDescriptionSchema in @stylist/contracts (codes only)."""

    model_config = ConfigDict(populate_by_name=True, extra="ignore")
    gender: Literal["FEMALE", "MALE"]
    age_band: Literal["18_25", "26_35", "36_45", "46_60"] = Field(alias="ageBand")
    height_cm: int = Field(alias="heightCm", ge=150, le=200)
    body_shape: Literal["SLIM", "AVERAGE", "ATHLETIC", "CURVY", "PLUS"] = Field(alias="bodyShape")
    skin_tone: Literal["LIGHT", "MEDIUM", "OLIVE", "TAN", "DARK"] = Field(alias="skinTone")
    hair: Literal["LONG_STRAIGHT", "LONG_WAVY", "SHOULDER", "SHORT", "COVERED"]


_PERSON_WORDS = {
    "FEMALE": "woman",
    "MALE": "man",
    "18_25": "in her or his early twenties",
    "26_35": "around thirty",
    "36_45": "around forty",
    "46_60": "in her or his fifties",
    "SLIM": "slim build",
    "AVERAGE": "average build",
    "ATHLETIC": "athletic build",
    "CURVY": "curvy build",
    "PLUS": "plus-size build",
    "LIGHT": "light skin",
    "MEDIUM": "medium skin",
    "OLIVE": "olive skin",
    "TAN": "tan skin",
    "DARK": "dark skin",
    "LONG_STRAIGHT": "long straight hair",
    "LONG_WAVY": "long wavy hair",
    "SHOULDER": "shoulder-length hair",
    "SHORT": "short hair",
    "COVERED": "hair covered by a plain headscarf",
}


def describe_person(d: PersonaDescription) -> str:
    gender = _PERSON_WORDS[d.gender]
    age = _PERSON_WORDS[d.age_band].replace("her or his", "her" if d.gender == "FEMALE" else "his")
    parts = [
        f"a {gender} {age}",
        f"{d.height_cm} cm tall",
        _PERSON_WORDS[d.body_shape],
        _PERSON_WORDS[d.skin_tone],
        _PERSON_WORDS[d.hair],
    ]
    return ", ".join(parts)


class Background(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["WHITE", "GRAY", "BRAND"]
    hex: str = Field(pattern=r"^#[0-9A-F]{6}$")


BACKGROUND_WORDS = {
    "WHITE": "a plain pure white studio background",
    "GRAY": "a plain light grey studio background",
}


def describe_background(b: Background | None) -> str:
    if b is None:
        return BACKGROUND_WORDS["GRAY"]
    return BACKGROUND_WORDS.get(b.kind) or f"a plain studio background in the colour {b.hex}"


# A studio "details" text naming a famous or real person is refused (CLAUDE.md prohibitions). The
# word list is narrower than the persona one: «مثل»/«شبیه» are common in garment notes.
CELEBRITY_DETAILS = re.compile(
    r"بازیگر|خواننده|سلبریتی|مشهور|معروف|celebrit|actor|actress|singer|famous|lookalike",
    re.IGNORECASE,
)


POSE_WORDS = {
    "FRONT": "standing, facing the camera",
    "THREE_QUARTER": "standing, body turned three-quarters to the camera",
    "SIDE": "standing, side profile",
    "WALKING": "walking towards the camera, natural stride",
}
SCENE_WORDS = {
    "STREET": "a quiet city street with blurred buildings",
    "CAFE": "a bright modern cafe interior, softly blurred",
    "NATURE": "an outdoor park with soft greenery, softly blurred",
    "LOFT": "a minimal loft studio with large windows",
    "BOUTIQUE": "a clean minimal clothing boutique interior",
}


class Edit(BaseModel):
    """M2.5 (ADR 0024): same shape as studioEditSchema in @stylist/contracts (codes only)."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    pose: Literal["FRONT", "THREE_QUARTER", "SIDE", "WALKING"] | None = None
    scene: Literal["STREET", "CAFE", "NATURE", "LOFT", "BOUTIQUE"] | None = None
    extract_style: Literal["GHOST", "FLAT"] | None = Field(default=None, alias="extractStyle")


TryonLayer = Literal["BOTTOM", "INNER", "TOP", "OUTER"]


class LayeredStep(BaseModel):
    """M3.4 (ADR 0032): same shape as layeredStepSchema in @stylist/contracts."""

    model_config = ConfigDict(extra="forbid")
    garment: int = Field(ge=0, le=2)
    layer: TryonLayer
    structured: Structured


class StartFrom(BaseModel):
    """M3.4: the stored step of an earlier job of the same session (the locked pieces)."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    job_id: str = Field(alias="jobId", min_length=1, max_length=64)
    step: int = Field(ge=1, le=2)
    key: str = Field(min_length=1, max_length=200)


class AiJobInput(BaseModel):
    """Same shape as aiJobInputSchema in @stylist/contracts."""

    model_config = ConfigDict(extra="forbid")
    refs: list[Ref] = Field(min_length=1, max_length=6)
    structured: Structured
    details: str | None = Field(default=None, max_length=500)
    # M1.7 ب: the model to show when the persona has no image, the product shot background, and
    # the studio's own bookkeeping (not used here).
    persona: PersonaDescription | None = None
    background: Background | None = None
    # M2.5: pose, scene or garment extraction style.
    edit: Edit | None = None
    studio: dict[str, Any] | None = None
    # M1.9: try-on bookkeeping (product, photo or persona); not used for the request.
    tryon: dict[str, Any] | None = None
    # Owner request 2026-12-08: «پوشش سر» (full covers for «فقط تصاویر با حجاب», or partial).
    headwear: Headwear | None = None
    # M3.4: a layered try-on (lowest layer first) and the locked start of a swap.
    layers: list[LayeredStep] | None = Field(default=None, min_length=2, max_length=3)
    start_from: StartFrom | None = Field(default=None, alias="startFrom")


@dataclass(frozen=True)
class PreparedRef:
    role: RefRole
    prepared: PreparedImage
    sha256: str  # of the original bytes (GenerationTrace.inputHashes)


def prepare_refs(
    refs: Sequence[tuple[RefRole, bytes]], limits: InputThresholds
) -> list[PreparedRef]:
    """Prepares each reference in order. Raises InputQualityLow before any provider call."""
    out: list[PreparedRef] = []
    for role, raw in refs:
        prepare = prepare_person_image if role in ("PERSON", "PERSONA") else prepare_garment_image
        out.append(PreparedRef(role, prepare(raw, limits), hashlib.sha256(raw).hexdigest()))
    return out


# M2.5: capabilities whose output keeps the person of a PERSONA image, so its face is checked.
FACE_CAPABILITIES = frozenset({"garment_on_model", "restyle", "consumer_tryon", "photoshoot_shot"})


def qc_input(
    refs: Sequence[PreparedRef],
    structured: Structured,
    mode: Mode,
    capability: str | None = None,
) -> QcInput:
    garments = [r.prepared.image for r in refs if r.role == "GARMENT"]
    person = next((r.prepared.image for r in refs if r.role in ("PERSON", "PERSONA")), None)
    # A rack holds several garments: no single garment to compare colours with.
    garment = garments[0] if len(garments) == 1 else None
    if capability == "restyle":
        # The model photo is also the garment reference (the garment is worn in it).
        garment = person
    # Try-on always; the studio when a model image is the reference (ADR 0024: brand persona).
    keeps_face = mode == "tryon" or (capability in FACE_CAPABILITIES)
    return QcInput(
        garment=garment,
        person=person if keeps_face else None,
        scene=person if mode == "tryon" else None,
        structured=structured.model_dump(by_alias=True),
        mode=mode,
        color_alone=capability == "garment_on_model" and person is None,
    )


def build_request_for(
    capability: str,
    prompts: Prompts,
    refs: Sequence[PreparedRef],
    spec: AiJobInput,
    *,
    user_ref: str | None,
    versions: dict[str, str] | None = None,
    seed: int | None = None,
    find_face: FaceFinder | None = None,
) -> Callable[[Route], GenerationRequest]:
    """The request for each route (prompts are versioned per model family, docs/03 §3.1). The
    prompt version of each route is written to `versions[route.key]`. With `find_face`, the person
    who wears the garment in the shop's photo is cut off above the chin (ai/garment_ref.py)."""
    sent_refs: list[RefImage] = []
    cropped = False
    for r in refs:
        cut = (
            without_head(r.prepared.image, spec.structured.category, find_face)
            if find_face
            and capability in {"garment_on_model", "consumer_tryon"}
            and r.role == "GARMENT"
            else None
        )
        cropped = cropped or cut is not None
        sent_refs.append(
            RefImage(cut, "image/jpeg", r.role)
            if cut is not None
            else RefImage(r.prepared.data, r.prepared.mime, r.role)
        )
    images = tuple(sent_refs)
    roles = [ROLE_WORDS[r.role] for r in refs]
    s = spec.structured
    plan = hem_plan(
        s.garment_kind, {"length": s.length_cm, "inseam": s.inseam_cm}, s.model_height_cm
    )

    sleeve = sleeve_plan(s.garment_kind, s.sleeve_cm, s.model_height_cm)
    leg = leg_opening_phrase(s.garment_kind, s.leg_opening_cm)

    def request_for(route: Route) -> GenerationRequest:
        text, version = prompts.render(
            capability,
            route.model,
            {
                "roles": roles,
                "category": s.category,
                "length_class": s.length_class,
                "fit": s.fit,
                "leg_shape": s.leg_shape,
                "length_cm": s.length_cm,
                "model_height_cm": s.model_height_cm,
                "inseam_cm": s.inseam_cm,
                # M3.2: where the hem falls on this person (None without height or length).
                "hem_phrase": plan.phrase if plan else None,
                "sleeve_phrase": sleeve.phrase if sleeve else None,
                "leg_phrase": leg,
                "details": spec.details,
                "catalog": catalog_description(s.garment_details),
                "person": describe_person(spec.persona) if spec.persona else None,
                "background": describe_background(spec.background),
                # M2.5 (ADR 0024)
                "background_changed": spec.background is not None,
                "pose": POSE_WORDS[spec.edit.pose] if spec.edit and spec.edit.pose else None,
                "scene": SCENE_WORDS[spec.edit.scene] if spec.edit and spec.edit.scene else None,
                "extract_style": spec.edit.extract_style if spec.edit else None,
                "headwear": HEADWEAR_WORDS[spec.headwear] if spec.headwear else None,
            },
        )
        sent = images
        if (
            capability == "consumer_tryon"
            and route.compose_refs
            and tuple(im.role for im in images) == ("PERSON", "GARMENT")
        ):
            sent = (tryon_board(images[0], images[1]),)
            text = TRYON_PREAMBLE + text
            version = f"{version}+{TRYON_LAYOUT_VERSION}"
        elif route.compose_refs and len(images) > 1:
            sent = (compose(images),)
            text = collage_preamble(len(images)) + text
            version = f"{version}+{COLLAGE_VERSION}"
        if cropped:
            version = f"{version}+{GARMENT_CROP_VERSION}"
        if versions is not None:
            versions[route.key] = version
        # Default aspect ratio 2:3: the «لباس روی مدل» output of the studio (phase file M1.7 ب).
        return GenerationRequest(prompt=text, images=sent, user_ref=user_ref, seed=seed)

    return request_for
