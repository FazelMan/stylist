"""Hem-position error benchmark (M3.2 item 5, ADR 0030).

A golden item is one try-on result annotated by hand (no licensed pose model, Decision Q36): the
pixel rows of the top of the head, the soles and the hem in the result image, plus the shopper's
height and the garment's real length. The error is the distance, in centimetres on that person,
between where the plan put the hem and where the image shows it.

Golden file: JSON Lines, one object per line:
  {"id": "...", "kind": "ONE_PIECE", "length": 105, "inseam": null, "heightCm": 170,
   "headY": 40, "feetY": 1560, "hemY": 1215, "routerVersion": "...", "promptVersion": "..."}
"""

from __future__ import annotations

import json
import statistics
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

from ai_worker.ai.geometry import GEOMETRY_VERSION, hem_plan


@dataclass(frozen=True)
class HemItem:
    id: str
    kind: str
    length: float | None
    inseam: float | None
    height_cm: float
    head_y: float
    feet_y: float
    hem_y: float
    router_version: str | None = None
    prompt_version: str | None = None


@dataclass(frozen=True)
class HemReport:
    geometry_version: str
    items: int
    skipped: int
    mean_abs_cm: float | None
    p90_abs_cm: float | None
    within_tolerance: float | None
    tolerance_cm: float
    errors: dict[str, float]
    # Prompt versions of the annotated results: a report mixes versions only if the set does.
    prompt_versions: tuple[str, ...] = ()


def parse(lines: Iterable[str]) -> list[HemItem]:
    out: list[HemItem] = []
    for raw in lines:
        if not raw.strip():
            continue
        d = json.loads(raw)
        out.append(
            HemItem(
                id=str(d["id"]),
                kind=str(d["kind"]),
                length=d.get("length"),
                inseam=d.get("inseam"),
                height_cm=float(d["heightCm"]),
                head_y=float(d["headY"]),
                feet_y=float(d["feetY"]),
                hem_y=float(d["hemY"]),
                router_version=d.get("routerVersion"),
                prompt_version=d.get("promptVersion"),
            )
        )
    return out


def hem_error_cm(item: HemItem) -> float | None:
    """Signed error (cm): positive = the image's hem is lower than planned (garment longer)."""
    plan = hem_plan(item.kind, {"length": item.length, "inseam": item.inseam}, item.height_cm)
    body_px = item.feet_y - item.head_y
    if plan is None or body_px <= 0:
        return None
    observed_cm = (item.feet_y - item.hem_y) / body_px * item.height_cm
    return round(plan.hem_cm - observed_cm, 1) + 0.0  # no "-0.0"


def run(items: list[HemItem], tolerance_cm: float = 3.0) -> HemReport:
    errors: dict[str, float] = {}
    for it in items:
        e = hem_error_cm(it)
        if e is not None:
            errors[it.id] = e
    absolute = sorted(abs(e) for e in errors.values())
    n = len(absolute)
    return HemReport(
        geometry_version=GEOMETRY_VERSION,
        items=n,
        skipped=len(items) - n,
        mean_abs_cm=round(statistics.fmean(absolute), 2) if n else None,
        p90_abs_cm=absolute[min(n - 1, int(0.9 * n))] if n else None,
        within_tolerance=round(sum(1 for e in absolute if e <= tolerance_cm) / n, 3) if n else None,
        tolerance_cm=tolerance_cm,
        errors=errors,
        prompt_versions=tuple(sorted({i.prompt_version for i in items if i.prompt_version})),
    )


def run_file(path: Path, tolerance_cm: float = 3.0) -> HemReport:
    return run(parse(path.read_text().splitlines()), tolerance_cm)
