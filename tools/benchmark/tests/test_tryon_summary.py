import pytest

from benchmark.tryon_summary import needed_for, summarise, wilson


def attempt(model: str, status: str, cents: int, seconds: float) -> dict[str, object]:
    return {"model": model, "status": status, "cents": cents, "seconds": seconds}


def test_wilson_matches_reference_values() -> None:
    assert wilson(10, 23) == pytest.approx((0.2563, 0.6318), abs=1e-4)
    assert wilson(0, 0) is None
    assert (wilson(96, 100) or (0, 0))[0] > 0.9 > (wilson(95, 100) or (1, 1))[0]
    assert needed_for(0.9, 23) is None  # even 23 of 23 cannot show more than 90%
    assert needed_for(0.9, 100) == 96


def test_stops_before_generation_stay_in_the_denominator() -> None:
    rows = [
        {
            "case": "1",
            "category": "top",
            "result": "pass",
            "attempts": [attempt("nano", "pass", 3, 30)],
        },
        {
            "case": "2",
            "category": "top",
            "result": "pass",
            "attempts": [attempt("nano", "quality", 3, 40), attempt("flare", "pass", 5, 20)],
        },
        {
            "case": "3",
            "category": "bottom",
            "result": "quality",
            "attempts": [attempt("nano", "quality", 3, 10), attempt("flare", "quality", 5, 10)],
        },
        {"case": "4", "category": "bottom", "result": "review_unavailable", "attempts": []},
    ]
    result = summarise(rows)
    assert result["end_to_end"]["passed"] == 2 and result["end_to_end"]["total"] == 4
    assert result["after_generation"]["total"] == 3
    assert result["stops"] == {"quality": 1, "review_unavailable": 1}
    assert result["first_attempt_by_model"]["nano"] == {
        "passed": 1,
        "total": 3,
        "wilson95": wilson(1, 3),
    }
    assert result["second_model_rescue"]["passed"] == 1
    assert result["second_model_rescue"]["total"] == 2
    assert result["generation_cents"] == 19 and result["cents_per_accepted"] == 9.5
    assert result["accepted_case_seconds"]["p90"] == 60


def test_duplicate_cases_are_refused() -> None:
    row = {"case": "1", "category": "top", "result": "pass", "attempts": []}
    with pytest.raises(ValueError):
        summarise([row, row])


def test_attempts_are_split_by_the_vendor_that_answered() -> None:
    def signed(model: str, status: str, signer: str) -> dict[str, object]:
        return {**attempt(model, status, 3, 30), "signers": [signer]}

    rows = [
        {
            "case": "1",
            "category": "top",
            "result": "pass",
            "attempts": [signed("nano", "pass", "none")],
        },
        {
            "case": "2",
            "category": "top",
            "result": "pass",
            "attempts": [signed("nano", "quality", "openai"), signed("flare", "pass", "openai")],
        },
        {
            "case": "3",
            "category": "top",
            "result": "pass",
            "attempts": [attempt("nano", "pass", 3, 9)],
        },
    ]
    split = summarise(rows)["attempts_by_signer"]
    assert split["nano [none]"]["passed"] == 1 and split["nano [openai]"]["passed"] == 0
    assert split["flare [openai]"]["total"] == 1
    assert sum(v["total"] for v in split.values()) == 3  # the unsigned row is not guessed
