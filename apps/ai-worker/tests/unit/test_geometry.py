"""M3.2 (ADR 0030): the geometry plan of a try-on — where the hem falls on the shopper's height —
its parity with the TS mirror, and the consumer try-on prompt that carries it."""

import json
from pathlib import Path

import pytest

from ai_worker.ai.geometry import GEOMETRY_VERSION, hem_plan, leg_opening_phrase, sleeve_plan
from ai_worker.ai.photo_finish import geometry_phrase
from ai_worker.prompts import Prompts

FIXTURE = Path(__file__).parent.parent / "fixtures" / "hem_plan_parity.json"


def test_parity_fixture_matches_the_plan() -> None:
    data = json.loads(FIXTURE.read_text())
    assert data["version"] == GEOMETRY_VERSION
    for case in data["cases"]:
        plan = hem_plan(case["kind"], case["measurements"], case["heightCm"])
        got = (
            None
            if plan is None
            else {"hemCm": plan.hem_cm, "share": plan.share, "landmark": plan.landmark}
        )
        assert got == case["plan"], case


@pytest.mark.parametrize(
    ("kind", "m", "h", "landmark"),
    [
        ("TOP", {"length": 70}, 172, "UPPER_THIGH"),  # a shirt ends below the hip
        ("ONE_PIECE", {"length": 105}, 170, "BELOW_KNEE"),
        ("BOTTOM", {"inseam": 78}, 172, "ANKLE"),
        ("BOTTOM", {"length": 45}, 165, "MID_THIGH"),  # shorts by waist-to-hem length
    ],
)
def test_landmarks(kind: str, m: dict[str, float], h: int, landmark: str) -> None:
    plan = hem_plan(kind, m, h)
    assert plan is not None and plan.landmark == landmark


def test_taller_person_same_garment_hem_rises() -> None:
    short = hem_plan("ONE_PIECE", {"length": 110}, 155)
    tall = hem_plan("ONE_PIECE", {"length": 110}, 185)
    assert short is not None and tall is not None
    assert tall.hem_cm > short.hem_cm and tall.share > short.share


def test_no_plan_without_height_or_length() -> None:
    assert hem_plan("TOP", {"length": 70}, None) is None
    assert hem_plan("TOP", {}, 170) is None
    assert hem_plan("ACCESSORY", {"length": 30}, 170) is None
    assert hem_plan(None, {"length": 70}, 170) is None
    # The studio's phrase is built on the same plan.
    assert "upper thigh" in (geometry_phrase("TOP", {"length": 70}, 172) or "")


BASE = {
    "roles": ["person", "garment"],
    "category": "women.dresses",
    "length_class": "MIDI",
    "fit": None,
    "leg_shape": None,
    "details": None,
    "sleeve_phrase": None,
    "leg_phrase": None,
}


def test_consumer_tryon_prompt_places_the_hem() -> None:
    plan = hem_plan("ONE_PIECE", {"length": 105}, 170)
    assert plan is not None
    text, version = Prompts().render(
        "consumer_tryon",
        "m",
        {
            **BASE,
            "length_cm": 105,
            "model_height_cm": 170,
            "inseam_cm": None,
            "hem_phrase": plan.phrase,
        },
    )
    assert version == "consumer_tryon/default@3"
    assert "Garment total length 105 cm on a 170 cm person." in text
    assert "The hem must fall just below the knee of the person" in text
    assert "Do not change the person's face, body shape or skin tone." in text


def test_consumer_tryon_prompt_without_height_has_no_geometry() -> None:
    text, _ = Prompts().render(
        "consumer_tryon",
        "m",
        {**BASE, "length_cm": 105, "model_height_cm": None, "inseam_cm": None, "hem_phrase": None},
    )
    assert "The hem must fall" not in text and "Garment total length" not in text


def test_job_input_carries_kind_and_inseam() -> None:
    from ai_worker.ai.request import AiJobInput

    spec = AiJobInput.model_validate(
        {
            "refs": [{"mediaId": "m1", "role": "PERSON"}, {"mediaId": "m2", "role": "GARMENT"}],
            "structured": {
                "category": "bottom.trousers",
                "lengthCm": 104,
                "modelHeightCm": 168,
                "garmentKind": "BOTTOM",
                "inseamCm": 76,
            },
            "tryon": {"productId": "p", "lengthFromMeasurements": True, "size": "38"},
        }
    )
    s = spec.structured
    plan = hem_plan(
        s.garment_kind, {"length": s.length_cm, "inseam": s.inseam_cm}, s.model_height_cm
    )
    assert plan is not None and plan.landmark == "ANKLE"


def test_sleeve_parity_and_ends() -> None:
    data = json.loads(FIXTURE.read_text())
    for case in data["sleeves"]:
        plan = sleeve_plan(case["kind"], case["sleeveCm"], case["heightCm"])
        got = None if plan is None else {"ratio": plan.ratio, "end": plan.end}
        assert got == case["plan"], case
    elbow = sleeve_plan("TOP", 30, 170)
    wrist = sleeve_plan("TOP", 58, 170)
    assert elbow is not None and elbow.end == "ELBOW"
    assert wrist is not None and wrist.end == "WRIST"
    assert leg_opening_phrase("BOTTOM", 21) == "the leg opening is 42 cm around"
    assert leg_opening_phrase("TOP", 21) is None


def test_consumer_tryon_prompt_has_sleeve_and_leg() -> None:
    text, _ = Prompts().render(
        "consumer_tryon",
        "m",
        {
            **BASE,
            "length_cm": 104,
            "model_height_cm": 168,
            "inseam_cm": 76,
            "hem_phrase": "at the ankle",
            "sleeve_phrase": None,
            "leg_phrase": "the leg opening is 42 cm around",
        },
    )
    assert "(inseam 76 cm)" in text
    assert "Keep the leg width: the leg opening is 42 cm around." in text
    assert "Draw a sleeve" not in text
