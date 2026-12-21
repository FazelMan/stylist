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


def _cohort(tmp_path: Path, passes: set[int], tshirts: int = 0) -> tuple[Path, list[Review]]:
    manifest = tmp_path / "dod.jsonl"
    ok = Rating(**dict.fromkeys(WEIGHTS, True))
    rows, reviews = [], []
    for i in range(100):
        p, g = f"p{i % 20}", f"g{i // 20}"
        for name in (p, g):
            (tmp_path / name).write_text(name)
        category = "top.tshirt" if i >= 100 - tshirts else "top.shirt"
        rows.append(
            json.dumps(
                dict(
                    id=f"c{i}",
                    capability="consumer_tryon",
                    structured={"category": category},
                    refs=[dict(role="PERSON", path=p), dict(role="GARMENT", path=g)],
                )
            )
        )
        reviews.append(
            Review(
                case_id=f"c{i}",
                status="PASS" if i in passes else "FAIL",
                safety=True,
                face=True,
                product=True,
                ratings={"a": ok, "b": ok},
            )
        )
    manifest.write_text("\n".join(rows))
    return manifest, reviews


def test_definition_of_done_needs_the_wilson_bound(tmp_path: Path) -> None:
    """ADR 0072: 91 of 100 is above 90% observed but not enough; 96 of 100 is."""
    manifest, reviews = _cohort(tmp_path, set(range(91)))
    result = audit(manifest, reviews)
    assert result["eligible"] and not result["definition_of_done"]
    manifest, reviews = _cohort(tmp_path, set(range(96)))
    result = audit(manifest, reviews)
    assert result["definition_of_done"] and result["wilson95"][0] > 0.9
    assert result["rater_agreement"] == {"pairs": 96, "agreement": 1.0, "kappa": None}


def test_definition_of_done_needs_every_category(tmp_path: Path) -> None:
    # 97 of 100 overall, but the 20 t-shirts hold all three failures plus one more: 16 of 20.
    passes = set(range(100)) - {96, 97, 98, 99}
    manifest, reviews = _cohort(tmp_path, passes, tshirts=20)
    result = audit(manifest, reviews)
    assert result["wilson95"][0] > 0.9
    assert result["categories_below_target"] == ["top.tshirt"]
    assert not result["definition_of_done"]
    # Fewer than 20 cases in a category is never enough evidence for that category.
    manifest, reviews = _cohort(tmp_path, set(range(100)), tshirts=10)
    assert audit(manifest, reviews)["categories_below_target"] == ["top.tshirt"]


def test_rater_disagreement_is_reported() -> None:
    from benchmark.tryon_audit import rater_agreement

    ok = Rating(**dict.fromkeys(WEIGHTS, True))
    bad = ok.model_copy(update={"identity": False})
    reviews = [
        Review(
            case_id=str(i),
            status="PASS",
            safety=True,
            face=True,
            product=True,
            ratings={"a": ok, "b": ok if i % 2 else bad},
        )
        for i in range(4)
    ]
    assert rater_agreement(reviews) == {"pairs": 4, "agreement": 0.5, "kappa": 0.0}
