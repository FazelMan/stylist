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


class _FaceAt:
    """Face locator stand-in: one face box (x, y, w, h) per image size, none otherwise."""

    available = True

    def __init__(self, boxes: dict[tuple[int, int], tuple[float, float, float, float]]) -> None:
        self._boxes = boxes

    def largest_face(self, image: Image.Image) -> object | None:
        box = self._boxes.get(image.size)
        return None if box is None else type("F", (), {"box": box})()

    def score(self, qc_in: QcInput, out: QcOutput) -> float:
        return 0.9


def _person(top: str, legs: str, size: tuple[int, int] = (600, 900)) -> Image.Image:
    """Grey studio, a 60 px face at (270, 60), a top below it and trousers further down."""
    img = Image.new("RGB", size, (200, 200, 200))
    img.paste((225, 190, 170), (270, 60, 330, 120))
    img.paste(Image.new("RGB", (240, 230), top), (180, 130))
    img.paste(Image.new("RGB", (200, 420), legs), (200, 360))
    return img


def _png(img: Image.Image) -> bytes:
    import io

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.parametrize(
    ("category", "top", "legs", "verdict"),
    [
        ("top.shirt", "#3264c8", "#202020", "PASS"),  # same blue top, the legs do not count
        ("top.shirt", "#c83232", "#202020", "FAIL"),  # another top on the person
        ("bottom.trousers", "#c83232", "#202020", "PASS"),  # same trousers, another top
        ("bottom.trousers", "#3264c8", "#e0c040", "FAIL"),
    ],
)
def test_color_band_below_the_face(category: str, top: str, legs: str, verdict: str) -> None:
    # Garment photo worn by a model (Holiday): blue top, dark trousers; same framing as the output.
    ref = _person("#3264c8", "#202020", (500, 900))
    out = _person(top, legs)
    locator = _FaceAt({(500, 900): (270, 60, 60, 60), (600, 900): (270, 60, 60, 60)})
    qc = QualityControl(QC_CONFIG, {"color_delta_e": locator})
    ev = qc.evaluate(QcInput(garment=ref, structured={"category": category}), (_png(out),))
    color = next(r for r in ev.results if r.check == "color_delta_e")
    assert color.detail == "face band"
    assert color.verdict == verdict


def test_color_band_falls_back_to_the_centre_without_a_face() -> None:
    qc = QualityControl(QC_CONFIG, {"color_delta_e": _FaceAt({})})
    ev = qc.evaluate(
        QcInput(garment=garment(), structured={"category": "top.shirt"}),
        (fixture("output_pass.png"),),
    )
    color = next(r for r in ev.results if r.check == "color_delta_e")
    assert (color.detail, color.verdict) == ("centre", "PASS")


@pytest.mark.parametrize(
    ("category", "part"),
    [
        ("top.tshirt", "TOP"),
        ("outer.manteau", "TOP"),
        ("bottom.trousers", "BOTTOM"),
        ("bottom.shorts", "SHORTS"),
        ("dress.midi", None),
        (None, None),
    ],
)
def test_band_part(category: str | None, part: str | None) -> None:
    from ai_worker.qc.color import band_part

    assert band_part(category) == part


def test_tryon_prefers_identity_among_passing_candidates(
    monkeypatch: pytest.MonkeyPatch, qc: QualityControl
) -> None:
    def checks(q: QcInput, out: QcOutput) -> list[QcResult]:
        score, color = {b"a": (0.68, 1), b"b": (0.9, 5), b"c": (0.98, 35)}[out.data]
        return [
            QcResult("face_preservation", "hard", "PASS", score),
            QcResult("color_delta_e", "hard", "FAIL" if color > 10 else "PASS", color),
        ]

    monkeypatch.setattr(qc, "run", checks)
    images = (b"a", b"b", b"c")
    assert qc.evaluate(QcInput(garment=None, mode="tryon", person=garment()), images).chosen == 1
    assert qc.evaluate(QcInput(garment=None, mode="studio"), images).chosen == 0


def test_tryon_checks_delivery_bytes(monkeypatch: pytest.MonkeyPatch, qc: QualityControl) -> None:
    raw = fixture("output_pass.png")

    def checks(q: QcInput, out: QcOutput) -> list[QcResult]:
        return [QcResult("face_preservation", "hard", "PASS" if out.data == raw else "FAIL")]

    monkeypatch.setattr(qc, "run", checks)
    monkeypatch.setattr(qc, "find_face", lambda image: None)
    assert qc.evaluate(QcInput(garment=None, person=garment(), mode="tryon"), (raw,)).hard_fail


def test_personal_tryon_rejects_uncertain_color() -> None:
    qc = QualityControl(QC_CONFIG, {"face_preservation": FixedBackend(0.9)})
    verdict = qc.evaluate(
        QcInput(garment=garment(), person=garment(), mode="tryon"),
        (fixture("output_borderline.png"),),
    )
    assert verdict.hard_fail
    assert any(r.check == "color_delta_e" and r.verdict == "FAIL" for r in verdict.results)
