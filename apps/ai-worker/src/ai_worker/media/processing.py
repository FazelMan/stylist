"""Validation and derivatives of an uploaded image (docs/03 §2: Pillow, real MIME, at most 15 MB,
EXIF removed; any width and height, ADR 0085). Pure: bytes in, bytes out."""

import hashlib
import io
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageFilter, ImageOps, ImageStat, UnidentifiedImageError

from ai_worker.ai.photo_finish import (
    insert_segments,
    jumbf_from_app11,
    provenance_segments,
    webp_with_c2pa,
    xmp_packet,
)

MAX_BYTES = 15 * 1024 * 1024
# Far above any product photo; refuses decompression bombs before decoding.
MAX_PIXELS = 60_000_000
DERIVATIVE_WIDTHS = (400, 1200)
# Social kit (phase-1 M1.4 task 5, Decision Q74): name → output size.
SOCIAL_SIZES = {"square": (1080, 1080), "story": (1080, 1920)}
# Below this share of the image kept, a crop would cut the garment: pad instead.
MIN_CROP_SHARE = 0.6
_ENERGY_SIDE = 256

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
    social: dict[str, Derivative]
    phash: str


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


def process_image(data: bytes, keep_provenance: bool = False) -> ProcessedImage:
    """Validates and re-encodes an upload: orientation applied, EXIF dropped (the ICC color profile
    is kept so garment colors stay true), WebP copies at 400 and 1200 px width (never upscaled).

    `keep_provenance` (AI-generated media only, CLAUDE.md rule 8): the provider's XMP and C2PA
    are copied into every output: JPEG segments as they were, XMP and a "C2PA" chunk in WebP.
    A seller's own photo never keeps its metadata (it may hold a location or a name)."""
    if len(data) > MAX_BYTES:
        raise MediaRejected("IMAGE_TOO_LARGE")
    segments = provenance_segments(data) if keep_provenance else []
    xmp = xmp_packet(segments)
    jumbf = jumbf_from_app11(segments)
    image = _open(data)
    fmt = image.format or ""
    icc = image.info.get("icc_profile")
    try:
        image = ImageOps.exif_transpose(image)
    except (OSError, ValueError, SyntaxError):
        raise MediaRejected("IMAGE_CORRUPT") from None
    width, height = image.size

    extension, content_type = _FORMATS[fmt]
    extra: dict[str, bytes] = {"icc_profile": icc} if icc else {}
    webp_extra = {**extra, "xmp": xmp} if xmp else extra

    def signed_jpeg(jpeg: bytes) -> bytes:
        return insert_segments(jpeg, segments)

    def signed_webp(webp: bytes) -> bytes:
        return webp_with_c2pa(webp, jumbf)

    buf = io.BytesIO()
    if fmt == "JPEG":
        _flatten(image, keep_alpha=False).save(buf, "JPEG", quality=95, optimize=True, **extra)
    elif fmt == "PNG":
        _flatten(image, keep_alpha=True).save(buf, "PNG", optimize=True, **extra)
    else:
        _flatten(image, keep_alpha=True).save(buf, "WEBP", quality=95, method=4, **webp_extra)
    original = buf.getvalue()
    if fmt == "JPEG":
        original = signed_jpeg(original)
    elif fmt == "WEBP":
        original = signed_webp(original)

    derivatives: dict[int, Derivative] = {}
    source = _flatten(image, keep_alpha=True)
    for target in DERIVATIVE_WIDTHS:
        if width > target:
            size = (target, max(1, round(height * target / width)))
            copy = source.resize(size, Image.Resampling.LANCZOS)
        else:
            copy = source
        out = io.BytesIO()
        copy.save(out, "WEBP", quality=85, method=4, **webp_extra)
        derivatives[target] = Derivative(copy.width, copy.height, signed_webp(out.getvalue()))

    social = {}
    for name, size in SOCIAL_SIZES.items():
        crop = _social(source, size)
        social[name] = Derivative(crop.width, crop.height, signed_jpeg(crop.data))

    return ProcessedImage(
        extension=extension,
        content_type=content_type,
        width=width,
        height=height,
        original=original,
        sha256=hashlib.sha256(original).hexdigest(),
        derivatives=derivatives,
        social=social,
        phash=perceptual_hash(source),
    )


_DCT_SIZE = 32
_HASH_SIZE = 8


def _dct_matrix(n: int) -> np.ndarray:
    k = np.arange(n).reshape(-1, 1)
    i = np.arange(n).reshape(1, -1)
    m = np.cos(np.pi * (2 * i + 1) * k / (2 * n)) * np.sqrt(2 / n)
    m[0, :] = np.sqrt(1 / n)
    return m


_DCT = _dct_matrix(_DCT_SIZE)


def perceptual_hash(image: Image.Image) -> str:
    """64-bit DCT perceptual hash as 16 hex digits (cross-shop dedup, phase-2 M2.1 task 6).

    Grayscale 32x32, 2-D DCT-II, the 8x8 lowest frequencies, one bit per coefficient above their
    median. Resizing, re-encoding and small color shifts keep the hash within a few bits."""
    gray = image.convert("L").resize((_DCT_SIZE, _DCT_SIZE), Image.Resampling.LANCZOS)
    pixels = np.asarray(gray, dtype=np.float64)
    low = (_DCT @ pixels @ _DCT.T)[:_HASH_SIZE, :_HASH_SIZE]
    bits = (low > np.median(low)).flatten()
    value = 0
    for bit in bits:
        value = (value << 1) | int(bit)
    return f"{value:016x}"


def _edge_profile(image: Image.Image, axis: str) -> list[float]:
    """Edge energy per column (axis="x") or row (axis="y") of a small grayscale copy: a plain
    background has none, the garment's seams, folds and print have a lot."""
    small = image.convert("L")
    small.thumbnail((_ENERGY_SIDE, _ENERGY_SIDE))
    edges = small.filter(ImageFilter.FIND_EDGES)
    w, h = edges.size
    px = list(edges.get_flattened_data())
    if axis == "x":
        return [float(sum(px[y * w + x] for y in range(h))) for x in range(w)]
    return [float(sum(px[y * w : (y + 1) * w])) for y in range(h)]


def _best_offset(profile: list[float], window: int) -> int:
    """Start of the `window`-long run with the most energy (ties: the most central one)."""
    n = len(profile)
    window = max(1, min(window, n))
    run = sum(profile[:window])
    best, best_at = run, 0
    center = (n - window) / 2
    for start in range(1, n - window + 1):
        run += profile[start + window - 1] - profile[start - 1]
        if run > best or (run == best and abs(start - center) < abs(best_at - center)):
            best, best_at = run, start
    return best_at


def _border_color(image: Image.Image) -> tuple[int, int, int]:
    """Average color of the outer ring, used to pad (usually the studio background)."""
    rgb = image.convert("RGB")
    w, h = rgb.size
    ring = max(1, min(w, h) // 50)
    boxes = [(0, 0, w, ring), (0, h - ring, w, h), (0, 0, ring, h), (w - ring, 0, w, h)]
    means = [ImageStat.Stat(rgb.crop(b)).mean for b in boxes]
    return tuple(round(sum(m[i] for m in means) / len(means)) for i in range(3))  # type: ignore[return-value]


def smart_crop(image: Image.Image, size: tuple[int, int]) -> Image.Image:
    """Fits `image` to `size` without AI (Decision Q74): crops along the long axis to the window
    with the most edge energy; if that would keep less than MIN_CROP_SHARE, pads with the border
    color instead so the garment is never cut."""
    tw, th = size
    w, h = image.size
    target = tw / th
    rgb = image.convert("RGB") if image.mode != "RGB" else image
    if abs(w / h - target) < 1e-3:
        return rgb.resize(size, Image.Resampling.LANCZOS)
    if w / h > target:
        crop_w = round(h * target)
        if crop_w / w >= MIN_CROP_SHARE:
            profile = _edge_profile(rgb, "x")
            scale = len(profile) / w
            x = round(_best_offset(profile, round(crop_w * scale)) / scale)
            x = min(max(0, x), w - crop_w)
            return rgb.crop((x, 0, x + crop_w, h)).resize(size, Image.Resampling.LANCZOS)
    else:
        crop_h = round(w / target)
        if crop_h / h >= MIN_CROP_SHARE:
            profile = _edge_profile(rgb, "y")
            scale = len(profile) / h
            y = round(_best_offset(profile, round(crop_h * scale)) / scale)
            y = min(max(0, y), h - crop_h)
            return rgb.crop((0, y, w, y + crop_h)).resize(size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", size, _border_color(rgb))
    # Not ImageOps.contain: a very long, thin picture would round to a side of 0.
    scale = min(tw / w, th / h)
    fitted = rgb.resize(
        (min(tw, max(1, round(w * scale))), min(th, max(1, round(h * scale)))),
        Image.Resampling.LANCZOS,
    )
    canvas.paste(fitted, ((tw - fitted.width) // 2, (th - fitted.height) // 2))
    return canvas


def _social(image: Image.Image, size: tuple[int, int]) -> Derivative:
    if image.mode == "RGBA":
        flat = Image.new("RGB", image.size, (255, 255, 255))
        flat.paste(image, mask=image.getchannel("A"))
        image = flat
    out = smart_crop(image, size)
    buf = io.BytesIO()
    out.save(buf, "JPEG", quality=88, optimize=True)
    return Derivative(out.width, out.height, buf.getvalue())
