"""Validation and derivatives of an uploaded image (docs/03 §2: Pillow, real MIME, at least 512px
on the short side, at most 15 MB, EXIF removed). Pure: bytes in, bytes out."""

import hashlib
import io
from dataclasses import dataclass

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_BYTES = 15 * 1024 * 1024
MIN_SHORT_SIDE = 512
# Far above any product photo; refuses decompression bombs before decoding.
MAX_PIXELS = 60_000_000
DERIVATIVE_WIDTHS = (400, 1200)

_FORMATS = {
    "JPEG": ("jpg", "image/jpeg"),
    "PNG": ("png", "image/png"),
    "WEBP": ("webp", "image/webp"),
}


class MediaRejected(Exception):  # noqa: N818 - domain name, carries the code shown to the seller
    """The file is not an acceptable image; `code` is stored in Job.errorCode (Decision Q63)."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Derivative:
    width: int
    height: int
    data: bytes


@dataclass(frozen=True)
class ProcessedImage:
    extension: str
    content_type: str
    width: int
    height: int
    original: bytes
    sha256: str
    derivatives: dict[int, Derivative]


def _open(data: bytes) -> Image.Image:
    try:
        probe = Image.open(io.BytesIO(data))
        fmt = probe.format
        if fmt not in _FORMATS:
            raise MediaRejected("IMAGE_TYPE_UNSUPPORTED")
        if probe.width * probe.height > MAX_PIXELS:
            raise MediaRejected("IMAGE_TOO_LARGE")
        probe.verify()
        image = Image.open(io.BytesIO(data))
        image.load()
    except MediaRejected:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        raise MediaRejected("IMAGE_CORRUPT") from None
    return image


def _flatten(image: Image.Image, keep_alpha: bool) -> Image.Image:
    has_alpha = image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info)
    if keep_alpha and has_alpha:
        return image.convert("RGBA")
    if image.mode != "RGB":
        return image.convert("RGB")
    return image


def process_image(data: bytes) -> ProcessedImage:
    """Validates and re-encodes an upload: orientation applied, EXIF dropped (the ICC color profile
    is kept so garment colors stay true), WebP copies at 400 and 1200 px width (never upscaled)."""
    if len(data) > MAX_BYTES:
        raise MediaRejected("IMAGE_TOO_LARGE")
    image = _open(data)
    fmt = image.format or ""
    icc = image.info.get("icc_profile")
    try:
        image = ImageOps.exif_transpose(image)
    except (OSError, ValueError, SyntaxError):
        raise MediaRejected("IMAGE_CORRUPT") from None
    width, height = image.size
    if min(width, height) < MIN_SHORT_SIDE:
        raise MediaRejected("IMAGE_TOO_SMALL")

    extension, content_type = _FORMATS[fmt]
    extra = {"icc_profile": icc} if icc else {}
    buf = io.BytesIO()
    if fmt == "JPEG":
        _flatten(image, keep_alpha=False).save(buf, "JPEG", quality=95, optimize=True, **extra)
    elif fmt == "PNG":
        _flatten(image, keep_alpha=True).save(buf, "PNG", optimize=True, **extra)
    else:
        _flatten(image, keep_alpha=True).save(buf, "WEBP", quality=95, method=4, **extra)
    original = buf.getvalue()

    derivatives: dict[int, Derivative] = {}
    source = _flatten(image, keep_alpha=True)
    for target in DERIVATIVE_WIDTHS:
        if width > target:
            size = (target, max(1, round(height * target / width)))
            copy = source.resize(size, Image.Resampling.LANCZOS)
        else:
            copy = source
        out = io.BytesIO()
        copy.save(out, "WEBP", quality=85, method=4, **extra)
        derivatives[target] = Derivative(copy.width, copy.height, out.getvalue())

    return ProcessedImage(
        extension=extension,
        content_type=content_type,
        width=width,
        height=height,
        original=original,
        sha256=hashlib.sha256(original).hexdigest(),
        derivatives=derivatives,
    )
