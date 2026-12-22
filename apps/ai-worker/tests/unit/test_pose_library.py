"""The pose library and catalogue styling (owner request 2026-12-20, ADR 0078)."""

from typing import get_args

from ai_worker.ai.request import (
    POSE_WORDS,
    StudioPose,
    complement_for,
    model_look,
)
from ai_worker.prompts import Prompts

# STUDIO_POSES in packages/contracts/src/jobs.ts, in the same order.
CONTRACT_POSES = (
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
)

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
    "headwear": None,
}


def test_every_pose_has_words_and_none_is_stiff() -> None:
    assert tuple(get_args(StudioPose)) == CONTRACT_POSES
    assert set(POSE_WORDS) == set(CONTRACT_POSES)
    for words in POSE_WORDS.values():
        assert "standing straight" not in words
        # docs/08: no sitting pose that hides or reshapes the garment.
        assert "sitting" not in words and "seated" not in words


def test_complement_by_garment_kind_and_category() -> None:
    assert "jeans" in (complement_for("TOP", None) or "")
    assert "top" in (complement_for("BOTTOM", None) or "")
    assert "underneath" in (complement_for(None, "outer.jacket") or "")
    assert complement_for(None, None) is None
    assert complement_for("ACCESSORY", None) is None


def test_garment_on_model_takes_the_pose_and_the_styling() -> None:
    prompts = Prompts()
    pose = POSE_WORDS["HAND_ON_HIP"]
    styled, version = prompts.render(
        "garment_on_model",
        "grok-imagine-2",
        {**BASE, "pose": pose, "complement": complement_for("TOP", None)},
    )
    assert version == "garment_on_model/default@10"
    assert pose in styled
    assert "standing naturally and facing the camera" not in styled
    assert "Style the rest of the outfit like a fashion catalogue" in styled
    assert "never covered by the hands" in styled
    plain, _ = prompts.render("garment_on_model", "grok-imagine-2", BASE)
    assert "standing naturally and facing the camera" in plain
    assert "add only plain, simple pieces" in plain
    half, _ = prompts.render(
        "garment_on_model", "grok-imagine-2", {**BASE, "pose": POSE_WORDS["HALF_BODY_SMILE"]}
    )
    assert "half-body from the head to the mid-thigh" in half
    assert "from head to shoes" not in half


def test_a_chosen_pose_wins_over_the_pose_of_the_person_photo() -> None:
    """@9 copied the pose of the person image (EvalRun studio-beta28, case d4)."""
    prompts = Prompts()
    pose = POSE_WORDS["THREE_QUARTER"]
    base = {**BASE, "roles": ["person", "garment"]}
    posed, _ = prompts.render("garment_on_model", "nano-banana-3", {**base, "pose": pose})
    assert f"Photograph them in this pose: {pose}." in posed
    assert "not from Image 1" in posed
    assert posed.index("this pose") < posed.index("take only the garment itself")
    unposed, _ = prompts.render("garment_on_model", "nano-banana-3", base)
    assert "in this pose" not in unposed
    garment_only = {**BASE, "roles": ["garment"], "pose": pose}
    alone, _ = prompts.render("garment_on_model", "nano-banana-3", garment_only)
    assert "in this pose" not in alone and pose in alone


def test_new_models_get_distinct_faces() -> None:
    faces = {model_look("FEMALE", f"persona{i}").face for i in range(60)}
    assert len(faces) >= 6
    text, version = Prompts().render(
        "model_create",
        "nano-banana-3",
        {
            "person": "a woman around thirty",
            "model_height_cm": 168,
            "notes": None,
            "details": None,
            "face": model_look("FEMALE", "p1").face,
        },
    )
    assert version == "model_create/default@5"
    assert "Face: " in text
