"""ai_worker.ai.request: the request and QC input shared by the worker and tools/benchmark."""

import io

import pytest
from PIL import Image

from ai_worker.ai.request import (
    AiJobInput,
    PreparedRef,
    build_request_for,
    prepare_refs,
    qc_input,
)
from ai_worker.preprocess import InputQualityLow
from ai_worker.prompts import Prompts
from ai_worker.qc import load_qc_config
from ai_worker.router import Route

LIMITS = load_qc_config().input
ROUTE = Route(provider="openrouter", protocol="openrouter_images", model="google/gemini-x")


def png(
    color: tuple[int, int, int], size: tuple[int, int] = (800, 1200), noise: bool = True
) -> bytes:
    img = Image.new("RGB", size, (235, 235, 235))
    # A garment-like block with texture so it passes the blur threshold.
    block = Image.effect_noise((size[0] // 2, size[1] // 2), 60).convert("RGB") if noise else None
    if block is not None:
        tinted = Image.blend(block, Image.new("RGB", block.size, color), 0.7)
        img.paste(tinted, (size[0] // 4, size[1] // 4))
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


SPEC = AiJobInput.model_validate(
    {
        "refs": [
            {"mediaId": "p", "role": "PERSONA"},
            {"mediaId": "g", "role": "GARMENT"},
        ],
        "structured": {"category": "women.pants", "legShape": "WIDE", "lengthCm": 101},
        "details": "two pleats",
    }
)


def prepared() -> list[PreparedRef]:
    return prepare_refs([("PERSONA", png((90, 60, 40))), ("GARMENT", png((20, 40, 160)))], LIMITS)


def test_prepare_refs_keeps_order_and_hashes() -> None:
    refs = prepared()
    assert [r.role for r in refs] == ["PERSONA", "GARMENT"]
    assert all(len(r.sha256) == 64 for r in refs)


def test_prepare_refs_rejects_a_flat_garment() -> None:
    flat = png((20, 40, 160), noise=False)
    with pytest.raises(InputQualityLow):
        prepare_refs([("GARMENT", flat)], LIMITS)


def test_flat_person_photo_is_not_held_to_garment_thresholds() -> None:
    flat = png((20, 40, 160), noise=False)
    assert prepare_refs([("PERSONA", flat)], LIMITS)[0].role == "PERSONA"


def test_qc_input_uses_person_only_for_tryon() -> None:
    refs = prepared()
    studio = qc_input(refs, SPEC.structured, "studio")
    tryon = qc_input(refs, SPEC.structured, "tryon")
    assert studio.garment is not None and studio.person is None
    assert tryon.person is not None and tryon.mode == "tryon"
    assert studio.structured["legShape"] == "WIDE"


def test_request_builder_renders_the_versioned_prompt() -> None:
    versions: dict[str, str] = {}
    build = build_request_for(
        "garment_on_model", Prompts(), prepared(), SPEC, user_ref="u", versions=versions, seed=7
    )
    req = build(ROUTE)
    assert [i.role for i in req.images] == ["PERSONA", "GARMENT"]
    assert req.user_ref == "u" and req.seed == 7
    assert "two pleats" in req.prompt
    assert versions[ROUTE.key].startswith("garment_on_model/")


def test_request_builder_without_seed() -> None:
    build = build_request_for("garment_on_model", Prompts(), prepared(), SPEC, user_ref=None)
    assert build(ROUTE).seed is None
