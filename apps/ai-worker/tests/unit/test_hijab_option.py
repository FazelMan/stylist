"""«پوشش سر» and «فقط تصاویر با حجاب» (owner request 2026-12-08): the prompts of the people tools
add the chosen head covering; without the variable nothing changes."""

import pytest

from ai_worker.ai.request import (
    HEADWEAR_WORDS,
    MODEL_POSES,
    AiJobInput,
    PersonaDescription,
    describe_person,
    model_look,
)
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
    "LOOSE_SHAWL",
    "BANDANA",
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
    # «شال رها» (2026-12-20): a loose shawl with the front hair showing, never sold as full cover.
    assert "fully covered" not in HEADWEAR_WORDS["LOOSE_SHAWL"]
    assert "front of her hair" in HEADWEAR_WORDS["LOOSE_SHAWL"]
    # «بندانا» (2026-12-20): tied at the nape, the neck visible: partial, never full cover.
    assert "fully covered" not in HEADWEAR_WORDS["BANDANA"]
    assert "knot at the nape" in HEADWEAR_WORDS["BANDANA"]


def test_bandana_is_a_hair_choice_of_a_new_model() -> None:
    d = PersonaDescription.model_validate(
        {
            "gender": "FEMALE",
            "ageBand": "26_35",
            "heightCm": 168,
            "bodyShape": "AVERAGE",
            "skinTone": "MEDIUM",
            "hair": "BANDANA",
        }
    )
    assert "bandana-style headscarf tied at the nape" in describe_person(d)


def test_model_look_varies_across_models_and_stays_on_retries() -> None:
    looks = {model_look("FEMALE", f"persona{i}") for i in range(40)}
    assert {look.pose for look in looks} == set(MODEL_POSES["FEMALE"])
    assert len({look.expression for look in looks}) == 3
    assert model_look("FEMALE", "p1") == model_look("FEMALE", "p1")
    man = model_look("MALE", "p1")
    assert man.pose in MODEL_POSES["MALE"]
    assert "makeup" not in man.styling


@pytest.mark.parametrize("capability", ["garment_on_model", "restyle"])
@pytest.mark.parametrize("headwear", ["SCARF", "HEADBAND", "CAP"])
def test_headwear_only_when_asked(capability: str, headwear: str) -> None:
    prompts = Prompts()
    words = HEADWEAR_WORDS[headwear]
    on, version = prompts.render(capability, "grok-imagine-2", {**BASE, "headwear": words})
    off, _ = prompts.render(capability, "grok-imagine-2", {**BASE, "headwear": None})
    old, _ = prompts.render(capability, "grok-imagine-2", BASE)
    assert words in on
    assert words not in off
    assert off == old
    assert version in ("garment_on_model/default@10", "restyle/default@3")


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


def test_the_models_own_head_covering_stays_when_none_is_chosen() -> None:
    """@9 (ADR 0084): @8 took the shawl off both shawl models of the EvalRun."""
    base = {**BASE, "roles": ["model", "garment"]}
    kept, _ = Prompts().render("garment_on_model", "x", {**base, "headwear": None})
    assert "wears on the head" in kept and "keep it" in kept
    chosen, _ = Prompts().render("garment_on_model", "x", {**base, "headwear": "A red cap."})
    assert "A red cap." in chosen and "wears on the head" not in chosen
