"""What an AI job sends and what its output is checked against, as pure functions: input
validation, image preparation, the per-route request and the QC input. Used by the worker
(`handle_ai_job`) and by tools/benchmark, so both run the same code (ADR 0014)."""

import hashlib
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from ai_worker.ai.collage import COLLAGE_VERSION, collage_preamble, compose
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


class Structured(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    category: str
    length_class: str | None = Field(default=None, alias="lengthClass")
    fit: str | None = None
    leg_shape: str | None = Field(default=None, alias="legShape")
    length_cm: float | None = Field(default=None, alias="lengthCm")
    model_height_cm: int | None = Field(default=None, alias="modelHeightCm")


class AiJobInput(BaseModel):
    """Same shape as aiJobInputSchema in @stylist/contracts."""

    model_config = ConfigDict(extra="forbid")
    refs: list[Ref] = Field(min_length=1, max_length=6)
    structured: Structured
    details: str | None = Field(default=None, max_length=500)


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


def qc_input(refs: Sequence[PreparedRef], structured: Structured, mode: Mode) -> QcInput:
    garment = next((r.prepared.image for r in refs if r.role == "GARMENT"), None)
    person = next((r.prepared.image for r in refs if r.role in ("PERSON", "PERSONA")), None)
    return QcInput(
        garment=garment,
        person=person if mode == "tryon" else None,
        structured=structured.model_dump(by_alias=True),
        mode=mode,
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
) -> Callable[[Route], GenerationRequest]:
    """The request for each route (prompts are versioned per model family, docs/03 §3.1). The
    prompt version of each route is written to `versions[route.key]`."""
    images = tuple(RefImage(r.prepared.data, r.prepared.mime, r.role) for r in refs)
    roles = [ROLE_WORDS[r.role] for r in refs]
    s = spec.structured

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
                "details": spec.details,
            },
        )
        sent = images
        if route.compose_refs and len(images) > 1:
            sent = (compose(images),)
            text = collage_preamble(len(images)) + text
            version = f"{version}+{COLLAGE_VERSION}"
        if versions is not None:
            versions[route.key] = version
        return GenerationRequest(prompt=text, images=sent, user_ref=user_ref, seed=seed)

    return request_for
