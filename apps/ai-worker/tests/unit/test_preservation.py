"""Regression cases for try-on changes outside the selected garment."""

import numpy as np
import pytest
from PIL import Image

from ai_worker.qc import QcInput, load_qc_config
from ai_worker.qc.backends import Face
from ai_worker.qc.preservation import preservation_checks

LIMITS = load_qc_config().checks.face_preservation


def locate(_: Image.Image) -> Face:
    return Face((50, 10, 20, 20), np.array([[56, 17], [64, 17], [60, 21], [57, 26], [63, 26]]), 1.0)


@pytest.mark.parametrize(
    ("category", "area", "fail"),
    [
        ("top.shirt", (0, 36, 120, 90), False),
        ("bottom.trousers", (0, 90, 120, 150), False),
        ("top.shirt", (0, 93, 120, 150), True),
        ("bottom.trousers", (0, 36, 120, 90), True),
        ("bottom.trousers", (0, 146, 120, 180), True),
    ],
)
def test_preserve_other_clothes(category: str, area: tuple[int, int, int, int], fail: bool) -> None:
    original = Image.new("RGB", (120, 180), "black")
    result = original.copy()
    result.paste("white", area)
    source = QcInput(
        None, person=original, scene=original, mode="tryon", structured={"category": category}
    )
    portrait, context = preservation_checks(source, result, locate, LIMITS)
    assert portrait.verdict == "PASS"
    assert (context.verdict == "FAIL") is fail


def test_layer_checks_previous_outfit_but_original_face() -> None:
    original = Image.new("RGB", (120, 180), "black")
    current = original.copy()
    current.paste("white", (0, 90, 120, 180))
    source = QcInput(
        None, person=original, scene=current, mode="tryon", structured={"category": "top.shirt"}
    )
    result = current.copy()
    result.paste("white", (0, 0, 120, 32))
    portrait, context = preservation_checks(source, result, locate, LIMITS)
    assert portrait.verdict == "FAIL" and context.verdict == "PASS"


def test_half_body_does_not_assume_visible_shoes() -> None:
    image = Image.new("RGB", (120, 90), "gray")
    source = QcInput(
        None, person=image, scene=image, mode="tryon", structured={"category": "top.shirt"}
    )
    portrait, context = preservation_checks(source, image, locate, LIMITS)
    assert portrait.verdict == "PASS" and context.verdict == "SKIPPED"


@pytest.mark.parametrize("category", ["top.shirt", "bottom.trousers"])
@pytest.mark.parametrize("noise", [0, 1])
def test_reject_unchanged_layer(category: str, noise: int) -> None:
    original = Image.new("RGB", (120, 180), "black")
    scene = Image.new("RGB", original.size, (90, 90, 90))
    source = QcInput(
        scene.copy(), person=original, scene=scene, mode="tryon", structured={"category": category}
    )
    result = Image.new("RGB", original.size, (90 + noise,) * 3)
    result.paste("white", (0, 0, 14, 180))  # Background changes do not count.
    _, change, _ = preservation_checks(source, result, locate, LIMITS)
    assert change.verdict == "FAIL" and change.check == "garment_change"
    area = (0, 36, 120, 90) if category.startswith("top") else (0, 90, 120, 150)
    result.paste("white", area)
    _, change, _ = preservation_checks(source, result, locate, LIMITS)
    assert change.verdict == "PASS"
