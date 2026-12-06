"""Offline gate of docs/06 §8 step 4 (M1.13 task 8, Q159): a candidate EvalRun is rejected when
the overall acceptance falls, or when any hard tag falls, against the baseline."""

from dataclasses import dataclass, field
from pathlib import Path

import yaml
from pydantic import BaseModel, ConfigDict, Field

from benchmark.evalrun import EvalRunFile


class GateConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # Tags whose acceptance may never fall (docs/06 §8: "hard" cases).
    hard_tags: list[str] = Field(
        default_factory=lambda: ["HARD_CASE", "WIDE_LEG", "CROP_ON_MALE", "BLACK", "STRIPES"]
    )
    # Allowed fall in acceptance, as a fraction (0.0 = none).
    tolerance: float = Field(default=0.0, ge=0, le=1)


def load_gate_config(path: Path | None) -> GateConfig:
    if path is None or not path.is_file():
        return GateConfig()
    return GateConfig.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")) or {})


@dataclass
class GateResult:
    passed: bool
    reasons: list[str] = field(default_factory=list)


def gate(baseline: EvalRunFile, candidate: EvalRunFile, cfg: GateConfig) -> GateResult:
    reasons: list[str] = []
    base, cand = baseline.metrics, candidate.metrics
    if cand.overall.total == 0:
        reasons.append("candidate has no results")
    elif cand.overall.rate < base.overall.rate - cfg.tolerance:
        reasons.append(
            f"overall acceptance {cand.overall.rate:.3f} < baseline {base.overall.rate:.3f}"
        )
    for tag in cfg.hard_tags:
        before = base.by_tag.get(tag)
        if before is None or before.total == 0:
            continue
        after = cand.by_tag.get(tag)
        if after is None or after.total == 0:
            reasons.append(f"hard tag {tag} missing from the candidate")
        elif after.rate < before.rate - cfg.tolerance:
            reasons.append(
                f"hard tag {tag} acceptance {after.rate:.3f} < baseline {before.rate:.3f}"
            )
    return GateResult(passed=not reasons, reasons=reasons)
