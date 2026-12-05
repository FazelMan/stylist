"""Output normalisation (docs/03 §1.3; Decision Q12): 2:3, at least 1024x1536, padded with the
dominant edge colour (never cropped, so no part of the garment is lost), stored as WebP.

Provider provenance metadata (C2PA manifest, XMP) is never stripped (CLAUDE.md rule 8): an output
that carries it is stored byte for byte, unconverted."""

import hashlib
import io
from dataclasses import dataclass

import numpy as np
from PIL import Image

TARGET_RATIO = (2, 3)
MIN_SIZE = (1024, 1536)
# C2PA manifests live in JUMBF boxes ("jumb", label "c2pa"); XMP has its namespace URI.
_PROVENANCE_MARKERS = (b"c2pa", b"jumb", b"http://ns.adobe.com/xap/1.0/")
_CONTENT_TYPES = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}


@dataclass(frozen=True)
class StoredOutput:
    data: bytes
    content_type: str
    extension: str
    width: int
    height: int
    sha256: str
    provenance_kept: bool


def has_provenance(data: bytes) -> bool:
    return any(marker in data for marker in _PROVENANCE_MARKERS)


def _edge_colour(image: Image.Image) -> tuple[int, int, int]:
    arr = np.asarray(image)
    border = np.concatenate([arr[0], arr[-1], arr[:, 0], arr[:, -1]])
    r, g, b = (int(v) for v in np.median(border, axis=0))
    return r, g, b


def normalise(data: bytes) -> StoredOutput:
    with Image.open(io.BytesIO(data)) as probe:
        probe.load()
        fmt = probe.format or "PNG"
        image = probe.convert("RGB")
    if has_provenance(data) and fmt in _CONTENT_TYPES:
        return StoredOutput(
            data,
            _CONTENT_TYPES[fmt],
            fmt.lower().replace("jpeg", "jpg"),
            image.width,
            image.height,
            hashlib.sha256(data).hexdigest(),
            provenance_kept=True,
        )
    w, h = image.size
    # Pad to exactly 2:3 around the original (smallest 2k x 3k canvas that holds it).
    k = max(-(-w // TARGET_RATIO[0]), -(-h // TARGET_RATIO[1]))
    cw, ch = k * TARGET_RATIO[0], k * TARGET_RATIO[1]
    if (cw, ch) != (w, h):
        canvas = Image.new("RGB", (cw, ch), _edge_colour(image))
        canvas.paste(image, ((cw - w) // 2, (ch - h) // 2))
        image = canvas
    if image.width < MIN_SIZE[0]:
        image = image.resize(MIN_SIZE, Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    image.save(buf, "WEBP", quality=92, method=4)
    out = buf.getvalue()
    return StoredOutput(
        out, "image/webp", "webp", image.width, image.height, hashlib.sha256(out).hexdigest(), False
    )
