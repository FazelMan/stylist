"""«پوشاندن بر اساس سایز تن مدل» (owner request 2026-12-21, ADR 0079)."""

from ai_worker.ai.geometry import hem_plan, sleeve_plan
from ai_worker.ai.request import Structured, WornFit, fit_phrase
from ai_worker.prompts import Prompts

BASE = {
    "roles": ["model", "garment"],
    "category": "top.tshirt",
    "length_class": None,
    "fit": None,
    "leg_shape": None,
    "length_cm": None,
    "model_height_cm": None,
    "details": None,
    "person": None,
    "headwear": None,
}


def _fit(step: int | None, *ease: tuple[str, str, int]) -> WornFit:
    return WornFit.model_validate(
        {
            "size": "L",
            "modelSize": "M",
            "step": step,
            "ease": [{"key": k, "label": label, "diffCm": d} for k, label, d in ease],
        }
    )


def test_structured_takes_the_contract_shape() -> None:
    s = Structured.model_validate(
        {
            "category": "top.tshirt",
            "garmentKind": "TOP",
            "lengthCm": 70,
            "modelHeightCm": 170,
            "wornFit": {
                "size": "L",
                "modelSize": "M",
                "step": 1,
                "ease": [{"key": "chest", "label": "LOOSE", "diffCm": 22}],
            },
        }
    )
    assert s.worn_fit is not None and s.worn_fit.ease[0].diff_cm == 22
    assert Structured.model_validate({"category": "top.tshirt"}).worn_fit is None


def test_a_larger_size_hangs_loose_and_a_smaller_one_sits_close() -> None:
    larger = fit_phrase(_fit(1, ("chest", "LOOSE", 22))) or ""
    assert "size L" in larger and "one size larger than the model's own size M" in larger
    assert "loose at the chest, about 22 cm of room" in larger
    smaller = fit_phrase(_fit(-2, ("waist", "TIGHT", -2), ("hip", "FIT", 6))) or ""
    assert "2 sizes smaller" in smaller
    assert "close-fitting at the waist" in smaller and "a natural fit at the hips" in smaller
    same = fit_phrase(_fit(0, ("chest", "FIT", 10))) or ""
    assert "the size that suits the model's body" in same
    # The garment adapts to the body; the model is never reshaped (CLAUDE.md, docs/08).
    for text in (larger, smaller, same):
        assert "never change the body" in text
    assert fit_phrase(None) is None


def test_prompt_uses_the_geometry_of_the_worn_size() -> None:
    plan = hem_plan("TOP", {"length": 70}, 170)
    sleeve = sleeve_plan("TOP", 60, 170)
    assert plan is not None and sleeve is not None
    text, version = Prompts().render(
        "garment_on_model",
        "grok-imagine-2",
        {
            **BASE,
            "hem_phrase": plan.phrase,
            "sleeve_phrase": sleeve.phrase,
            "fit_phrase": fit_phrase(_fit(1, ("chest", "LOOSE", 22))),
        },
    )
    assert version == "garment_on_model/default@10"
    assert f"On this model the hem falls {plan.phrase} and the garment has {sleeve.phrase}" in text
    assert "end at the same place on the body as in Image" not in text
    assert "The model wears size L of this garment" in text


def test_without_measurements_the_hem_follows_the_garment_image() -> None:
    text, _ = Prompts().render("garment_on_model", "grok-imagine-2", BASE)
    assert "end at the same place on the body as in Image 2" in text
    assert "The model wears size" not in text
    assert "On this model" not in text
