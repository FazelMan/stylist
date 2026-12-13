"""M4.6 (ADR 0041): product video QC frame by frame — one failed frame fails the video, a slow
colour drift between frames is caught even when each frame alone passes, a borderline frame
sends the video to review, and only a passing video gets its animated WebP."""

import io
from pathlib import Path

from PIL import Image, ImageChops

from ai_worker.ai.video import MIN_FRAMES, animated_webp, check_video
from ai_worker.qc import QcInput, QualityControl, load_qc_config

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "qc"
QC = QualityControl(load_qc_config())


def fixture(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def garment() -> Image.Image:
    return Image.open(FIXTURES / "garment_red.png").convert("RGB")


def solid(rgb: tuple[int, int, int], size: tuple[int, int] = (512, 768)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, rgb).save(buf, format="PNG")
    return buf.getvalue()


def turning(name: str, count: int) -> list[bytes]:
    """`count` frames of one sample, each moved a few pixels (a slow pan)."""
    base = Image.open(FIXTURES / name).convert("RGB")
    out = []
    for i in range(count):
        buf = io.BytesIO()
        ImageChops.offset(base, 3 * i, 0).save(buf, format="PNG")
        out.append(buf.getvalue())
    return out


def test_a_passing_video_gets_its_webp_and_every_frame_is_recorded() -> None:
    frames = turning("output_pass.png", 10)
    v = check_video(QC, QcInput(garment=garment()), frames, fps=10)
    assert v.decision.verdict == "PASS"
    assert v.decision.status == "SUCCEEDED"
    assert len(v.frames) == 10
    assert len(v.drift) == 9
    assert v.webp is not None
    with Image.open(io.BytesIO(v.webp)) as anim:
        assert anim.format == "WEBP"
        assert getattr(anim, "n_frames", 1) == 10
    trace = v.as_json()
    assert trace["verdict"] == "PASS"
    assert len(trace["frames"]) == 10


def test_one_frame_where_the_garment_changed_fails_the_whole_video() -> None:
    frames = [fixture("output_pass.png")] * 9
    frames[3] = fixture("output_reject.png")
    v = check_video(QC, QcInput(garment=garment()), frames)
    assert v.decision.hard_fail
    assert v.failed_frame == 3
    assert v.webp is None


def test_a_colour_drift_between_frames_is_caught() -> None:
    # No garment reference, so no frame fails the colour check alone; the jump between frames
    # 4 and 5 (red to dark red) is far above the colour pass limit.
    frames = [solid((200, 30, 30))] * 5 + [solid((90, 10, 10))] * 5
    v = check_video(QC, QcInput(garment=None), frames)
    assert v.decision.hard_fail
    assert v.failed_frame == 5
    assert v.reason is not None and "drift" in v.reason
    assert v.webp is None


def test_a_borderline_video_goes_to_review_never_straight_out() -> None:
    frames = [fixture("output_borderline.png")] * MIN_FRAMES
    v = check_video(QC, QcInput(garment=garment()), frames)
    assert v.decision.verdict == "BORDERLINE"
    assert v.decision.status == "NEEDS_REVIEW"


def test_frame_count_and_size_limits() -> None:
    assert check_video(QC, QcInput(garment=None), [solid((50, 50, 50))] * 3).decision.hard_fail
    mixed = [solid((50, 50, 50))] * 8 + [solid((50, 50, 50), (600, 900))]
    v = check_video(QC, QcInput(garment=None), mixed)
    assert v.decision.hard_fail
    assert v.reason == "frames differ in size"


def test_animated_webp_needs_frames() -> None:
    try:
        animated_webp([], 12)
    except ValueError:
        return
    raise AssertionError("expected ValueError")
