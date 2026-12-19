"""The garment photo as it is sent for «لباس روی مدل» (ADR 0063).

Shop photos usually show the garment on a real person. The prompt says to ignore that person, but
in the 2026-12-15 measurement the fictional model came out with that person's face (4 of 4
accepted images of photos with a face: SFace 0.67 to 0.88, while unrelated personas reach at most
0.53), and with a persona the wrong face was sometimes kept. So the photo is cut at the chin: the
garment stays whole and the face never leaves the worker. QC still compares with the whole photo.
Nothing is cut when no face is found, for headwear and scarves (the head is the product), or when
the cut would take more than half of the photo."""

import io
from collections.abc import Callable

from PIL import Image

from ai_worker.ai.attributes import ENUMS
from ai_worker.qc.backends import Face


def catalog_description(facts: dict[str, str] | None) -> str:
    """Render only validated, enumerated product data in a stable order."""
    return ", ".join(
        f"{key.replace('_', ' ')} {value.lower().replace('_', ' ')}"
        for key in ("neckline", "sleeve_type", "pattern", "closure", "pockets")
        if (value := (facts or {}).get(key)) in ENUMS[key] and value != "OTHER"
    )


GARMENT_CROP_VERSION = "garment_crop@1"
# Category roots worn on or around the head.
HEAD_CATEGORIES = ("acc",)
# The detector's box ends at the chin; a little above it keeps a high collar whole.
CHIN = 0.97
MIN_KEPT = 0.5

FaceFinder = Callable[[Image.Image], Face | None]


def without_head(image: Image.Image, category: str, find_face: FaceFinder) -> bytes | None:
    """The photo below the chin as JPEG, or None when it is sent as it is."""
    if category.split(".")[0] in HEAD_CATEGORIES:
        return None
    face = find_face(image)
    if face is None:
        return None
    _, y, _, h = face.box
    top = round(y + h * CHIN)
    if top <= 0 or image.height - top < image.height * MIN_KEPT:
        return None
    out = io.BytesIO()
    image.convert("RGB").crop((0, top, image.width, image.height)).save(out, "JPEG", quality=95)
    return out.getvalue()
