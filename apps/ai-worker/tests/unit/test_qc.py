"""QC on prepared sample images (acceptance 5: pass, borderline, reject) and the decision table
of docs/03 §4. Fixtures: tests/fixtures/qc (garment on white; dressed outputs on grey)."""

from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from ai_worker.qc import (
    Decision,
    QcInput,
    QcOutput,
    QcResult,
    QualityControl,
    decide,
    load_qc_config,
)
from ai_worker.qc.color import ciede2000, rgb_to_lab

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "qc"
QC_CONFIG = load_qc_config()


def fixture(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def garment() -> Image.Image:
    return Image.open(FIXTURES / "garment_red.png").convert("RGB")


class FixedBackend:
    available = True

    def __init__(self, score: float) -> None:
        self._score = score

    def score(self, qc_in: QcInput, out: QcOutput) -> float:
        return self._score


@pytest.fixture
def qc() -> QualityControl:
    return QualityControl(QC_CONFIG)


@pytest.mark.parametrize(
    ("name", "color_verdict", "studio_status"),
    [
        ("output_pass.png", "PASS", "SUCCEEDED"),
        ("output_warm_light.png", "PASS", "SUCCEEDED"),  # light normalisation
        ("output_borderline.png", "BORDERLINE", "NEEDS_REVIEW"),
        ("output_reject.png", "FAIL", None),
    ],
)
def test_color_on_samples(
    qc: QualityControl, name: str, color_verdict: str, studio_status: str | None
) -> None:
    ev = qc.evaluate(QcInput(garment=garment()), (fixture(name),))
    color = next(r for r in ev.results if r.check == "color_delta_e")
    assert color.verdict == color_verdict
    assert ev.decision.status == studio_status
    assert ev.hard_fail is (color_verdict == "FAIL")


def test_tryon_borderline_is_delivered_with_label(qc: QualityControl) -> None:
    ev = qc.evaluate(QcInput(garment=garment(), mode="tryon"), (fixture("output_borderline.png"),))
    assert ev.decision == Decision(
        "BORDERLINE", "SUCCEEDED", hard_fail=False, label="DETAILS_MAY_DIFFER"
    )


def test_small_output_fails_validity(qc: QualityControl) -> None:
    ev = qc.evaluate(QcInput(garment=garment()), (fixture("output_too_small.png"),))
    valid = next(r for r in ev.results if r.check == "output_valid")
    assert valid.verdict == "FAIL" and ev.hard_fail


@pytest.mark.parametrize(
    ("size", "verdict"),
    [((1024, 1536), "PASS"), ((1024, 1024), "PASS"), ((1536, 1024), "FAIL"), ((600, 1800), "FAIL")],
)
def test_output_aspect_ratio(qc: QualityControl, size: tuple[int, int], verdict: str) -> None:
    import io

    buf = io.BytesIO()
    Image.new("RGB", size, (128, 128, 128)).save(buf, "PNG")
    ev = qc.evaluate(QcInput(garment=None), (buf.getvalue(),))
    valid = next(r for r in ev.results if r.check == "output_valid")
    assert valid.verdict == verdict


def test_corrupt_output_fails(qc: QualityControl) -> None:
    ev = qc.evaluate(QcInput(garment=garment()), (b"not an image",))
    assert ev.hard_fail
    assert {r.check for r in ev.results if r.verdict == "FAIL"} >= {"output_valid"}


def test_best_candidate_is_chosen(qc: QualityControl) -> None:
    images = (
        fixture("output_reject.png"),
        fixture("output_borderline.png"),
        fixture("output_pass.png"),
    )
    ev = qc.evaluate(QcInput(garment=garment()), images)
    assert ev.chosen == 2 and ev.decision.verdict == "PASS"
    assert len(ev.candidates) == 3


def test_mask_selects_the_garment_region(qc: QualityControl) -> None:
    # A mask on the background makes the comparison use grey, not the red garment.
    mask = Image.new("L", (1024, 1536), 0)
    mask.paste(255, (0, 0, 100, 100))
    ev = qc.evaluate(QcInput(garment=garment(), mask=mask), (fixture("output_pass.png"),))
    assert next(r for r in ev.results if r.check == "color_delta_e").verdict == "FAIL"


def test_model_checks_are_skipped_without_licensed_backend(qc: QualityControl) -> None:
    qc_in = QcInput(
        garment=garment(),
        person=garment(),
        structured={"lengthCm": 60, "legShape": "WIDE"},
        mode="tryon",
    )
    results = qc.run(qc_in, QcOutput.from_bytes(fixture("output_pass.png")))
    skipped = {r.check for r in results if r.verdict == "SKIPPED"}
    assert skipped == {
        "garment_similarity",
        "top_length",
        "leg_shape",
        "face_preservation",
        "logo_text",
        "safety",
    }
    assert sorted(qc.missing_hard_backends()) == [
        "face_preservation",
        "leg_shape",
        "safety",
        "top_length",
    ]


def test_nsfw_backend_blocks_content() -> None:
    qc = QualityControl(QC_CONFIG, {"safety": FixedBackend(0.9)})
    ev = qc.evaluate(QcInput(garment=garment()), (fixture("output_pass.png"),))
    assert ev.decision.hard_fail and ev.decision.blocked


def test_soft_similarity_borderline_needs_review() -> None:
    qc = QualityControl(QC_CONFIG, {"garment_similarity": FixedBackend(0.7)})
    ev = qc.evaluate(QcInput(garment=garment()), (fixture("output_pass.png"),))
    assert ev.decision.status == "NEEDS_REVIEW"


def test_face_change_rejects_tryon() -> None:
    qc = QualityControl(QC_CONFIG, {"face_preservation": FixedBackend(0.3)})
    ev = qc.evaluate(
        QcInput(garment=garment(), person=garment(), mode="tryon"), (fixture("output_pass.png"),)
    )
    assert ev.hard_fail and not ev.decision.blocked


@pytest.mark.parametrize(
    ("leg_shape", "severity"), [("WIDE", "hard"), ("STRAIGHT", "hard"), ("SKINNY", "soft")]
)
def test_leg_shape_severity(leg_shape: str, severity: str) -> None:
    qc = QualityControl(QC_CONFIG, {"leg_shape": FixedBackend(0.5)})
    results = qc.run(
        QcInput(garment=garment(), structured={"legShape": leg_shape}),
        QcOutput.from_bytes(fixture("output_pass.png")),
    )
    leg = next(r for r in results if r.check == "leg_shape")
    assert leg.verdict == "FAIL" and leg.severity == severity


def test_top_length_hard_only_with_recorded_length() -> None:
    qc = QualityControl(QC_CONFIG, {"top_length": FixedBackend(0.4)})
    out = QcOutput.from_bytes(fixture("output_pass.png"))
    soft = qc.run(QcInput(garment=garment(), structured={"lengthClass": "CROP"}), out)
    hard = qc.run(QcInput(garment=garment(), structured={"lengthCm": 45}), out)
    assert next(r for r in soft if r.check == "top_length").severity == "soft"
    assert next(r for r in hard if r.check == "top_length").severity == "hard"


# ---------- decision table (docs/03 §4) ----------


def r(check: str, severity: str, verdict: str) -> QcResult:
    return QcResult(check, severity, verdict)  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("results", "mode", "expected"),
    [
        ([r("a", "hard", "PASS"), r("b", "soft", "PASS")], "studio", ("PASS", "SUCCEEDED", None)),
        ([r("a", "hard", "PASS"), r("b", "soft", "PASS")], "tryon", ("PASS", "SUCCEEDED", None)),
        (
            [r("a", "hard", "PASS"), r("b", "soft", "BORDERLINE")],
            "studio",
            ("BORDERLINE", "NEEDS_REVIEW", None),
        ),
        (
            [r("a", "hard", "PASS"), r("b", "soft", "BORDERLINE")],
            "tryon",
            ("BORDERLINE", "SUCCEEDED", "DETAILS_MAY_DIFFER"),
        ),
        ([r("a", "hard", "FAIL"), r("b", "soft", "PASS")], "studio", ("FAIL", None, None)),
        ([r("a", "hard", "FAIL")], "tryon", ("FAIL", None, None)),
        (
            [r("a", "hard", "SKIPPED"), r("b", "soft", "SKIPPED")],
            "studio",
            ("PASS", "SUCCEEDED", None),
        ),
    ],
)
def test_decision_table(
    results: list[QcResult], mode: str, expected: tuple[str, str | None, str | None]
) -> None:
    d = decide(results, mode)  # type: ignore[arg-type]
    assert (d.verdict, d.status, d.label) == expected
    assert d.hard_fail is (expected[0] == "FAIL")


# ---------- CIEDE2000 reference values (Sharma et al. 2005, table 1) ----------


@pytest.mark.parametrize(
    ("lab1", "lab2", "expected"),
    [
        ((50.0, 2.6772, -79.7751), (50.0, 0.0, -82.7485), 2.0425),
        ((50.0, -1.3802, -84.2814), (50.0, 0.0, -82.7485), 1.0000),
        ((50.0, 2.5, 0.0), (73.0, 25.0, -18.0), 27.1492),
        ((22.7233, 20.0904, -46.6940), (23.0331, 14.9730, -42.5619), 2.0373),
    ],
)
def test_ciede2000_reference(
    lab1: tuple[float, ...], lab2: tuple[float, ...], expected: float
) -> None:
    assert ciede2000(np.array(lab1), np.array(lab2)) == pytest.approx(expected, abs=1e-4)


def test_rgb_to_lab_white() -> None:
    assert rgb_to_lab(np.array([255.0, 255.0, 255.0])) == pytest.approx([100, 0, 0], abs=1e-2)
