"""Offline release check. No paid calls, no photos exported and no best-of-N selection.

Run with python -m benchmark.tryon_audit manifest.jsonl reviews.jsonl.
A review describes the one delivered candidate per pair, not every attempt.
"""

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from benchmark.manifest import load_manifest
from benchmark.tryon_summary import wilson

WEIGHTS = {"identity": 35, "garment": 25, "body": 15, "colour": 10, "fit": 10, "context": 5}
# ADR 0072: the definition of done of the buyer try-on.
DOD_LOWER_BOUND = 0.90
DOD_CATEGORY_MIN = 0.85
DOD_CATEGORY_CASES = 20
DOD_CASES = 100
DOD_PEOPLE = 20


class Rating(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    identity: bool
    garment: bool
    body: bool
    colour: bool
    fit: bool
    context: bool

    def score(self) -> int:
        return sum(weight for key, weight in WEIGHTS.items() if getattr(self, key))

    def accepted(self) -> bool:
        return self.identity and self.garment and self.body and self.score() >= 90


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    case_id: str
    status: Literal["PASS", "FAIL", "ERROR", "BLOCKED"]
    safety: bool
    face: bool
    product: bool
    # Distinct reviewer IDs from the blind review sheet. An empty sheet is pending.
    ratings: dict[str, Rating] = Field(default_factory=dict)
    feedback: Literal["positive", "negative"] | None = None

    def accepted(self) -> bool:
        return (
            self.status == "PASS"
            and self.safety
            and self.face
            and self.product
            and self.feedback != "negative"
            and len({name.strip().casefold() for name in self.ratings if name.strip()}) >= 2
            and all(r.accepted() for r in self.ratings.values())
        )


def audit(manifest: Path, reviews: list[Review]) -> dict[str, object]:
    cases = load_manifest(manifest)
    people: set[str] = set()
    pairs: set[tuple[str, str]] = set()
    categories: Counter[str] = Counter()
    passed: Counter[str] = Counter()
    by_id = {review.case_id: review for review in reviews}
    if len(reviews) != len(by_id) or set(by_id) - {case.id for case in cases}:
        raise ValueError("duplicate or unknown case")
    for case in cases:
        if case.capability != "consumer_tryon" or [r.role for r in case.refs] != [
            "PERSON",
            "GARMENT",
        ]:
            raise ValueError("expected consumer try-on pairs")
        person, garment = [hashlib.sha256(r.path.read_bytes()).hexdigest() for r in case.refs]
        if (person, garment) in pairs:
            raise ValueError("duplicate input pair")
        people.add(person)
        pairs.add((person, garment))
        group = case.structured.category
        categories[group] += 1
        if case.id in by_id and by_id[case.id].accepted():
            passed[group] += 1
    n = len(cases)
    accepted = sum(passed.values())
    bounds = wilson(accepted, n)
    agreement = rater_agreement(reviews)
    weak = sorted(
        k
        for k, v in categories.items()
        if v < DOD_CATEGORY_CASES or passed[k] < DOD_CATEGORY_MIN * v
    )
    return {
        "cases": n,
        "distinct_person_files": len(people),
        "missing": n - len(by_id),
        "accepted": accepted,
        "by_category": {k: {"total": v, "accepted": passed[k]} for k, v in categories.items()},
        "eligible": (n >= 100 and len(people) >= 20 and len(by_id) == n and accepted * 10 > n * 9),
        "wilson95": bounds,
        "rater_agreement": agreement,
        "categories_below_target": weak,
        # ADR 0072 sections 1 to 3. Economics, security and the owner's approval are separate.
        "definition_of_done": bool(
            n >= DOD_CASES
            and len(people) >= DOD_PEOPLE
            and len(by_id) == n
            and bounds is not None
            and bounds[0] > DOD_LOWER_BOUND
            and not weak
        ),
    }


def rater_agreement(reviews: list[Review]) -> dict[str, float | int | None]:
    """Agreement of the first two raters (sorted IDs) on each delivered output's acceptance."""
    pairs = []
    for review in reviews:
        if review.status != "PASS" or len(review.ratings) < 2:
            continue
        first, second = (review.ratings[k].accepted() for k in sorted(review.ratings)[:2])
        pairs.append((first, second))
    if not pairs:
        return {"pairs": 0, "agreement": None, "kappa": None}
    n = len(pairs)
    observed = sum(a == b for a, b in pairs) / n
    p1 = sum(a for a, _ in pairs) / n
    p2 = sum(b for _, b in pairs) / n
    expected = p1 * p2 + (1 - p1) * (1 - p2)
    kappa = None if expected == 1 else round((observed - expected) / (1 - expected), 4)
    return {"pairs": n, "agreement": round(observed, 4), "kappa": kappa}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("reviews", type=Path)
    args = parser.parse_args()
    reviews = [Review.model_validate_json(line) for line in args.reviews.read_text().splitlines()]
    result = audit(args.manifest, reviews)
    print(json.dumps(result, indent=2))
    if not result["eligible"] or not result["definition_of_done"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
