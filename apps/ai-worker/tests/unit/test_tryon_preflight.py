import numpy as np
import pytest
from PIL import Image

from ai_worker.ai.garment_ref import catalog_description
from ai_worker.ai.photo_check import verdict
from ai_worker.ai.tryon_retry import TryonRetry
from ai_worker.qc import Decision, Evaluation
from ai_worker.qc.backends import Face
from ai_worker.qc.checks import QcResult
from ai_worker.qc.portrait import portrait_problem
from ai_worker.router import GenerationRequest, GenerationResult, Route

POINTS = np.array([[30, 30], [70, 30], [50, 50], [30, 75], [70, 75]])
FACE = Face((0, 0, 100, 100), POINTS, 1)


@pytest.mark.parametrize(
    ("level", "reason"), [(0, "FACE_LIGHT"), (255, "FACE_LIGHT"), (120, "FACE_BLUR")]
)
def test_unusable_portrait(level: int, reason: str) -> None:
    assert portrait_problem(Image.new("L", (100, 100), level), FACE) == reason


def test_retake_guidance() -> None:
    image = Image.fromarray(np.random.default_rng(42).integers(50, 200, (100, 100), dtype=np.uint8))
    assert portrait_problem(image, FACE) is None
    assert portrait_problem(image, Face((0, 0, 38, 47), POINTS, 1)) == "FACE_SMALL"
    points = POINTS.copy()
    points[2, 0] = 88
    assert portrait_problem(image, Face(FACE.box, points, 1)) == "NOT_FACING"


def test_invalid_person_count() -> None:
    for people in (-1, True):
        assert verdict(dict(people=people, framing="FULL_BODY", facing="FRONT", age_group="ADULT"))


def test_only_allowed_product_details_are_rendered() -> None:
    assert (
        catalog_description(
            {
                "closure": "BUTTON",
                "neckline": "V",
                "pockets": "OTHER",
                "pattern": "invent text",
                "unknown": "LOGO",
            }
        )
        == "neckline v, closure button"
    )
    assert catalog_description(None) == ""


@pytest.mark.parametrize("blocked", [True, False])
def test_retry_rebuilds_original_without_sharing_output(blocked: bool) -> None:
    route = Route(provider="apinex", model="test")
    versions = {route.key: "base"}
    ev = Evaluation(
        Decision("FAIL", None, True, blocked), [QcResult("face_preservation", "hard", "FAIL")], 0
    )
    retry = TryonRetry(
        lambda route: GenerationRequest(prompt="original"), lambda result, route: ev, versions
    )
    assert retry.request(route).prompt == "original"
    retry.evaluate(GenerationResult(images=(b"previous",)), route)
    req = retry.request(route)
    assert ("exact eyes" in req.prompt) is not blocked
    assert ("repair@1" in versions[route.key]) is not blocked
    assert not req.images
