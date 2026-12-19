"""Conservative, local preflight. Analyse only the face, never overall skin colour."""

import numpy as np
from PIL import Image

from ai_worker.qc.backends import Face


def portrait_problem(person: Image.Image, face: Face) -> str | None:
    x, y, w, h = face.box
    if min(w, h) < 44:
        return "FACE_SMALL"
    left, right, nose = face.landmarks[:3]
    span = abs(float(right[0] - left[0]))
    if (
        span < w * 0.21
        or abs(float(right[1] - left[1])) > span * 0.42
        or abs(float(nose[0] - (left[0] + right[0]) / 2)) > span * 0.54
    ):
        return "NOT_FACING"
    # Ignore hair, background and the outline of the jaw. Count only clipped
    # pixels at either end of the range, not a target average brightness.
    inner = person.crop((x + w * 0.12, y + h * 0.14, x + w * 0.88, y + h * 0.85))
    patch = np.asarray(inner.convert("L").resize((48, 48)), dtype=np.float32)
    if max((patch < 9).mean(), (patch > 248).mean()) > 0.38:
        return "FACE_LIGHT"
    lap = (
        4 * patch[1:-1, 1:-1]
        - patch[:-2, 1:-1]
        - patch[2:, 1:-1]
        - patch[1:-1, :-2]
        - patch[1:-1, 2:]
    )
    if float(lap.var()) < 4:
        return "FACE_BLUR"
    return None
