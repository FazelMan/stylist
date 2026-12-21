"""Offline summary of owner beta try-on rows. No provider call, no image.

Run with python -m benchmark.tryon_summary evaluation.json [--cohort v15].
Every requested case stays in the end-to-end denominator, including stops before generation.
"""

import argparse
import json
import math
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

Z95 = 1.959964


def wilson(passed: int, total: int, z: float = Z95) -> tuple[float, float] | None:
    """Two-sided Wilson score interval; None for an empty group."""
    if total <= 0:
        return None
    p = passed / total
    centre = p + z * z / (2 * total)
    margin = z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total))
    scale = 1 + z * z / total
    return round((centre - margin) / scale, 4), round((centre + margin) / scale, 4)


def needed_for(lower: float, total: int) -> int | None:
    """Fewest passes of `total` cases whose Wilson lower bound exceeds `lower`."""
    for passed in range(total + 1):
        bounds = wilson(passed, total)
        if bounds and bounds[0] > lower:
            return passed
    return None


def percentile(values: list[float], q: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    return round(ordered[min(len(ordered) - 1, math.ceil(q * len(ordered)) - 1)], 1)


def rate(passed: int, total: int) -> dict[str, Any]:
    return {"passed": passed, "total": total, "wilson95": wilson(passed, total)}


def summarise(rows: list[dict[str, Any]]) -> dict[str, Any]:
    ids = [str(row["case"]) for row in rows]
    if len(ids) != len(set(ids)):
        raise ValueError("duplicate case in one cohort")
    stops: Counter[str] = Counter()
    by_category: dict[str, Counter[str]] = defaultdict(Counter)
    first: Counter[str] = Counter()
    tried: Counter[str] = Counter()
    served: dict[str, Counter[str]] = defaultdict(Counter)
    rescued = rescue_tries = 0
    cents = 0
    latency: list[float] = []
    accepted_latency: list[float] = []
    generated = passed = 0
    for row in rows:
        attempts = row.get("attempts") or []
        ok = row["result"] == "pass"
        passed += ok
        generated += bool(attempts)
        if not ok:
            stops[row["result"]] += 1
        group = by_category[row["category"]]
        group["total"] += 1
        group["passed"] += ok
        cents += sum(int(a.get("cents", 0)) for a in attempts)
        latency += [float(a["seconds"]) for a in attempts if a.get("seconds") is not None]
        if ok:
            accepted_latency.append(sum(float(a.get("seconds") or 0) for a in attempts))
        for a in attempts:
            # The vendor that actually answered (C2PA signer), when the row records it.
            if a.get("signers"):
                group = served[f"{a['model']} [{','.join(a['signers'])}]"]
                group["total"] += 1
                group["passed"] += a["status"] == "pass"
        if attempts:
            model = attempts[0]["model"]
            tried[model] += 1
            first[model] += attempts[0]["status"] == "pass"
        if len(attempts) > 1:
            rescue_tries += 1
            rescued += attempts[-1]["status"] == "pass"
    total = len(rows)
    return {
        "cases": total,
        "end_to_end": rate(passed, total),
        "after_generation": rate(passed, generated),
        "stops": dict(stops.most_common()),
        "by_category": {k: rate(v["passed"], v["total"]) for k, v in sorted(by_category.items())},
        "first_attempt_by_model": {m: rate(first[m], tried[m]) for m in sorted(tried)},
        "second_model_rescue": rate(rescued, rescue_tries),
        "attempts_by_signer": {k: rate(v["passed"], v["total"]) for k, v in sorted(served.items())},
        "generation_cents": cents,
        "cents_per_accepted": round(cents / passed, 2) if passed else None,
        "attempt_seconds": {"p50": percentile(latency, 0.5), "p90": percentile(latency, 0.9)},
        "accepted_case_seconds": {
            "p50": percentile(accepted_latency, 0.5),
            "p90": percentile(accepted_latency, 0.9),
        },
        # The pass count a cohort of this size needs before claiming more than 90%.
        "passes_needed_for_lower_bound_over_90": needed_for(0.9, total),
    }


def load_rows(path: Path, cohort: str | None) -> list[dict[str, Any]]:
    data = json.loads(path.read_text())
    cohorts = data["cohorts"]
    names = [cohort] if cohort else sorted(cohorts)
    rows: list[dict[str, Any]] = []
    for name in names:
        rows += [{**row, "case": f"{name}:{row['case']}"} for row in cohorts[name]["rows"]]
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evaluation", type=Path)
    parser.add_argument("--cohort")
    args = parser.parse_args()
    print(json.dumps(summarise(load_rows(args.evaluation, args.cohort)), indent=2))


if __name__ == "__main__":
    main()
