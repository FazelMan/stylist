"""M4.6 (ADR 0041): a short product video on a model, with QC on every frame.

A video is a sequence of frames. It is delivered only when
- every frame passes the same image QC as a studio photo (docs/03 §4): one hard FAIL in one frame
  fails the whole video, because a frame where the garment changed is a frame that lies;
- the garment's colour does not drift between consecutive frames by more than the colour check's
  own pass limit (CIEDE2000), so a slow change that each frame alone would pass is still caught;
- the frames have one size and their count is within limits.
The result keeps the per-frame QC (for GenerationTrace, rule 11) and, when it passes, an animated
WebP (Pillow; no new dependency). The verdict follows docs/03 §4: a borderline frame makes the
video NEEDS_REVIEW in the studio, never SUCCEEDED.

Pure: frames in, verdict and bytes out. Which provider makes the frames is the Router's business
(capability `product_video`, no route until the owner chooses a model: a paid call needs the
owner's yes).
"""

import io
import itertools
from dataclasses import dataclass, field
from typing import Any

from PIL import Image

from ai_worker.qc import Decision, QcInput, QcOutput, QcResult, QualityControl, color, decide

MIN_FRAMES = 8
MAX_FRAMES = 96


@dataclass
class VideoQc:
    decision: Decision
    # Per frame: that frame's QC results.
    frames: list[list[QcResult]]
    # CIEDE2000 of the garment colour between frame i and i + 1.
    drift: list[float]
    # Index of the first frame that failed (QC or drift), or None.
    failed_frame: int | None = None
    reason: str | None = None
    webp: bytes | None = field(default=None, repr=False)

    def as_json(self) -> dict[str, Any]:
        return {
            "verdict": self.decision.verdict,
            "failedFrame": self.failed_frame,
            "reason": self.reason,
            "drift": [round(d, 3) for d in self.drift],
            "frames": [[r.as_json() for r in f] for f in self.frames],
        }


def _fail(reason: str, frames: list[list[QcResult]], drift: list[float], at: int | None) -> VideoQc:
    result = QcResult("video", "hard", "FAIL", detail=reason)
    return VideoQc(decide([result], "studio"), frames, drift, at, reason)


def _garment_lab(image: Image.Image) -> Any:
    rgb = color.normalise_light(color.as_rgb(image))
    return color.typical_lab(color.centre_region(rgb).reshape(-1, 3))


def check_video(
    qc: QualityControl,
    qc_in: QcInput,
    frames: list[bytes],
    fps: int = 12,
) -> VideoQc:
    """QC of every frame plus the drift between frames; the WebP only when the video passes."""
    if not MIN_FRAMES <= len(frames) <= MAX_FRAMES:
        return _fail(f"frame count {len(frames)} not in {MIN_FRAMES}-{MAX_FRAMES}", [], [], None)
    outs = [QcOutput.from_bytes(f) for f in frames]
    per_frame: list[list[QcResult]] = []
    for i, out in enumerate(outs):
        results = qc.run(qc_in, out)
        per_frame.append(results)
        if decide(results, "studio").hard_fail:
            return _fail(f"frame {i} failed QC", per_frame, [], i)
    images = [o.image for o in outs if o.image is not None]
    if len({im.size for im in images}) != 1:
        return _fail("frames differ in size", per_frame, [], None)
    limit = qc.config.checks.color_delta_e.pass_max
    labs = [_garment_lab(im) for im in images]
    drift = [color.ciede2000(a, b) for a, b in itertools.pairwise(labs)]
    for i, d in enumerate(drift):
        if d > limit:
            reason = f"colour drift {d:.2f} > {limit} at frame {i + 1}"
            return _fail(reason, per_frame, drift, i + 1)
    decision = decide([r for f in per_frame for r in f], "studio")
    return VideoQc(decision, per_frame, drift, webp=animated_webp(images, fps))


def animated_webp(images: list[Image.Image], fps: int) -> bytes:
    """Frames to one looping animated WebP (lossy, quality 85)."""
    if not images:
        raise ValueError("no frames")
    buf = io.BytesIO()
    first, *rest = images
    first.save(
        buf,
        format="WEBP",
        save_all=True,
        append_images=rest,
        duration=max(1, round(1000 / max(1, fps))),
        loop=0,
        quality=85,
    )
    return buf.getvalue()
