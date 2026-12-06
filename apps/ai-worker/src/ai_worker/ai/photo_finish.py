"""Local, deterministic steps of the virtual photoshoot (docs/08 §2 steps 2, 6 and 8). No AI.

- `geometry_phrase`: where the hem falls on the model, from the garment length and the model's
  height with standard body proportions (APInex has no mask, ADR 0018: the plan is a sentence).
- `correct_color`: shifts a and b of the garment pixels toward the target colour; L unchanged.
- `finish`: aspect ratio by padding (never cropping), LANCZOS resize to the Brand Kit width,
  light grain, sRGB JPEG, and the provider's provenance segments copied in (CLAUDE.md rule 8).
"""

import io
import struct
import zlib
from collections.abc import Mapping
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageCms

from ai_worker.qc.color import FloatArray, ciede2000, rgb_to_lab

FINISH_VERSION = "finish@1"
COLOR_VERSION = "color_lab@2"

# ---------- provenance metadata (XMP, C2PA/JUMBF) ----------

_XMP_NS = b"http://ns.adobe.com/xap/1.0/\x00"
_XMP_EXT_NS = b"http://ns.adobe.com/xmp/extension/\x00"
_SOI = b"\xff\xd8"
_APP1, _APP11 = 0xE1, 0xEB
_MAX_SEGMENT = 65533  # payload bytes of one JPEG segment (length field 2 bytes, includes itself)


def _jpeg_segments(data: bytes) -> list[tuple[int, bytes]]:
    """(marker, payload) of the JPEG header segments up to the start of scan."""
    if not data.startswith(_SOI):
        return []
    out: list[tuple[int, bytes]] = []
    i = 2
    while i + 4 <= len(data) and data[i] == 0xFF:
        marker = data[i + 1]
        if marker == 0xDA or marker == 0xD9:  # SOS / EOI: header ends
            break
        if marker == 0x01 or 0xD0 <= marker <= 0xD7:  # no length
            i += 2
            continue
        (length,) = struct.unpack(">H", data[i + 2 : i + 4])
        out.append((marker, data[i + 4 : i + 2 + length]))
        i += 2 + length
    return out


def _png_chunks(data: bytes) -> list[tuple[bytes, bytes]]:
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        return []
    out: list[tuple[bytes, bytes]] = []
    i = 8
    while i + 8 <= len(data):
        (length,) = struct.unpack(">I", data[i : i + 4])
        kind = data[i + 4 : i + 8]
        out.append((kind, data[i + 8 : i + 8 + length]))
        i += 12 + length
        if kind == b"IEND":
            break
    return out


def _app11_from_jumbf(box: bytes) -> list[bytes]:
    """JPEG APP11 payloads that carry one JUMBF box (ISO/IEC 19566-5): "JP", instance 1, a
    sequence number, and the box; continuation segments repeat the box's LBox and TBox."""
    if len(box) < 8:
        return []
    header = box[:8]
    first_room = _MAX_SEGMENT - 8
    chunks = [box[:first_room]]
    rest = box[first_room:]
    room = _MAX_SEGMENT - 8 - len(header)
    while rest:
        chunks.append(header + rest[:room])
        rest = rest[room:]
    return [b"JP" + struct.pack(">HI", 1, seq) + chunk for seq, chunk in enumerate(chunks, 1)]


def provenance_segments(data: bytes) -> list[tuple[int, bytes]]:
    """The provider's provenance metadata as JPEG segments: XMP (APP1) and C2PA/JUMBF (APP11).
    From a JPEG they are copied byte for byte; from a PNG, its XMP iTXt and C2PA caBX chunks
    are carried over into the same JPEG form."""
    jpeg = [
        (m, p)
        for m, p in _jpeg_segments(data)
        if m == _APP11 or (m == _APP1 and (p.startswith(_XMP_NS) or p.startswith(_XMP_EXT_NS)))
    ]
    if jpeg:
        return jpeg
    out: list[tuple[int, bytes]] = []
    for kind, payload in _png_chunks(data):
        if kind == b"iTXt" and payload.startswith(b"XML:com.adobe.xmp\x00"):
            # keyword \0 compression-flag compression-method language \0 translated \0 text
            parts = payload.split(b"\x00", 4)
            if len(parts) == 5:
                flag = parts[1][:1]
                text = parts[4]
                if flag == b"\x01":
                    text = zlib.decompress(text)
                out.append((_APP1, _XMP_NS + text[: _MAX_SEGMENT - len(_XMP_NS)]))
        elif kind == b"caBX":
            out.extend((_APP11, p) for p in _app11_from_jumbf(payload))
    return out


def insert_segments(jpeg: bytes, segments: list[tuple[int, bytes]]) -> bytes:
    """Inserts segments right after SOI and any APP0 (JFIF) segment."""
    if not segments or not jpeg.startswith(_SOI):
        return jpeg
    i = 2
    if jpeg[2:4] == b"\xff\xe0":
        (length,) = struct.unpack(">H", jpeg[4:6])
        i = 4 + length
    blob = b"".join(
        b"\xff" + bytes([marker]) + struct.pack(">H", len(payload) + 2) + payload
        for marker, payload in segments
        if len(payload) <= _MAX_SEGMENT
    )
    return jpeg[:i] + blob + jpeg[i:]


def jumbf_from_app11(segments: list[tuple[int, bytes]]) -> bytes:
    """The JUMBF box carried by APP11 segments (the inverse of _app11_from_jumbf): segments
    sorted by sequence number, the first keeps its box header, the others drop the repeated one."""
    parts = sorted(
        (struct.unpack(">I", p[4:8])[0], p[8:])
        for m, p in segments
        if m == _APP11 and len(p) > 16 and p.startswith(b"JP")
    )
    return b"".join(chunk if i == 0 else chunk[8:] for i, (_, chunk) in enumerate(parts))


def xmp_packet(segments: list[tuple[int, bytes]]) -> bytes | None:
    """The XMP packet of the first standard XMP APP1 segment, without its namespace prefix."""
    for m, p in segments:
        if m == _APP1 and p.startswith(_XMP_NS):
            return p[len(_XMP_NS) :]
    return None


def webp_with_c2pa(webp: bytes, jumbf: bytes) -> bytes:
    """Appends the C2PA manifest store as a RIFF "C2PA" chunk (C2PA spec, WebP embedding) and
    fixes the RIFF size. The WebP must be in the extended (VP8X) form; else it is returned as is."""
    if not jumbf or webp[:4] != b"RIFF" or webp[8:12] != b"WEBP" or webp[12:16] != b"VP8X":
        return webp
    chunk = b"C2PA" + struct.pack("<I", len(jumbf)) + jumbf + (b"\x00" if len(jumbf) % 2 else b"")
    body = webp[8:] + chunk
    return b"RIFF" + struct.pack("<I", len(body)) + body


# ---------- geometry plan (docs/08 §2 step 2) ----------

# Heights of body landmarks as a share of stature (standard adult proportions, ~7.5 heads).
_SHOULDER = 0.818
_WAIST = 0.62
_CROTCH = 0.47
_LANDMARKS = (  # (share of height, phrase), from the top down
    (0.66, "just below the bust"),
    (0.60, "at the waist"),
    (0.55, "at the high hip"),
    (0.50, "at the hip"),
    (0.44, "at the upper thigh"),
    (0.38, "at mid-thigh"),
    (0.31, "just above the knee"),
    (0.27, "at the knee"),
    (0.21, "just below the knee"),
    (0.15, "at mid-calf"),
    (0.07, "just above the ankle"),
    (0.0, "at the ankle"),
)
_TOP_KINDS = {"TOP", "ONE_PIECE", "OUTERWEAR", "FULL_SET"}


def _landmark(share: float) -> str:
    return min(_LANDMARKS, key=lambda lm: abs(lm[0] - share))[1]


def geometry_phrase(
    garment_kind: str, measurements: Mapping[str, float], model_height_cm: int
) -> str | None:
    """Where the hem falls on a model of this height, as a prompt sentence; None without the
    needed length. Tops hang from the shoulder; bottoms from the waist (or the crotch for an
    inseam)."""
    h = float(model_height_cm)
    if h <= 0:
        return None
    length = measurements.get("length")
    if garment_kind in _TOP_KINDS and length:
        hem = _SHOULDER * h - length
    elif garment_kind == "BOTTOM" and measurements.get("inseam"):
        hem = _CROTCH * h - float(measurements["inseam"])
    elif garment_kind == "BOTTOM" and length:
        hem = _WAIST * h - length
    else:
        return None
    share = max(0.0, hem / h)
    return f"The hem falls {_landmark(share)} of the model (garment length {length or 0:g} cm)."


# ---------- colour correction (docs/08 §2 step 6) ----------

_WHITE = np.array([0.95047, 1.0, 1.08883])
_M_INV = np.array(
    [
        [3.2404542, -1.5371385, -0.4985314],
        [-0.9692660, 1.8760108, 0.0415560],
        [0.0556434, -0.2040259, 1.0572252],
    ]
)


def lab_to_rgb(lab: FloatArray) -> FloatArray:
    """(..., 3) Lab (D65) → sRGB 0..255 (inverse of qc.color.rgb_to_lab)."""
    fy = (lab[..., 0] + 16) / 116
    fx = fy + lab[..., 1] / 500
    fz = fy - lab[..., 2] / 200
    eps, kappa = 216 / 24389, 24389 / 27
    f = np.stack([fx, fy, fz], axis=-1)
    xyz = np.where(f**3 > eps, f**3, (116 * f - 16) / kappa) * _WHITE
    linear = xyz @ _M_INV.T
    linear = np.clip(linear, 0, 1)
    c = np.where(linear <= 0.0031308, 12.92 * linear, 1.055 * linear ** (1 / 2.4) - 0.055)
    return np.clip(c * 255, 0, 255)


def hex_to_lab(value: str) -> FloatArray:
    v = value.lstrip("#")
    rgb = np.array([int(v[i : i + 2], 16) for i in (0, 2, 4)], dtype=np.float64)
    return rgb_to_lab(rgb)


def garment_lab(image: Image.Image) -> FloatArray:
    """Typical Lab of the garment in a product photo: foreground pixels' median."""
    from ai_worker.qc.color import as_rgb, foreground, typical_lab

    return typical_lab(foreground(as_rgb(image)))


@dataclass(frozen=True)
class ColorCorrection:
    image: Image.Image
    delta_e_before: float
    delta_e_after: float
    shift_ab: tuple[float, float]
    area_share: float = 1.0  # share of the centre region the mask covers
    skipped: str | None = None  # SMALL_AREA (Q181) or WORSE (never made worse)


_MAX_SHIFT = 25.0  # a single correction never moves a or b further than this (safety)
_AB_SIGMA = 18.0  # softness of the garment mask in the ab plane
# Q181: under this share of the centre region the "garment" is too small to trust; no change.
MIN_GARMENT_AREA = 0.15
# Q13: after correction the garment must be within this ΔE (CIEDE2000) of the target, else the
# result goes to review; the aim is DELTA_E_GOAL.
DELTA_E_MAX = 5.0
DELTA_E_GOAL = 3.0


def correct_color(image: Image.Image, target: FloatArray) -> ColorCorrection:
    """Moves the garment's a and b toward the target colour (L unchanged). The garment is the
    output's centre region; the mask is soft, by ab distance to the garment's own colour, so skin
    and background that differ from the garment move little."""
    rgb = np.asarray(image.convert("RGB"), dtype=np.float64)
    lab = rgb_to_lab(rgb)
    h, w = lab.shape[:2]
    centre = lab[int(h * 0.3) : int(h * 0.7), int(w * 0.25) : int(w * 0.75)].reshape(-1, 3)
    current = np.median(centre, axis=0)
    before = ciede2000(current, target)
    shift = np.clip(target[1:] - current[1:], -_MAX_SHIFT, _MAX_SHIFT)
    dist = np.linalg.norm(lab[..., 1:] - current[1:], axis=-1)
    weight = np.exp(-((dist / _AB_SIGMA) ** 2))
    # Fade out away from the centre: the garment sits there (no parsing model, Q89).
    ys = np.linspace(-1, 1, h)[:, None]
    xs = np.linspace(-1, 1, w)[None, :]
    weight *= np.clip(1.4 - np.hypot(xs / 0.9, ys / 1.0), 0, 1)
    region = weight[int(h * 0.3) : int(h * 0.7), int(w * 0.25) : int(w * 0.75)]
    area = float(np.mean(region > 0.5)) if region.size else 0.0
    if area < MIN_GARMENT_AREA:
        return ColorCorrection(image.convert("RGB"), before, before, (0.0, 0.0), area, "SMALL_AREA")
    out = lab.copy()
    out[..., 1] += weight * shift[0]
    out[..., 2] += weight * shift[1]
    corrected = lab_to_rgb(out)
    new_centre = rgb_to_lab(
        corrected[int(h * 0.3) : int(h * 0.7), int(w * 0.25) : int(w * 0.75)].reshape(-1, 3)
    )
    after = ciede2000(np.median(new_centre, axis=0), target)
    if after > before:  # never make it worse
        return ColorCorrection(image.convert("RGB"), before, before, (0.0, 0.0), area, "WORSE")
    img = Image.fromarray(np.round(corrected).astype(np.uint8), "RGB")
    return ColorCorrection(img, before, after, (float(shift[0]), float(shift[1])), area)


# ---------- finishing (docs/08 §2 step 8) ----------

_RATIOS = {"4:5": (4, 5), "2:3": (2, 3), "3:4": (3, 4), "1:1": (1, 1)}
_SRGB = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()


@dataclass(frozen=True)
class Finished:
    data: bytes
    width: int
    height: int
    provenance_kept: bool


def _edge(image: Image.Image) -> tuple[int, int, int]:
    arr = np.asarray(image)
    border = np.concatenate([arr[0], arr[-1], arr[:, 0], arr[:, -1]])
    r, g, b = (int(v) for v in np.median(border, axis=0))
    return r, g, b


def finish(
    image: Image.Image,
    provider_bytes: bytes,
    *,
    aspect_ratio: str,
    width: int,
    grain_level: int,
    seed: int,
) -> Finished:
    """Pads to the aspect ratio (no crop), resizes with LANCZOS, adds light grain, writes an
    sRGB JPEG and copies the provider's XMP and C2PA segments into it (never stripped)."""
    img = image.convert("RGB")
    rw, rh = _RATIOS.get(aspect_ratio, (2, 3))
    w, h = img.size
    k = max(-(-w // rw), -(-h // rh))
    cw, ch = k * rw, k * rh
    if (cw, ch) != (w, h):
        canvas = Image.new("RGB", (cw, ch), _edge(img))
        canvas.paste(img, ((cw - w) // 2, (ch - h) // 2))
        img = canvas
    target_w = max(1, width)
    target_h = round(target_w * rh / rw)
    if img.size != (target_w, target_h):
        img = img.resize((target_w, target_h), Image.Resampling.LANCZOS)
    if grain_level > 0:
        rng = np.random.default_rng(seed)
        arr = np.asarray(img, dtype=np.float64)
        noise = rng.normal(0, grain_level * 1.2, arr.shape[:2])[..., None]
        img = Image.fromarray(np.clip(arr + noise, 0, 255).astype(np.uint8), "RGB")
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=92, optimize=True, icc_profile=_SRGB)
    segments = provenance_segments(provider_bytes)
    data = insert_segments(buf.getvalue(), segments)
    return Finished(data, img.width, img.height, provenance_kept=bool(segments))
