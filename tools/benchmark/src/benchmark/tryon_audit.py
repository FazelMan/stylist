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

WEIGHTS = {"identity": 35, "garment": 25, "body": 15, "colour": 10, "fit": 10, "context": 5}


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
    return {
        "cases": n,
        "distinct_person_files": len(people),
        "missing": n - len(by_id),
        "accepted": accepted,
        "by_category": {k: {"total": v, "accepted": passed[k]} for k, v in categories.items()},
        "eligible": (n >= 100 and len(people) >= 20 and len(by_id) == n and accepted * 10 > n * 9),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("reviews", type=Path)
    args = parser.parse_args()
    reviews = [Review.model_validate_json(line) for line in args.reviews.read_text().splitlines()]
    result = audit(args.manifest, reviews)
    print(json.dumps(result, indent=2))
    if not result["eligible"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
