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


class Ease(BaseModel):
    """ADR 0079: how the worn size sits at one body key (ease = garment - body, cm)."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    key: Literal["chest", "waist", "hip"]
    label: Literal["TIGHT", "FIT", "LOOSE"]
    diff_cm: int = Field(alias="diffCm", ge=-100, le=200)


class WornFit(BaseModel):
    """ADR 0079: same shape as structuredInputSchema.wornFit in @stylist/contracts."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    size: str = Field(min_length=1, max_length=12)
    model_size: Literal["XS", "S", "M", "L", "XL", "2XL", "3XL"] = Field(alias="modelSize")
    step: int | None = Field(default=None, ge=-10, le=10)
    ease: list[Ease] = Field(default_factory=list, max_length=3)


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
    # ADR 0079: the size the model wears and how it sits on the model's body (studio DRESS).
    worn_fit: WornFit | None = Field(default=None, alias="wornFit")


Headwear = Literal[
    "SCARF",
    "SHAWL",
    "SPORTS_HIJAB",
    "TURBAN",
    "LOOSE_SHAWL",
    "BANDANA",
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
    # «شال رها» (2026-12-20): partial, never used where only full cover is allowed.
    "LOOSE_SHAWL": (
        "If the model is a woman, a light, softly draped plain shawl rests loosely over the back "
        "of her head, the front of her hair parted and visible, the ends falling over the "
        "shoulders; it does not hide the garment."
    ),
    # «بندانا» (2026-12-20): the brand catalogue's own style, partial (the neck shows).
    "BANDANA": (
        "If the model is a woman, she wears a soft plain black headscarf in the bandana style: "
        "it covers her hair and the tops of her ears, a hint of the hairline at the forehead, "
        "and is tied in a neat knot at the nape of her neck with the short ends falling behind; "
        "her neck is visible; it does not hide the garment."
    ),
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
    hair: Literal[
        "BANDANA", "COVERED", "LOOSE_SHAWL", "LONG_WAVY", "LONG_STRAIGHT", "SHOULDER", "SHORT"
    ]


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
    "LOOSE_SHAWL": "a light shawl draped loosely over her head, the front of her hair visible",
    "BANDANA": "her hair covered by a black bandana-style headscarf tied at the nape of her neck",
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


# ---------- The look of a new fictional model (owner request 2026-12-20) ----------
# The owner's reference catalogues (2026-12-20): relaxed natural poses (a hand in a pocket or on
# the hip, a step), a warm expression, groomed styling and soft flattering light, never the stiff
# front-facing ID-photo pose of model_create@3.
MODEL_POSES: dict[str, tuple[str, ...]] = {
    "FEMALE": (
        "standing relaxed with her weight on one leg, one hand casually in the front pocket of "
        "her jeans and the other arm loose, the body turned slightly to the side and the face "
        "to the camera",
        "standing with one hand resting lightly on her hip and the other arm relaxed, a slight "
        "angle to the camera, soft shoulders",
        "caught mid-step walking towards the camera, arms moving naturally, an easy posture",
        "standing at a gentle three-quarter angle, one hand lightly raised to the collar of her "
        "top, the other arm relaxed",
        "standing relaxed, both thumbs hooked in the front pockets, one knee slightly bent",
    ),
    "MALE": (
        "standing relaxed with both hands in his trouser pockets, his weight on one leg",
        "standing at a slight angle, one hand in a pocket and the other arm relaxed",
        "caught mid-step walking towards the camera, arms moving naturally, an easy posture",
        "standing relaxed with his arms loosely crossed, shoulders down",
    ),
}
MODEL_EXPRESSIONS: tuple[str, ...] = (
    "a warm, natural closed-mouth smile and friendly eyes",
    "a soft, confident smile showing a little of the teeth",
    "a calm, approachable look with a hint of a smile",
)
# Fitted, plain clothes the studio can later replace, styled like a catalogue shoot.
MODEL_STYLING: dict[str, str] = {
    "FEMALE": (
        "soft natural makeup with groomed brows and a rosy lip tint, small gold earrings and a "
        "fine gold chain necklace, a fitted cream ribbed long-sleeve top with straight light-blue "
        "jeans and clean white sneakers"
    ),
    "MALE": (
        "neatly styled short hair, a well-groomed light stubble, a fitted plain white crew-neck "
        "t-shirt with straight dark navy chinos and clean white sneakers"
    ),
}


# model_create@5 (2026-12-20): new models from words alone came out with one face (EvalRun
# model-look-v4): each one now gets distinct facial features, picked like the pose.
MODEL_FACES: dict[str, tuple[str, ...]] = {
    "FEMALE": (
        "an oval face, almond-shaped hazel eyes, softly arched brows and a straight nose",
        "a heart-shaped face, large dark-brown eyes, full brows and a small upturned nose",
        "a round face with full cheeks, warm brown eyes and a wide, friendly smile",
        "a long face with high cheekbones, light-brown eyes and a slim, defined nose",
        "a soft square jaw, green-grey eyes, straight thick brows and full lips",
        "a diamond-shaped face, honey-coloured eyes and a light dusting of freckles",
        "a gentle oval face, deep-set dark eyes, a softly rounded nose and dimples",
        "a broad face with strong cheekbones, black eyes and a natural strong nose",
    ),
    "MALE": (
        "a strong square jaw, dark-brown eyes and a neatly trimmed short beard",
        "an oval face, clean-shaven, light-brown eyes and defined cheekbones",
        "a long face, hazel eyes, thick brows and light stubble",
        "a round friendly face, warm brown eyes and a short full beard",
        "an angular face, green-grey eyes, a straight nose and light stubble",
        "a broad face, black eyes, a natural strong nose and a groomed moustache with stubble",
    ),
}


@dataclass(frozen=True)
class ModelLook:
    pose: str
    expression: str
    styling: str
    face: str = ""


def model_look(gender: Literal["FEMALE", "MALE"], key: str) -> ModelLook:
    """A pose and an expression picked from the key (the persona id): varied across models, the
    same on every retry of one model."""
    digest = hashlib.sha256(key.encode()).digest()
    n = int.from_bytes(digest[:8], "big")
    poses = MODEL_POSES[gender]
    faces = MODEL_FACES[gender]
    return ModelLook(
        poses[n % len(poses)],
        MODEL_EXPRESSIONS[(n // len(poses)) % len(MODEL_EXPRESSIONS)],
        MODEL_STYLING[gender],
        faces[int.from_bytes(digest[8:16], "big") % len(faces)],
    )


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


# The pose library (STUDIO_POSES in @stylist/contracts; owner request 2026-12-20, ADR 0078): ideas
# from the owner's reference catalogues, standing or walking, the garment never hidden (docs/08).
POSE_WORDS = {
    "FRONT": "standing relaxed and facing the camera, the weight on one leg, arms loose",
    "THREE_QUARTER": (
        "standing with the body turned three-quarters to the camera, the face towards the lens"
    ),
    "SIDE": "standing in side profile, the face turned slightly towards the camera",
    "BACK": (
        "seen from behind, the back of the garment fully visible, the head turned slightly to "
        "one side"
    ),
    "OVER_SHOULDER": (
        "a back three-quarter view, looking back over the shoulder at the camera with a smile"
    ),
    "WALKING": "walking towards the camera, a natural stride, arms moving easily",
    "WALKING_SIDE": "walking across the frame in side view, mid-stride, the garment moving",
    "MID_TURN": "caught mid-turn, the body twisting lightly, the garment moving naturally",
    "HAND_ON_HIP": "one hand resting lightly on the hip, the other arm relaxed, a slight angle",
    "HANDS_ON_HIPS": "both hands on the hips, a confident upright stance",
    "ONE_HAND_POCKET": "one hand casually in a trouser pocket, the other arm loose",
    "HANDS_IN_POCKETS": "both hands in the trouser pockets, shoulders relaxed",
    "THUMBS_IN_POCKETS": "both thumbs hooked in the front pockets, one knee slightly bent",
    "HAND_TO_COLLAR": "one hand lightly raised to the collar, the other arm relaxed",
    "HAND_NEAR_FACE": (
        "one hand lightly touching the side of the head, the elbow out, the garment front clear"
    ),
    "ADJUST_CUFF": "adjusting one sleeve cuff with the other hand at waist height",
    "HANDS_CLASPED": "hands loosely clasped low in front, a calm, gentle stance",
    "OPEN_JACKET": "both hands holding the open front edges of the jacket, showing the lining",
    "CROSSED_ANKLES": "standing with the ankles crossed, a relaxed, playful stance",
    "WIDE_STANCE": "a strong stance with the feet apart, shoulders back, a confident look",
    "LEAN_WALL": (
        "leaning one shoulder lightly against a plain light wall, the legs crossed at the ankles"
    ),
    "KNEE_BENT": "the weight on one leg, the other knee bent forward, a casual stance",
    "LAUGHING": "a candid moment, laughing naturally and glancing slightly away",
    "LOOK_AWAY": "looking away to the side, a calm editorial expression",
    "HALF_BODY_SMILE": "a half-body view from the head to the mid-thigh, a warm smile",
}
StudioPose = Literal[
    "FRONT",
    "THREE_QUARTER",
    "SIDE",
    "BACK",
    "OVER_SHOULDER",
    "WALKING",
    "WALKING_SIDE",
    "MID_TURN",
    "HAND_ON_HIP",
    "HANDS_ON_HIPS",
    "ONE_HAND_POCKET",
    "HANDS_IN_POCKETS",
    "THUMBS_IN_POCKETS",
    "HAND_TO_COLLAR",
    "HAND_NEAR_FACE",
    "ADJUST_CUFF",
    "HANDS_CLASPED",
    "OPEN_JACKET",
    "CROSSED_ANKLES",
    "WIDE_STANCE",
    "LEAN_WALL",
    "KNEE_BENT",
    "LAUGHING",
    "LOOK_AWAY",
    "HALF_BODY_SMILE",
]
# garment_on_model@7 (owner request 2026-12-20, ADR 0078): the rest of the outfit styled like the
# reference catalogues, by garment kind, plain enough never to compete with the product.
COMPLEMENT_WORDS = {
    "TOP": "straight jeans or plain tailored trousers in a shade that suits the garment, and "
    "clean white sneakers",
    "BOTTOM": "a fitted plain top in cream, white or black that suits the garment, neatly tucked "
    "in, and clean white sneakers",
    "OUTERWEAR": "a fitted plain ribbed top underneath in cream or white, straight jeans or plain "
    "trousers, and clean white sneakers",
    "ONE_PIECE": "clean white sneakers or simple flat shoes",
    "FULL_SET": "clean white sneakers or simple flat shoes",
}
_KIND_OF_PREFIX = {
    "top": "TOP",
    "bottom": "BOTTOM",
    "outer": "OUTERWEAR",
    "one": "ONE_PIECE",
    "dress": "ONE_PIECE",
    "set": "FULL_SET",
}


def complement_for(kind: str | None, category: str | None) -> str | None:
    """The catalogue styling of the pieces the garment does not cover (None: plain pieces)."""
    if kind is None and category:
        kind = _KIND_OF_PREFIX.get(category.split(".", 1)[0])
    return COMPLEMENT_WORDS.get(kind) if kind else None


_BODY_WORDS = {"chest": "the chest", "waist": "the waist", "hip": "the hips"}


def _sizes(n: int) -> str:
    return "one size" if n == 1 else f"{n} sizes"


def fit_phrase(fit: WornFit | None) -> str | None:
    """ADR 0079 «پوشاندن بر اساس سایز تن مدل»: how the worn size sits on the model's body, from
    the size steps and the ease (garment - body circumference) of each key. The garment adapts to
    the body, never the body to the garment."""
    if fit is None:
        return None
    if fit.step is None or fit.step == 0:
        relation = "the size that suits the model's body"
    elif fit.step > 0:
        relation = f"{_sizes(fit.step)} larger than the model's own size {fit.model_size}"
    else:
        relation = f"{_sizes(-fit.step)} smaller than the model's own size {fit.model_size}"
    parts: list[str] = []
    for e in fit.ease:
        where = _BODY_WORDS[e.key]
        if e.label == "LOOSE":
            parts.append(
                f"loose at {where}, about {e.diff_cm} cm of room around the body, the fabric "
                "falling away from it in soft folds"
            )
        elif e.label == "TIGHT":
            parts.append(
                f"close-fitting at {where}, the fabric lying flat against the body with light "
                "tension creases"
            )
        else:
            parts.append(f"a natural fit at {where}, as the garment is cut")
    text = f"The model wears size {fit.size} of this garment, {relation}"
    if parts:
        text += ": " + "; ".join(parts)
    return (
        text + ". The garment adapts to the model's body; never change the body, its proportions "
        "or its shape to fit the garment."
    )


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
    pose: StudioPose | None = None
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
    refs: Sequence[tuple[RefRole, bytes]], limits: InputThresholds, *, any_photo: bool = False
) -> list[PreparedRef]:
    """Prepares each reference in order. Raises InputQualityLow before any provider call.
    `any_photo`: the studio tools take the merchant's photo as it is (ADR 0085)."""
    out: list[PreparedRef] = []
    for role, raw in refs:
        prepare = prepare_person_image if role in ("PERSON", "PERSONA") else prepare_garment_image
        out.append(
            PreparedRef(
                role, prepare(raw, limits, any_photo=any_photo), hashlib.sha256(raw).hexdigest()
            )
        )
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
                "complement": complement_for(s.garment_kind, s.category),
                # ADR 0079: the worn size on the model's body (studio DRESS only).
                "fit_phrase": fit_phrase(s.worn_fit),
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
