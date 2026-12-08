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


# M4.1 (ADR 0036): a domestic route may become the default only with at least this share of the
# best external route's acceptance on the golden set, measured in the same real run.
DOMESTIC_RATIO = 0.9
# Fewer golden cases than this on the domestic route say nothing.
DOMESTIC_MIN_CASES = 20


def _provider(route_label: str) -> str:
    return route_label.split(":", 1)[0]


def domestic_gate(
    run: EvalRunFile,
    domestic: set[str],
    *,
    ratio: float = DOMESTIC_RATIO,
    min_cases: int = DOMESTIC_MIN_CASES,
) -> GateResult:
    """Best domestic route (provider in `domestic`) against the best external route of the same
    EvalRun: rate(domestic) >= ratio * rate(external). The in-process `local` CPU routes are
    neither side: they never stand in for the GPU model."""
    reasons: list[str] = []
    routes = {k: r for k, r in run.metrics.by_route.items() if _provider(k) != "local"}
    inside = {k: r for k, r in routes.items() if _provider(k) in domestic}
    outside = {k: r for k, r in routes.items() if k not in inside}
    if run.fake:
        reasons.append("a Fake run says nothing about a model")
    if not outside:
        reasons.append("no external route in the run to compare with")
    if not inside:
        reasons.append("no domestic route in the run")
    if reasons:
        return GateResult(passed=False, reasons=reasons)
    best_in = max(inside.items(), key=lambda kv: (kv[1].rate, kv[1].total))
    best_out = max(outside.items(), key=lambda kv: (kv[1].rate, kv[1].total))
    if best_in[1].total < min_cases:
        reasons.append(
            f"domestic route {best_in[0]} has {best_in[1].total} golden results (< {min_cases})"
        )
    if best_in[1].rate + 1e-9 < ratio * best_out[1].rate:  # float: 0.9 x 0.8 is not 0.72
        reasons.append(
            f"domestic {best_in[0]} acceptance {best_in[1].rate:.3f} < {ratio:.2f} x "
            f"{best_out[0]} {best_out[1].rate:.3f}"
        )
    return GateResult(passed=not reasons, reasons=reasons)
