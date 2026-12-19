"""QC framework (docs/03 §4; M1.5 task 4): each check is a class with
`run(input, output) -> QcResult{score, verdict, detail}`.

Checks that need a local model (embeddings, pose, parsing, face, OCR, NSFW) take a backend. No
local model has a license ADR yet (Decision Q36), so their default backend is Unavailable and the
check answers SKIPPED (Decision Q89). A hard check without a backend blocks production start."""

import io
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

import numpy as np
from PIL import Image, UnidentifiedImageError

from ai_worker.qc import color
from ai_worker.qc.backends import NoReferenceFaceError
from ai_worker.qc.color import FloatArray
from ai_worker.qc.config import QcConfig

Verdict = Literal["PASS", "BORDERLINE", "FAIL", "SKIPPED"]
Severity = Literal["hard", "soft"]
Mode = Literal["studio", "tryon"]


@dataclass(frozen=True)
class QcInput:
    """What the output is compared with. Images are PIL images in RGB."""

    garment: Image.Image | None
    person: Image.Image | None = None
    mask: Image.Image | None = None
    structured: dict[str, Any] = field(default_factory=dict)
    mode: Mode = "studio"
    # «لباس روی مدل» without a person reference: the colour check is strict (alone_max).
    color_alone: bool = False
    scene: Image.Image | None = None


@dataclass(frozen=True)
class QcOutput:
    data: bytes
    image: Image.Image | None  # None when the bytes do not decode

    @classmethod
    def from_bytes(cls, data: bytes) -> "QcOutput":
        try:
            with Image.open(io.BytesIO(data)) as probe:
                probe.load()
                return cls(data, probe.convert("RGB"))
        except (UnidentifiedImageError, OSError, ValueError):
            return cls(data, None)


@dataclass(frozen=True)
class QcResult:
    check: str
    severity: Severity
    verdict: Verdict
    score: float | None = None
    threshold: str | None = None
    detail: str = ""

    def as_json(self) -> dict[str, Any]:
        return {
            "check": self.check,
            "severity": self.severity,
            "score": self.score,
            "threshold": self.threshold,
            "verdict": self.verdict,
            "detail": self.detail,
        }


class ScoreBackend(Protocol):
    """A local model behind a check. `score` returns the check's raw metric."""

    available: bool

    def score(self, qc_in: QcInput, out: QcOutput) -> float: ...


class Unavailable:
    """Placeholder until a model has a license ADR (docs/03 §5)."""

    available = False

    def score(self, qc_in: QcInput, out: QcOutput) -> float:
        raise RuntimeError("no licensed model")


class Check:
    name: str = ""
    # Severity when the check applies; some checks decide per input (e.g. top length).
    severity: Severity = "hard"
    needs_backend: bool = False

    def __init__(self, config: QcConfig, backend: ScoreBackend | None = None) -> None:
        self.config = config
        self.backend: ScoreBackend = backend or Unavailable()

    def applies(self, qc_in: QcInput) -> bool:
        return True

    def severity_for(self, qc_in: QcInput) -> Severity:
        return self.severity

    def run(self, qc_in: QcInput, out: QcOutput) -> QcResult:
        raise NotImplementedError

    def _skipped(self, qc_in: QcInput, why: str) -> QcResult:
        return QcResult(self.name, self.severity_for(qc_in), "SKIPPED", detail=why)

    def _scored(self, qc_in: QcInput, out: QcOutput) -> float | None:
        if not self.backend.available or out.image is None:
            return None
        return float(self.backend.score(qc_in, out))


class OutputValidCheck(Check):
    """Valid output: the file decodes, is large enough and has a portrait-like ratio (docs/03 §4,
    row 1)."""

    name = "output_valid"

    def run(self, qc_in: QcInput, out: QcOutput) -> QcResult:
        cfg = self.config.checks.output_valid
        if out.image is None:
            return QcResult(self.name, "hard", "FAIL", detail="does not decode")
        w, h = out.image.size
        if min(w, h) < cfg.min_short_side:
            return QcResult(
                self.name, "hard", "FAIL", float(min(w, h)), f">= {cfg.min_short_side}px"
            )
        aspect = w / h
        verdict: Verdict = "PASS" if cfg.min_aspect <= aspect <= cfg.max_aspect else "FAIL"
        return QcResult(
            self.name,
            "hard",
            verdict,
            round(aspect, 3),
            f"aspect {cfg.min_aspect}-{cfg.max_aspect}",
        )


class ColorCheck(Check):
    """Garment colour: CIEDE2000 between the typical colour of the garment in the input and in
    the output region (docs/03 §4)."""

    name = "color_delta_e"

    def applies(self, qc_in: QcInput) -> bool:
        return qc_in.garment is not None

    def run(self, qc_in: QcInput, out: QcOutput) -> QcResult:
        if qc_in.garment is None:
            return self._skipped(qc_in, "no garment reference")
        if out.image is None:
            return QcResult(self.name, "hard", "FAIL", detail="output does not decode")
        cfg = self.config.checks.color_delta_e
        ref = color.normalise_light(color.as_rgb(qc_in.garment))
        ref_pixels = color.foreground(ref)
        got = color.normalise_light(color.as_rgb(out.image))
        mask = (
            np.asarray(qc_in.mask.convert("L").resize(got.shape[1::-1])) > 127
            if qc_in.mask is not None
            else None
        )
        band = (
            None
            if mask is not None and mask.any()
            else self._band(qc_in.garment, out.image, qc_in.structured.get("category"))
        )
        if mask is not None and mask.any():
            where, got_pixels = "mask", got[mask]
        elif band is not None:
            where, got_pixels = "face band", band[0]
            if band[1] is not None:
                ref_pixels = band[1]
        else:
            where, got_pixels = "centre", color.centre_region(got)
        de = color.ciede2000(
            color.typical_lab(ref_pixels), color.typical_lab(got_pixels.reshape(-1, 3))
        )
        # Without a person reference no face check catches an answer that ignored the photo, so the
        # garment colour alone decides, with no borderline (ADR 0063).
        alone = qc_in.color_alone and where == "face band"
        pass_max = cfg.alone_max if alone else cfg.pass_max
        # A buyer pays only for a definite colour match (ADR 0066).
        strict = qc_in.mode == "tryon" and qc_in.person is not None
        borderline_max = pass_max if alone or strict else cfg.borderline_max
        verdict: Verdict = (
            "PASS" if de <= pass_max else "BORDERLINE" if de <= borderline_max else "FAIL"
        )
        threshold = f"pass <= {pass_max}, borderline <= {borderline_max}"
        return QcResult(self.name, "hard", verdict, round(de, 3), threshold, detail=where)

    def _band(
        self, garment: Image.Image, output: Image.Image, category: object
    ) -> tuple[FloatArray, FloatArray | None] | None:
        """The garment band below the face of the output and, when the garment photo is worn by
        a model, of the garment photo. Needs the face detector (the backend) and a known band;
        a recorded garment mask is not used here (the mask is per job, the band per category)."""
        locate = getattr(self.backend, "largest_face", None)
        part = color.band_part(category if isinstance(category, str) else None)
        if locate is None or part is None:
            return None
        face = locate(output)
        if face is None:
            return None
        got = color.face_band(output, face.box, part)
        if got is None:
            return None
        ref_face = locate(garment)
        ref = color.face_band(garment, ref_face.box, part) if ref_face is not None else None
        return got, ref


class GarmentSimilarityCheck(Check):
    name = "garment_similarity"
    severity = "soft"
    needs_backend = True

    def run(self, qc_in: QcInput, out: QcOutput) -> QcResult:
        score = self._scored(qc_in, out)
        if score is None:
            return self._skipped(qc_in, "no licensed embedding model")
        cfg = self.config.checks.garment_similarity
        verdict: Verdict = (
            "PASS"
            if score >= cfg.pass_min
            else "BORDERLINE"
            if score >= cfg.borderline_min
            else "FAIL"
        )
        return QcResult(self.name, "soft", verdict, round(score, 4), f">= {cfg.pass_min}")


class _ErrorRatioCheck(Check):
    """Relative error of a ratio measured by pose + parsing; backend returns the error."""

    needs_backend = True
    max_error = 0.0

    def run(self, qc_in: QcInput, out: QcOutput) -> QcResult:
        severity = self.severity_for(qc_in)
        score = self._scored(qc_in, out)
        if score is None:
            return self._skipped(qc_in, "no licensed pose/parsing model")
        verdict: Verdict = "PASS" if score <= self.max_error else "FAIL"
        return QcResult(self.name, severity, verdict, round(score, 4), f"<= {self.max_error}")


class TopLengthCheck(_ErrorRatioCheck):
    """(y_hem - y_shoulder) / (y_hip - y_shoulder) vs the recorded length: hard when a length in
    cm is recorded, soft otherwise (docs/03 §4)."""

    name = "top_length"

    def __init__(self, config: QcConfig, backend: ScoreBackend | None = None) -> None:
        super().__init__(config, backend)
        self.max_error = config.checks.top_length.max_error

    def applies(self, qc_in: QcInput) -> bool:
        return bool(qc_in.structured.get("lengthClass") or qc_in.structured.get("lengthCm"))

    def severity_for(self, qc_in: QcInput) -> Severity:
        return "hard" if qc_in.structured.get("lengthCm") else "soft"


class LegShapeCheck(_ErrorRatioCheck):
    name = "leg_shape"

    def __init__(self, config: QcConfig, backend: ScoreBackend | None = None) -> None:
        super().__init__(config, backend)
        self.max_error = config.checks.leg_shape.max_error

    def applies(self, qc_in: QcInput) -> bool:
        return bool(qc_in.structured.get("legShape"))

    def severity_for(self, qc_in: QcInput) -> Severity:
        shape = str(qc_in.structured.get("legShape") or "")
        return "hard" if shape in self.config.checks.leg_shape.hard_for else "soft"


class FacePreservationCheck(Check):
    """Try-on and persona only (docs/03 §4). Never alters a face: a FAIL rejects the output."""

    name = "face_preservation"
    needs_backend = True

    def applies(self, qc_in: QcInput) -> bool:
        return qc_in.person is not None

    def run(self, qc_in: QcInput, out: QcOutput) -> QcResult:
        if qc_in.person is None:
            return self._skipped(qc_in, "no person image")
        try:
            score = self._scored(qc_in, out)
        except NoReferenceFaceError:
            if qc_in.mode == "tryon":
                return QcResult(self.name, "hard", "FAIL", detail="no unique reference face")
            return self._skipped(qc_in, "no face in the person image")
        if score is None:
            return self._skipped(qc_in, "no licensed face model")
        limits = self.config.checks.face_preservation
        limit = max(limits.pass_min, limits.tryon_min) if qc_in.mode == "tryon" else limits.pass_min
        verdict: Verdict = "PASS" if score >= limit else "FAIL"
        return QcResult(self.name, "hard", verdict, round(score, 4), f">= {limit}")


class LogoTextCheck(Check):
    name = "logo_text"
    severity = "soft"
    needs_backend = True

    def run(self, qc_in: QcInput, out: QcOutput) -> QcResult:
        score = self._scored(qc_in, out)
        if score is None:
            return self._skipped(qc_in, "no licensed OCR model")
        limit = self.config.checks.logo_text.min_ratio
        verdict: Verdict = "PASS" if score >= limit else "BORDERLINE"
        return QcResult(self.name, "soft", verdict, round(score, 4), f">= {limit}")


class SafetyCheck(Check):
    """NSFW classifier on the output; a FAIL is CONTENT_BLOCKED (our own filter)."""

    name = "safety"
    needs_backend = True

    def run(self, qc_in: QcInput, out: QcOutput) -> QcResult:
        score = self._scored(qc_in, out)
        if score is None:
            return self._skipped(qc_in, "no licensed NSFW model")
        limit = self.config.checks.safety.max_score
        verdict: Verdict = "PASS" if score <= limit else "FAIL"
        return QcResult(self.name, "hard", verdict, round(score, 4), f"<= {limit}")


CHECK_CLASSES: tuple[type[Check], ...] = (
    OutputValidCheck,
    ColorCheck,
    GarmentSimilarityCheck,
    TopLengthCheck,
    LegShapeCheck,
    FacePreservationCheck,
    LogoTextCheck,
    SafetyCheck,
)


def build_checks(config: QcConfig, backends: dict[str, ScoreBackend] | None = None) -> list[Check]:
    backends = backends or {}
    return [cls(config, backends.get(cls.name)) for cls in CHECK_CLASSES]


def missing_hard_backends(checks: list[Check]) -> list[str]:
    """Hard checks that need a model and have none: production refuses to start (Q89)."""
    return [
        c.name
        for c in checks
        if c.needs_backend and c.severity == "hard" and not c.backend.available
    ]
