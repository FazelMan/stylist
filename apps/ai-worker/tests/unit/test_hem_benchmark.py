"""M3.2 item 5: the hem-position benchmark on a small hand-annotated sample."""

from pathlib import Path

from ai_worker.ai.hem_benchmark import HemItem, hem_error_cm, run_file

SAMPLE = Path(__file__).parent.parent / "fixtures" / "hem_golden_sample.jsonl"


def test_exact_hem_has_zero_error() -> None:
    # Plan: 0.818*170 - 105 = 34.06 cm above the floor; the image shows the same.
    body = 1500.0
    hem_y = 1560 - 34.06 / 170 * body
    item = HemItem("x", "ONE_PIECE", 105, None, 170, 60, 1560, hem_y)
    assert hem_error_cm(item) == 0.0


def test_sign_says_longer_or_shorter() -> None:
    longer = HemItem("l", "ONE_PIECE", 105, None, 170, 60, 1560, 1560 - 10 / 170 * 1500)
    e = hem_error_cm(longer)
    assert e is not None and e > 20  # the image's hem is 24 cm lower: drawn too long


def test_report_on_the_sample() -> None:
    report = run_file(SAMPLE, tolerance_cm=3.0)
    assert report.items == 4 and report.skipped == 1  # the bag has no plan
    assert report.mean_abs_cm is not None and report.within_tolerance is not None
    assert 0 < report.within_tolerance < 1  # the long manteau is off on purpose
    assert abs(report.errors["manteau-long-off"]) > 3
    assert abs(report.errors["shirt-172"]) <= 3


def test_report_names_the_prompt_versions() -> None:
    assert run_file(SAMPLE).prompt_versions == ("consumer_tryon/default@2",)
