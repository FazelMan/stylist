"""Geometry plan of a try-on (M3.2, ADR 0030): where the garment's hem falls on a person of a
given height, from the garment's real length (or inseam). Pure and dependency-free; the TS
mirror is `packages/contracts/src/tryon-geometry.ts` and both are checked against one fixture
(`tests/fixtures/hem_plan_parity.json`).

Heights of body landmarks as a share of stature (standard adult proportions, ~7.5 heads).
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

GEOMETRY_VERSION = "hem-2026-12-08.1"

SHOULDER = 0.818
WAIST = 0.62
CROTCH = 0.47
# (share of height, code, phrase), from the top down.
LANDMARKS: tuple[tuple[float, str, str], ...] = (
    (0.66, "BELOW_BUST", "just below the bust"),
    (0.60, "WAIST", "at the waist"),
    (0.55, "HIGH_HIP", "at the high hip"),
    (0.50, "HIP", "at the hip"),
    (0.44, "UPPER_THIGH", "at the upper thigh"),
    (0.38, "MID_THIGH", "at mid-thigh"),
    (0.31, "ABOVE_KNEE", "just above the knee"),
    (0.27, "KNEE", "at the knee"),
    (0.21, "BELOW_KNEE", "just below the knee"),
    (0.15, "MID_CALF", "at mid-calf"),
    (0.07, "ABOVE_ANKLE", "just above the ankle"),
    (0.0, "ANKLE", "at the ankle"),
)
TOP_KINDS = frozenset({"TOP", "ONE_PIECE", "OUTERWEAR", "FULL_SET"})


@dataclass(frozen=True)
class HemPlan:
    """`hem_cm`: height of the hem above the floor; `share`: the same over the height."""

    hem_cm: float
    share: float
    landmark: str
    phrase: str


def hem_plan(
    garment_kind: str | None, measurements: Mapping[str, float | None], height_cm: float | None
) -> HemPlan | None:
    """Tops hang from the shoulder; bottoms from the crotch (inseam) or the waist (length).
    None without a height or the needed length."""
    if not garment_kind or not height_cm or height_cm <= 0:
        return None
    h = float(height_cm)
    length = measurements.get("length")
    inseam = measurements.get("inseam")
    if garment_kind in TOP_KINDS and length:
        hem = SHOULDER * h - float(length)
    elif garment_kind == "BOTTOM" and inseam:
        hem = CROTCH * h - float(inseam)
    elif garment_kind == "BOTTOM" and length:
        hem = WAIST * h - float(length)
    else:
        return None
    hem = max(0.0, hem)
    share = hem / h
    _, code, phrase = min(LANDMARKS, key=lambda lm: abs(lm[0] - share))
    return HemPlan(hem_cm=round(hem, 1), share=round(share, 4), landmark=code, phrase=phrase)


# Shoulder-to-wrist length as a share of stature (standard adult proportions).
ARM = 0.32
# (sleeve length over arm length, upper bound, code, phrase), from the shoulder down.
SLEEVE_ENDS: tuple[tuple[float, str, str], ...] = (
    (0.2, "CAP", "a cap sleeve just over the shoulder"),
    (0.45, "UPPER_ARM", "a sleeve ending on the upper arm"),
    (0.6, "ELBOW", "a sleeve ending at the elbow"),
    (0.85, "THREE_QUARTER", "a three-quarter sleeve ending on the forearm"),
    (1.08, "WRIST", "a sleeve ending at the wrist"),
    (float("inf"), "PAST_WRIST", "a sleeve reaching past the wrist onto the hand"),
)


@dataclass(frozen=True)
class SleevePlan:
    ratio: float
    end: str
    phrase: str


def sleeve_plan(
    garment_kind: str | None, sleeve_cm: float | None, height_cm: float | None
) -> SleevePlan | None:
    """Where a sleeve ends on this person's arm (sleeve length is measured from the shoulder)."""
    if garment_kind not in TOP_KINDS or not sleeve_cm or not height_cm or height_cm <= 0:
        return None
    ratio = float(sleeve_cm) / (ARM * float(height_cm))
    _, code, phrase = next(e for e in SLEEVE_ENDS if ratio < e[0])
    return SleevePlan(ratio=round(ratio, 4), end=code, phrase=phrase)


def leg_opening_phrase(garment_kind: str | None, leg_opening_flat_cm: float | None) -> str | None:
    """The leg opening width (flat times 2 = around the ankle), for trousers only."""
    if garment_kind != "BOTTOM" or not leg_opening_flat_cm:
        return None
    return f"the leg opening is {float(leg_opening_flat_cm) * 2:g} cm around"
