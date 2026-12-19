"""Refuse obvious edits outside the requested garment. No output pixels are modified."""

from collections.abc import Callable

import numpy as np
from PIL import Image

from ai_worker.qc.backends import Face, align_face
from ai_worker.qc.checks import QcInput, QcResult
from ai_worker.qc.color import band_part
from ai_worker.qc.config import FacePreservation


def _distance(before: np.ndarray, after: np.ndarray, start: int, end: int) -> float:
    # Search a small offset to tolerate minor reframing. Require the same offset for
    # the whole patch rather than matching each pixel to an arbitrary neighbour.
    patch = before[start:end, 42:78]
    return min(
        float(np.abs(patch - after[start + y : end + y, 42 + x : 78 + x]).mean())
        for y in range(-9, 10)
        for x in range(-4, 5)
    )


def _portrait(image: Image.Image, face: Face) -> np.ndarray:
    aligned = align_face(image, face.landmarks).resize((32, 32))
    return np.asarray(aligned, dtype=np.float32)[10:27, 7:25]


def preservation_checks(
    source: QcInput,
    output: Image.Image,
    locate: Callable[[Image.Image], Face | None],
    limits: FacePreservation,
) -> list[QcResult]:
    """Additional vetoes after SFace passes. Context uses the previous layer, never
    the original clothes when a shopper is already wearing an earlier layer."""
    if source.person is None:
        return []
    ref, got = locate(source.person), locate(output)
    if ref is None or got is None:
        return [QcResult("face_appearance", "hard", "FAIL", detail="face unavailable")]
    delta = float(np.abs(_portrait(source.person, ref) - _portrait(output, got)).mean())
    results = [
        QcResult(
            "face_appearance",
            "hard",
            "PASS" if delta <= limits.appearance_max else "FAIL",
            round(delta, 2),
            f"<= {limits.appearance_max}",
        )
    ]
    scene = source.scene
    part = band_part(source.structured.get("category"))
    if scene is None or part is None:
        return results
    # Heuristic only for centred full-length portraits. No assumption about shoe
    # position on a half-body portrait, off-centre selfie or close-up.
    x, y, w, h = ref.box
    if (
        h > source.person.height * 0.13
        or (y + h) > source.person.height * 0.26
        or abs((x + w / 2) / source.person.width - 0.5) > 0.10
    ):
        results.append(QcResult("outfit_context", "hard", "SKIPPED", detail="framing"))
        return results
    before, after = [np.asarray(im.resize((120, 180)), dtype=np.float32) for im in (scene, output)]
    if source.garment is not None:
        # Same-colour outfits can pass colour QC even if the provider just
        # re-encodes its input. Compare against the most recent layer only.
        bounds = (44, 68) if part == "TOP" else (107, 135)
        change = _distance(before, after, *bounds)
        results.append(
            QcResult(
                "garment_change",
                "hard",
                "PASS" if change >= limits.garment_change_min else "FAIL",
                round(change, 2),
                f">= {limits.garment_change_min}",
                detail=part,
            )
        )
    regions = {"lower_frame": (155, 171)}
    if part == "TOP":
        regions["trousers"] = (107, 135)
    else:
        regions["torso"] = (44, 68)
    distances = {name: _distance(before, after, *bounds) for name, bounds in regions.items()}
    region = max(distances, key=distances.__getitem__)
    score = distances[region]
    results.append(
        QcResult(
            "outfit_context",
            "hard",
            "PASS" if score <= limits.context_max else "FAIL",
            round(score, 2),
            f"<= {limits.context_max}",
            detail=region,
        )
    )
    return results
