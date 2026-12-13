"""Colour maths for the colour QC check (docs/03 §4): sRGB → CIELAB (D65) and CIEDE2000.
numpy only; formulas from Sharma, Wu, Dalal (2005)."""

import numpy as np
from numpy.typing import NDArray
from PIL import Image

FloatArray = NDArray[np.float64]

_M = np.array(
    [
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.0721750],
        [0.0193339, 0.1191920, 0.9503041],
    ]
)
_WHITE = np.array([0.95047, 1.0, 1.08883])


def rgb_to_lab(rgb: FloatArray) -> FloatArray:
    """(..., 3) sRGB in 0..255 → (..., 3) Lab."""
    c = np.clip(rgb / 255.0, 0, 1)
    linear = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    xyz = linear @ _M.T / _WHITE
    eps, kappa = 216 / 24389, 24389 / 27
    f = np.where(xyz > eps, np.cbrt(xyz), (kappa * xyz + 16) / 116)
    lab = np.empty_like(f)
    lab[..., 0] = 116 * f[..., 1] - 16
    lab[..., 1] = 500 * (f[..., 0] - f[..., 1])
    lab[..., 2] = 200 * (f[..., 1] - f[..., 2])
    return lab


def ciede2000(lab1: FloatArray, lab2: FloatArray) -> float:
    """CIEDE2000 colour difference of two Lab colours (kL = kC = kH = 1)."""
    l1, a1, b1 = (float(v) for v in lab1)
    l2, a2, b2 = (float(v) for v in lab2)
    c1, c2 = np.hypot(a1, b1), np.hypot(a2, b2)
    c_bar = (c1 + c2) / 2
    g = 0.5 * (1 - np.sqrt(c_bar**7 / (c_bar**7 + 25**7)))
    a1p, a2p = (1 + g) * a1, (1 + g) * a2
    c1p, c2p = np.hypot(a1p, b1), np.hypot(a2p, b2)
    h1p = np.degrees(np.arctan2(b1, a1p)) % 360
    h2p = np.degrees(np.arctan2(b2, a2p)) % 360

    dlp = l2 - l1
    dcp = c2p - c1p
    if c1p * c2p == 0:
        dhp = 0.0
    elif abs(h2p - h1p) <= 180:
        dhp = h2p - h1p
    elif h2p - h1p > 180:
        dhp = h2p - h1p - 360
    else:
        dhp = h2p - h1p + 360
    dHp = 2 * np.sqrt(c1p * c2p) * np.sin(np.radians(dhp / 2))  # noqa: N806 - CIE notation

    lp_bar = (l1 + l2) / 2
    cp_bar = (c1p + c2p) / 2
    if c1p * c2p == 0:
        hp_bar = h1p + h2p
    elif abs(h1p - h2p) <= 180:
        hp_bar = (h1p + h2p) / 2
    elif h1p + h2p < 360:
        hp_bar = (h1p + h2p + 360) / 2
    else:
        hp_bar = (h1p + h2p - 360) / 2
    t = (
        1
        - 0.17 * np.cos(np.radians(hp_bar - 30))
        + 0.24 * np.cos(np.radians(2 * hp_bar))
        + 0.32 * np.cos(np.radians(3 * hp_bar + 6))
        - 0.20 * np.cos(np.radians(4 * hp_bar - 63))
    )
    d_theta = 30 * np.exp(-(((hp_bar - 275) / 25) ** 2))
    rc = 2 * np.sqrt(cp_bar**7 / (cp_bar**7 + 25**7))
    sl = 1 + 0.015 * (lp_bar - 50) ** 2 / np.sqrt(20 + (lp_bar - 50) ** 2)
    sc = 1 + 0.045 * cp_bar
    sh = 1 + 0.015 * cp_bar * t
    rt = -np.sin(np.radians(2 * d_theta)) * rc
    return float(
        np.sqrt((dlp / sl) ** 2 + (dcp / sc) ** 2 + (dHp / sh) ** 2 + rt * (dcp / sc) * (dHp / sh))
    )


def _border(rgb: FloatArray) -> FloatArray:
    return np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])


def normalise_light(rgb: FloatArray, max_chroma: float = 15) -> FloatArray:
    """Light normalisation (docs/03 §4): white balance on the image border, assumed to be a
    near-neutral background. Removes a colour cast of the lighting, keeps exposure. A coloured
    border is left alone. [PROVISIONAL, Decision Q89]"""
    border = np.median(_border(rgb), axis=0)
    lab = rgb_to_lab(border)
    if np.hypot(lab[1], lab[2]) > max_chroma or border.min() < 1:
        return rgb
    gains = border.mean() / border
    return np.clip(rgb * gains, 0, 255)


def as_rgb(image: Image.Image, side: int = 256) -> FloatArray:
    small = image.convert("RGB")
    small.thumbnail((side, side))
    return np.asarray(small, dtype=np.float64)


def foreground(rgb: FloatArray, min_share: float = 0.05) -> FloatArray:
    """Garment pixels of a product photo: pixels far (ΔE76 > 12) from the median border colour.
    Falls back to every pixel when the foreground is tiny."""
    bg = rgb_to_lab(np.median(_border(rgb), axis=0))
    lab = rgb_to_lab(rgb)
    mask = np.linalg.norm(lab - bg, axis=-1) > 12
    if mask.mean() < min_share:
        return rgb.reshape(-1, 3)
    return rgb[mask]


def centre_region(rgb: FloatArray) -> FloatArray:
    """Where a dressed garment sits without a parsing model: middle half width, 30%-70% height.
    [PROVISIONAL, Decision Q89]"""
    h, w = rgb.shape[:2]
    return rgb[int(h * 0.3) : int(h * 0.7), int(w * 0.25) : int(w * 0.75)].reshape(-1, 3)


# Face-anchored garment band (2026-12-13, Holiday golden set): without a parsing model the garment
# is found from the face. Rows start/end below the chin and the half width are in face heights.
# On 50 grok-imagine-2 outputs reviewed by eye the band gave ΔE <= 5.5 for 18 of 19 right garments
# and >= 11.7 for 27 of 31 wrong ones (centre_region: 5 to 80 for both). [PROVISIONAL]
BANDS: dict[str, tuple[float, float, float]] = {
    "TOP": (0.4, 2.6, 1.0),
    "BOTTOM": (4.2, 6.0, 0.7),
    "SHORTS": (3.2, 4.4, 0.7),
}


def band_part(category: str | None) -> str | None:
    """Which band holds a garment of this category; None when no band is known (dress, set…)."""
    if not category:
        return None
    if category == "bottom.shorts":
        return "SHORTS"
    head = category.split(".", 1)[0]
    if head == "bottom":
        return "BOTTOM"
    if head in ("top", "outer"):
        return "TOP"
    return None


def face_band(
    image: Image.Image, face_box: tuple[float, float, float, float], part: str
) -> FloatArray | None:
    """Pixels of the band below the face (x, y, w, h); None when the band is cut off by the
    image edge (less than half a face height left)."""
    x, y, w, h = face_box
    start, end, half = BANDS[part]
    cx = x + w / 2
    left, right = max(0, int(cx - half * h)), min(image.width, int(cx + half * h))
    top, bottom = int(y + h + start * h), min(image.height, int(y + h + end * h))
    if bottom - top < h * 0.5 or right - left < h * 0.5:
        return None
    return as_rgb(image.crop((left, top, right, bottom))).reshape(-1, 3)


def typical_lab(pixels: FloatArray) -> FloatArray:
    """Lab of the per-channel median: robust to the few non-garment pixels (seams, background,
    skin) a region without a parsing model still contains."""
    return rgb_to_lab(np.median(pixels, axis=0))
