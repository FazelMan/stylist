import json
from pathlib import Path

import pytest

from benchmark.tryon_audit import WEIGHTS, Rating, Review, audit


def test_independent_reviews_and_hard_vetoes() -> None:
    ok = Rating(**dict.fromkeys(WEIGHTS, True))
    review = Review(
        case_id="one",
        status="PASS",
        safety=True,
        face=True,
        product=True,
        ratings={"a": ok, "b": ok},
    )
    assert ok.score() == 100 and review.accepted()
    for veto in ("safety", "face", "product"):
        assert not review.model_copy(update={veto: False}).accepted()
    assert not review.model_copy(update={"ratings": {"a": ok, " A ": ok}}).accepted()
    assert not review.model_copy(update={"feedback": "negative"}).accepted()
    assert not ok.model_copy(update={"identity": False}).accepted()
    assert not ok.model_copy(update={"garment": False}).accepted()


def test_denominator_includes_failures(tmp_path: Path) -> None:
    manifest = tmp_path / "audit.jsonl"
    rows = []
    reviews = []
    ok = Rating(**dict.fromkeys(WEIGHTS, True))
    for i in range(100):
        p = f"p{i % 20}"
        g = f"g{i // 20}"
        for name in (p, g):
            (tmp_path / name).write_text(name)
        rows.append(
            json.dumps(
                dict(
                    id=f"c{i}",
                    capability="consumer_tryon",
                    structured={"category": "top.shirt"},
                    refs=[dict(role="PERSON", path=p), dict(role="GARMENT", path=g)],
                )
            )
        )
        reviews.append(
            Review(
                case_id=f"c{i}",
                status="PASS" if i < 90 else "ERROR",
                safety=True,
                face=True,
                product=True,
                ratings={"a": ok, "b": ok},
            )
        )
    manifest.write_text("\n".join(rows))
    assert not audit(manifest, reviews)["eligible"]
    reviews[90].status = "PASS"
    assert audit(manifest, reviews)["eligible"]
    assert not audit(manifest, reviews[:-1])["eligible"]
    with pytest.raises(ValueError):
        audit(manifest, [*reviews, reviews[0]])


def test_budget_and_strict_ninety_percent_cutoff() -> None:
    from benchmark.tryon_run import stop_reason

    assert stop_reason(100, 9, 8) is None
    assert stop_reason(100, 10, 800) == "target_unreachable"
    assert stop_reason(100, 0, 7) == "budget"
