"""Preprocessing and input-quality checks before any provider call (docs/03 §2).

Garment photo: Pillow validation (real MIME, size, short side), EXIF removed, blur (variance of
the Laplacian) and mean brightness. Below the hard limits the job fails with INPUT_QUALITY_LOW
without calling a provider; below the warning limits only a warning is recorded (Decision Q88).

Shopper-photo checks (one person, pose, possible child) need local models without a license ADR
yet (Decision Q36): their interface exists, the default backend is unavailable (used in M1.9)."""

import io
from dataclasses import dataclass, field
from typing import Protocol

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from ai_worker.qc.config import InputThresholds

_FORMATS = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
_MAX_PIXELS = 60_000_000
_ANALYSIS_SIDE = 512
# A small photo is enlarged at most to this long side (ADR 0085).
_ENLARGED_LONG_SIDE = 4096


@dataclass(frozen=True)
class PreparedImage:
    data: bytes  # re-encoded PNG without EXIF
    mime: str
    image: Image.Image
    blur: float
    brightness: float
    warnings: list[str] = field(default_factory=list)


class InputQualityLow(Exception):  # noqa: N818 - carries the job errorCode
    code = "INPUT_QUALITY_LOW"

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def laplacian_variance(grey: np.ndarray) -> float:
    g = grey.astype(np.float64)
    lap = -4 * g[1:-1, 1:-1] + g[:-2, 1:-1] + g[2:, 1:-1] + g[1:-1, :-2] + g[1:-1, 2:]
    return float(lap.var())


def prepare_garment_image(
    data: bytes, limits: InputThresholds, *, any_photo: bool = False
) -> PreparedImage:
    """Garment photo: file checks plus the blur and brightness rules of docs/03 §2.

    `any_photo` (the studio tools, ADR 0085): the merchant's photo is used whatever its size,
    light or sharpness; what would have refused it becomes a warning and a small one is enlarged."""
    return _prepare(data, limits, quality=True, any_photo=any_photo)


def prepare_person_image(
    data: bytes, limits: InputThresholds, *, any_photo: bool = False
) -> PreparedImage:
    """Person or persona photo: file checks and EXIF removal only. The shopper-photo rules of
    docs/03 §2 (one person, pose, child detection) are PersonPhotoCheck, used from M1.9; the
    garment blur and brightness thresholds do not apply to people."""
    return _prepare(data, limits, quality=False, any_photo=any_photo)


def _rgb(image: Image.Image, *, white: bool) -> Image.Image:
    """`white`: a cut-out garment (transparent background) stands on white, never on black."""
    if white and (image.mode in ("RGBA", "LA") or "transparency" in image.info):
        rgba = image.convert("RGBA")
        flat = Image.new("RGB", rgba.size, "white")
        flat.paste(rgba, mask=rgba.getchannel("A"))
        return flat
    return image.convert("RGB")


def _enlarge(image: Image.Image, short_side: int) -> Image.Image:
    """Up to `short_side`, so a small panel never shrinks the model's own panel in the collage."""
    scale = min(short_side / min(image.size), _ENLARGED_LONG_SIDE / max(image.size))
    if scale > 1:
        size = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
        image = image.resize(size, Image.Resampling.LANCZOS)
    if min(image.size) >= short_side:
        return image
    # A very long, thin photo: white around it, or the collage would be a few pixels high.
    canvas = Image.new(
        "RGB", (max(image.width, short_side), max(image.height, short_side)), "white"
    )
    canvas.paste(image, ((canvas.width - image.width) // 2, (canvas.height - image.height) // 2))
    return canvas


def _prepare(
    data: bytes, limits: InputThresholds, *, quality: bool, any_photo: bool
) -> PreparedImage:
    if len(data) > limits.max_bytes:
        raise InputQualityLow("too_large")
    try:
        with Image.open(io.BytesIO(data)) as probe:
            if probe.format not in _FORMATS:
                raise InputQualityLow("type")
            if probe.width * probe.height > _MAX_PIXELS:
                raise InputQualityLow("too_many_pixels")
            probe.load()
            image = _rgb(ImageOps.exif_transpose(probe), white=any_photo)
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as err:
        raise InputQualityLow("corrupt") from err
    small = min(image.size) < limits.min_short_side
    if small and not any_photo:
        raise InputQualityLow("too_small")
    if small:
        image = _enlarge(image, limits.min_short_side)

    grey = image.convert("L")
    grey.thumbnail((_ANALYSIS_SIDE * 4, _ANALYSIS_SIDE * 4))
    scale = _ANALYSIS_SIDE / min(grey.size)
    if scale < 1:
        grey = grey.resize((round(grey.width * scale), round(grey.height * scale)))
    arr = np.asarray(grey)
    blur = laplacian_variance(arr)
    brightness = float(arr.mean())
    # Brightness first: a very dark photo is also flat, and "dark" is the useful reason.
    warnings: list[str] = ["SMALL"] if small else []
    if not quality:
        pass
    elif not (any_photo or limits.brightness_hard_min <= brightness <= limits.brightness_hard_max):
        raise InputQualityLow("dark" if brightness < limits.brightness_hard_min else "bright")
    elif not any_photo and blur < limits.blur_hard_min:
        raise InputQualityLow("blurry")
    else:
        if blur < limits.blur_warn_min:
            warnings.append("BLURRY")
        if not limits.brightness_warn_min <= brightness <= limits.brightness_warn_max:
            warnings.append("DARK" if brightness < limits.brightness_warn_min else "BRIGHT")

    buf = io.BytesIO()
    image.save(buf, "PNG")  # no EXIF: a fresh encode carries none
    return PreparedImage(
        buf.getvalue(), "image/png", image, round(blur, 2), round(brightness, 2), warnings
    )


class PersonPhotoCheck(Protocol):
    """Shopper photo: one person, full or half body, facing the camera; possible child
    (docs/03 §2). M1.9 calls it before any credit is spent."""

    available: bool

    def check(self, image: Image.Image) -> str | None:
        """None when acceptable, else a reason code."""
        ...


class UnavailablePersonPhotoCheck:
    available = False

    def check(self, image: Image.Image) -> str | None:
        raise RuntimeError("no licensed pose/face model (Decision Q36)")
