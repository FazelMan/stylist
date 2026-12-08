"""«پوشش سر» and «فقط تصاویر با حجاب» (owner request 2026-12-08): the prompts of the people tools
add the chosen head covering; without the variable nothing changes."""

import pytest

from ai_worker.ai.request import HEADWEAR_WORDS, AiJobInput
from ai_worker.prompts import Prompts

BASE = {
    "roles": ["model", "garment"],
    "category": "top.hoodie",
    "length_class": None,
    "fit": None,
    "leg_shape": None,
    "length_cm": None,
    "model_height_cm": None,
    "details": None,
    "person": None,
    "background": None,
    "background_changed": False,
    "pose": None,
    "scene": None,
    "extract_style": None,
}
CONTRACT_HEADWEAR = {
    "SCARF",
    "SHAWL",
    "SPORTS_HIJAB",
    "TURBAN",
    "HEADBAND",
    "HAIRBAND",
    "CAP",
    "BEANIE",
    "BUCKET_HAT",
}


def test_every_headwear_has_words() -> None:
    assert set(HEADWEAR_WORDS) == CONTRACT_HEADWEAR
    for key in ("SCARF", "SHAWL", "SPORTS_HIJAB", "TURBAN"):
        assert "fully covered" in HEADWEAR_WORDS[key]


@pytest.mark.parametrize("capability", ["garment_on_model", "restyle"])
@pytest.mark.parametrize("headwear", ["SCARF", "HEADBAND", "CAP"])
def test_headwear_only_when_asked(capability: str, headwear: str) -> None:
    prompts = Prompts()
    words = HEADWEAR_WORDS[headwear]
    on, version = prompts.render(capability, "free/nano-banana-2", {**BASE, "headwear": words})
    off, _ = prompts.render(capability, "free/nano-banana-2", {**BASE, "headwear": None})
    old, _ = prompts.render(capability, "free/nano-banana-2", BASE)
    assert words in on
    assert words not in off
    assert off == old
    assert version in ("garment_on_model/default@4", "restyle/default@2")


def test_restyle_keeps_hair_without_headwear() -> None:
    off, _ = Prompts().render("restyle", "x", {**BASE, "headwear": None})
    assert "skin tone or hair" in off


def test_model_create_headwear() -> None:
    prompts = Prompts()
    v = {"person": "a woman", "model_height_cm": 165, "notes": None, "details": None}
    words = HEADWEAR_WORDS["SPORTS_HIJAB"]
    assert words in prompts.render("model_create", "x", {**v, "headwear": words})[0]
    assert "hijab" not in prompts.render("model_create", "x", {**v, "headwear": None})[0]


def test_job_input_accepts_headwear() -> None:
    base = {
        "refs": [{"mediaId": "m1", "role": "GARMENT"}],
        "structured": {"category": "top.hoodie"},
    }
    assert AiJobInput.model_validate({**base, "headwear": "TURBAN"}).headwear == "TURBAN"
    assert AiJobInput.model_validate(base).headwear is None
    with pytest.raises(ValueError):
        AiJobInput.model_validate({**base, "headwear": "HELMET"})
