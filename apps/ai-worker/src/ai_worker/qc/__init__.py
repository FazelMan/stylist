"""QC after generation (docs/03 §4). Independent of the job queue: tools/benchmark uses it too.

`QualityControl.evaluate()` runs every applicable check on each candidate image, keeps the best
one and applies the decision table of docs/03 §4."""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Literal

from PIL import Image

from ai_worker.output import normalise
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
from ai_worker.qc.portrait import portrait_problem
from ai_worker.qc.preservation import preservation_checks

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

    @property
    def content_blocked(self) -> bool:
        return self.decision.blocked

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

    def tryon_problem(self, person: Image.Image | None) -> str | None:
        # A paid request must never leave the worker when identity cannot be checked.
        backend = next(c.backend for c in self.checks if c.name == "face_preservation")
        faces = getattr(backend, "faces", None)
        if faces is None or any(
            c.name == "safety" and not c.backend.available for c in self.checks
        ):
            return "QC_UNAVAILABLE"
        detected = faces(person) if person is not None else []
        if person is None or len(detected) != 1:
            return "ONE_FACE_REQUIRED"
        safety = next(c for c in self.checks if c.name == "safety")
        if safety.run(QcInput(garment=None, mode="tryon"), QcOutput(b"", person)).verdict != "PASS":
            return "CONTENT_BLOCKED"
        return portrait_problem(person, detected[0])

    @property
    def version(self) -> str:
        return self.config.version

    def missing_hard_backends(self) -> list[str]:
        return missing_hard_backends(self.checks)

    def run(self, qc_in: QcInput, out: QcOutput) -> list[QcResult]:
        results = [check.run(qc_in, out) for check in self.checks if check.applies(qc_in)]
        if (
            qc_in.mode == "tryon"
            and out.image is not None
            and self.find_face
            and any(r.check == "face_preservation" and r.verdict == "PASS" for r in results)
            and not decide(results, qc_in.mode).hard_fail
        ):
            results.extend(
                preservation_checks(
                    qc_in, out.image, self.find_face, self.config.checks.face_preservation
                )
            )
        return results

    def evaluate(self, qc_in: QcInput, images: tuple[bytes, ...]) -> Evaluation:
        if not images:
            fail = QcResult("output_valid", "hard", "FAIL", detail="no image")
            return Evaluation(decide([fail], qc_in.mode), [fail], None)
        per_image = [self.run(qc_in, QcOutput.from_bytes(img)) for img in images]
        # Provider bytes and the WebP the shopper actually sees must both pass.
        # Never rescue a rejected raw candidate by padding or upscaling it.
        if qc_in.mode == "tryon" and qc_in.person is not None and self.find_face:
            for i, raw in enumerate(images):
                if decide(per_image[i], qc_in.mode).hard_fail:
                    continue
                stored = normalise(raw)
                if stored.data != raw:
                    per_image[i] = self.run(qc_in, QcOutput.from_bytes(stored.data))
        decisions = [decide(results, qc_in.mode) for results in per_image]

        def rank(i: int) -> tuple[int, float, float]:
            identity = 0.0
            if qc_in.mode == "tryon":
                identity = next(
                    (r.score or 0.0 for r in per_image[i] if r.check == "face_preservation"), 0.0
                )
            return _RANK[decisions[i].verdict], -identity, _delta_e(per_image[i])

        best = min(range(len(images)), key=rank)
        return Evaluation(decisions[best], per_image[best], best, per_image)
