"""ADR 0063: the person in the shop's garment photo is cut off before it is sent, and without a
person reference the garment colour alone decides."""

import io
from typing import Any

import numpy as np
import pytest
from PIL import Image

from ai_worker.ai.garment_ref import GARMENT_CROP_VERSION, without_head
from ai_worker.ai.request import AiJobInput, build_request_for, prepare_refs, qc_input
from ai_worker.prompts import Prompts
from ai_worker.qc import QualityControl, load_qc_config
from ai_worker.qc.backends import Face
from ai_worker.router.types import Route

ROUTE = Route(
    provider="apinex", protocol="openai_images", model="grok-imagine-2", compose_refs=True
)


def photo(color: tuple[int, int, int] = (40, 90, 160), seed: int = 1) -> bytes:
    noise = np.random.default_rng(seed).integers(-12, 12, (900, 600, 3))
    arr = np.clip(np.array(color) + noise, 0, 255).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, "PNG")
    return buf.getvalue()


def face(y: float = 40, h: float = 100) -> Face:
    return Face((250, y, 80, h), np.zeros((5, 2)), 0.9)


def test_the_photo_is_cut_at_the_chin() -> None:
    image = Image.open(io.BytesIO(photo()))
    cut = without_head(image, "top.shirt", lambda _: face())
    assert cut is not None
    assert Image.open(io.BytesIO(cut)).size == (600, 900 - 137)


@pytest.mark.parametrize(
    ("category", "found"),
    [
        ("top.shirt", None),  # a flat photo, or a face out of the frame
        ("acc.scarf", face()),  # the head is the product
        ("top.shirt", face(y=500)),  # would cut more than half
    ],
)
def test_the_photo_is_kept_whole(category: str, found: Face | None) -> None:
    assert without_head(Image.open(io.BytesIO(photo())), category, lambda _: found) is None


def build(capability: str, find_face: Any) -> tuple[Any, str]:
    spec = AiJobInput.model_validate(
        {"refs": [{"mediaId": "g", "role": "GARMENT"}], "structured": {"category": "top.shirt"}}
    )
    refs = prepare_refs([("GARMENT", photo())], load_qc_config().input)
    versions: dict[str, str] = {}
    req = build_request_for(
        capability,
        Prompts(),
        refs,
        spec,
        user_ref=None,
        versions=versions,
        find_face=find_face,
    )(ROUTE)
    return req, versions[ROUTE.key]


def test_only_the_dress_tool_sends_the_cut_photo_and_the_trace_says_so() -> None:
    req, version = build("garment_on_model", lambda _: face())
    assert req.images[0].mime == "image/jpeg" and version.endswith(GARMENT_CROP_VERSION)
    assert build("garment_on_model", None)[0].images[0].mime == "image/png"
    req, version = build("product_shot", lambda _: face())
    assert req.images[0].mime == "image/png" and GARMENT_CROP_VERSION not in version


class _Faces:
    available = True

    def largest_face(self, image: Image.Image) -> Face:
        return face()


def test_without_a_person_a_borderline_colour_is_a_fail() -> None:
    refs = prepare_refs([("GARMENT", photo())], load_qc_config().input)
    spec = AiJobInput.model_validate(
        {"refs": [{"mediaId": "g", "role": "GARMENT"}], "structured": {"category": "top.shirt"}}
    )
    qc = QualityControl(load_qc_config(), {"color_delta_e": _Faces()})  # type: ignore[dict-item]
    dress = qc_input(refs, spec.structured, "studio", "garment_on_model")
    other = qc_input(refs, spec.structured, "studio", "garment_extract")
    assert dress.color_alone and not other.color_alone
    near, off = photo(seed=2), photo((40, 120, 170))
    assert qc.evaluate(other, (off,)).decision.verdict == "BORDERLINE"
    assert qc.evaluate(dress, (off,)).hard_fail
    # The best candidate is chosen whatever its place.
    ev = qc.evaluate(dress, (off, near))
    assert ev.decision.verdict == "PASS" and ev.chosen == 1
