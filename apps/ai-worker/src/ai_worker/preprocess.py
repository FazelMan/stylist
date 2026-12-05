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


def prepare_garment_image(data: bytes, limits: InputThresholds) -> PreparedImage:
    """Garment photo: file checks plus the blur and brightness rules of docs/03 §2."""
    return _prepare(data, limits, quality=True)


def prepare_person_image(data: bytes, limits: InputThresholds) -> PreparedImage:
    """Person or persona photo: file checks and EXIF removal only. The shopper-photo rules of
    docs/03 §2 (one person, pose, child detection) are PersonPhotoCheck, used from M1.9; the
    garment blur and brightness thresholds do not apply to people."""
    return _prepare(data, limits, quality=False)


def _prepare(data: bytes, limits: InputThresholds, *, quality: bool) -> PreparedImage:
    if len(data) > limits.max_bytes:
        raise InputQualityLow("too_large")
    try:
        with Image.open(io.BytesIO(data)) as probe:
            if probe.format not in _FORMATS:
                raise InputQualityLow("type")
            if probe.width * probe.height > _MAX_PIXELS:
                raise InputQualityLow("too_many_pixels")
            probe.load()
            image = ImageOps.exif_transpose(probe).convert("RGB")
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as err:
        raise InputQualityLow("corrupt") from err
    if min(image.size) < limits.min_short_side:
        raise InputQualityLow("too_small")

    grey = image.convert("L")
    grey.thumbnail((_ANALYSIS_SIDE * 4, _ANALYSIS_SIDE * 4))
    scale = _ANALYSIS_SIDE / min(grey.size)
    if scale < 1:
        grey = grey.resize((round(grey.width * scale), round(grey.height * scale)))
    arr = np.asarray(grey)
    blur = laplacian_variance(arr)
    brightness = float(arr.mean())
    # Brightness first: a very dark photo is also flat, and "dark" is the useful reason.
    if not quality:
        warnings: list[str] = []
    elif not limits.brightness_hard_min <= brightness <= limits.brightness_hard_max:
        raise InputQualityLow("dark" if brightness < limits.brightness_hard_min else "bright")
    elif blur < limits.blur_hard_min:
        raise InputQualityLow("blurry")
    else:
        warnings = []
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
