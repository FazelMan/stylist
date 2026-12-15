"""QC after generation (docs/03 §4). Independent of the job queue: tools/benchmark uses it too.

`QualityControl.evaluate()` runs every applicable check on each candidate image, keeps the best
one and applies the decision table of docs/03 §4."""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Literal

from PIL import Image

from ai_worker.qc.backends import Face
from ai_worker.qc.checks import (
    Check,
    Mode,
    QcInput,
    QcOutput,
    QcResult,
    ScoreBackend,
    build_checks,
    missing_hard_backends,
)
from ai_worker.qc.config import QcConfig, load_qc_config

__all__ = [
    "Decision",
    "Evaluation",
    "QcConfig",
    "QcInput",
    "QcOutput",
    "QcResult",
    "QualityControl",
    "decide",
    "load_qc_config",
]

FinalVerdict = Literal["PASS", "BORDERLINE", "FAIL"]
# Shown on a try-on result whose soft checks were borderline (docs/03 §4).
LABEL_DETAILS_MAY_DIFFER = "DETAILS_MAY_DIFFER"


@dataclass(frozen=True)
class Decision:
    verdict: FinalVerdict
    # Job status when this output is delivered (no retry needed).
    status: Literal["SUCCEEDED", "NEEDS_REVIEW"] | None
    hard_fail: bool
    # The NSFW check failed: CONTENT_BLOCKED instead of QC_FAILED.
    blocked: bool = False
    label: str | None = None


def decide(results: list[QcResult], mode: Mode) -> Decision:
    """docs/03 §4 decision table. SKIPPED results do not count."""
    counted = [r for r in results if r.verdict != "SKIPPED"]
    hard_fail = any(r.severity == "hard" and r.verdict == "FAIL" for r in counted)
    if hard_fail:
        blocked = any(r.check == "safety" and r.verdict == "FAIL" for r in counted)
        return Decision("FAIL", None, hard_fail=True, blocked=blocked)
    # Soft FAIL is treated like borderline: it never blocks alone (soft signal).
    borderline = any(r.verdict in ("BORDERLINE", "FAIL") for r in counted)
    if not borderline:
        return Decision("PASS", "SUCCEEDED", hard_fail=False)
    if mode == "studio":
        return Decision("BORDERLINE", "NEEDS_REVIEW", hard_fail=False)
    return Decision("BORDERLINE", "SUCCEEDED", hard_fail=False, label=LABEL_DETAILS_MAY_DIFFER)


@dataclass
class Evaluation:
    """QC of one Router attempt: the chosen candidate and its results."""

    decision: Decision
    results: list[QcResult]
    chosen: int | None
    candidates: list[list[QcResult]] = field(default_factory=list)

    @property
    def hard_fail(self) -> bool:
        return self.decision.hard_fail

    def as_json(self) -> list[dict[str, Any]]:
        return [r.as_json() for r in self.results]


_RANK = {"PASS": 0, "BORDERLINE": 1, "FAIL": 2}


def _delta_e(results: list[QcResult]) -> float:
    return next(
        (r.score for r in results if r.check == "color_delta_e" and r.score is not None), 0.0
    )


class QualityControl:
    def __init__(self, config: QcConfig, backends: dict[str, ScoreBackend] | None = None) -> None:
        self.config = config
        self.checks: list[Check] = build_checks(config, backends)
        # The face detector, when its model files are present (ai/garment_ref.py uses it too).
        self.find_face: Callable[[Image.Image], Face | None] | None = getattr(
            (backends or {}).get("face_preservation"), "largest_face", None
        )

    @property
    def version(self) -> str:
        return self.config.version

    def missing_hard_backends(self) -> list[str]:
        return missing_hard_backends(self.checks)

    def run(self, qc_in: QcInput, out: QcOutput) -> list[QcResult]:
        return [check.run(qc_in, out) for check in self.checks if check.applies(qc_in)]

    def evaluate(self, qc_in: QcInput, images: tuple[bytes, ...]) -> Evaluation:
        if not images:
            fail = QcResult("output_valid", "hard", "FAIL", detail="no image")
            return Evaluation(decide([fail], qc_in.mode), [fail], None)
        per_image = [self.run(qc_in, QcOutput.from_bytes(img)) for img in images]
        decisions = [decide(results, qc_in.mode) for results in per_image]
        # The best verdict; between equal ones, the garment colour closest to the reference.
        best = min(
            range(len(images)), key=lambda i: (_RANK[decisions[i].verdict], _delta_e(per_image[i]))
        )
        return Evaluation(decisions[best], per_image[best], best, per_image)
