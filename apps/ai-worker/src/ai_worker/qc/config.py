"""qc.yaml: QC and input-quality thresholds (docs/03 §2, §4), versioned (CLAUDE.md rule 12)."""

from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field

from ai_worker.router.config import DEFAULT_CONFIG_DIR, ConfigError


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class OutputValid(_Strict):
    min_short_side: int = Field(ge=1)
    # Width / height. Outside this range the output is not a usable portrait (it is padded to
    # exactly 2:3 afterwards, never cropped).
    min_aspect: float = Field(gt=0)
    max_aspect: float = Field(gt=0)


class ColorDeltaE(_Strict):
    pass_max: float
    borderline_max: float
    # The only limit when no person reference is checked beside it (ADR 0063).
    alone_max: float


class Similarity(_Strict):
    pass_min: float
    borderline_min: float


class TopLength(_Strict):
    max_error: float


class LegShape(_Strict):
    max_error: float
    hard_for: tuple[str, ...]


class FacePreservation(_Strict):
    pass_min: float
    appearance_max: float = Field(default=30, gt=0, le=255)
    garment_change_min: float = Field(default=2, gt=0, le=255)
    context_max: float = Field(default=45, gt=0, le=255)
    tryon_min: float = Field(default=0.66, ge=0, le=1)


class LogoText(_Strict):
    min_ratio: float


class Safety(_Strict):
    max_score: float


class Checks(_Strict):
    output_valid: OutputValid
    color_delta_e: ColorDeltaE
    garment_similarity: Similarity
    top_length: TopLength
    leg_shape: LegShape
    face_preservation: FacePreservation
    logo_text: LogoText
    safety: Safety


class InputThresholds(_Strict):
    min_short_side: int
    max_bytes: int
    blur_hard_min: float
    blur_warn_min: float
    brightness_hard_min: float
    brightness_hard_max: float
    brightness_warn_min: float
    brightness_warn_max: float


class Ranking(_Strict):
    """Combined score of a photoshoot candidate (docs/08 §2 step 7): garment fidelity checks
    and naturalness checks, each the mean of PASS=1, BORDERLINE=0.5, FAIL=0."""

    fidelity: float = 0.7
    naturalness: float = 0.3
    fidelity_checks: tuple[str, ...] = (
        "color_delta_e",
        "garment_similarity",
        "top_length",
        "leg_shape",
        "logo_text",
    )
    naturalness_checks: tuple[str, ...] = ("output_valid", "face_preservation", "safety")
    # Soft checks whose BORDERLINE triggers the one detail pass (docs/08 §2 step 5).
    detail_checks: tuple[str, ...] = ("logo_text", "garment_similarity")


class QcConfig(_Strict):
    version: str
    status: Literal["PROVISIONAL", "APPROVED"]
    checks: Checks
    input: InputThresholds
    ranking: Ranking = Ranking()


def load_qc_config(config_dir: Path = DEFAULT_CONFIG_DIR) -> QcConfig:
    try:
        raw = yaml.safe_load((config_dir / "qc.yaml").read_text(encoding="utf-8"))
        return QcConfig.model_validate(raw)
    except (OSError, ValueError) as err:
        raise ConfigError("CONFIG_INVALID", f"qc.yaml: {err}") from err
