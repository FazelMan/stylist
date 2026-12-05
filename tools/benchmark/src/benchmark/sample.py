"""`benchmark make-sample`: a synthetic manifest for trying the tool offline and for the P0.1
acceptance test. Every image is drawn by code (garment shapes with texture, a plain silhouette for
the person); no real photo and no real person. Deterministic for a given count."""

import io
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

_SIZE = (768, 1152)
_BACKGROUND = (236, 236, 232)

# (category, structured extras, tags, colour, pattern, person role or None)
_KINDS: list[tuple[str, dict[str, object], list[str], tuple[int, int, int], str, str | None]] = [
    (
        "women.pants",
        {"legShape": "WIDE", "lengthCm": 101},
        ["WIDE_LEG", "HARD_CASE"],
        (40, 60, 120),
        "plain",
        "PERSON",
    ),
    (
        "women.tops",
        {"lengthClass": "CROP"},
        ["CROP_ON_MALE", "HARD_CASE"],
        (190, 60, 70),
        "plain",
        "PERSONA",
    ),
    ("men.shirts", {"fit": "OVERSIZE"}, ["STRIPES", "OVERSIZE"], (30, 90, 160), "stripes", None),
    (
        "women.manteau",
        {"lengthClass": "LONG", "lengthCm": 115},
        ["LONG_MANTEAU"],
        (25, 25, 28),
        "plain",
        "PERSON",
    ),
    ("men.shirts", {}, ["PLAID"], (150, 40, 40), "plaid", "PERSONA"),
    ("women.tops", {}, ["LOGO_TEXT"], (240, 240, 240), "logo", None),
    ("men.jackets", {}, ["JACKET_OVER_SHIRT"], (90, 80, 60), "plain", "PERSONA"),
    ("women.dresses", {"lengthClass": "MIDI"}, ["SHINY"], (170, 140, 40), "shine", None),
    ("men.pants", {"legShape": "STRAIGHT"}, ["BLACK"], (20, 20, 22), "plain", "PERSON"),
    (
        "women.tops",
        {"lengthClass": "THREE_QUARTER_SLEEVE"},
        ["THREE_QUARTER_SLEEVE"],
        (60, 140, 90),
        "plain",
        None,
    ),
]


def _png(image: Image.Image) -> bytes:
    buf = io.BytesIO()
    image.save(buf, "PNG")
    return buf.getvalue()


def _garment(colour: tuple[int, int, int], pattern: str, index: int) -> bytes:
    rng = np.random.default_rng(1000 + index)
    w, h = _SIZE
    img = Image.new("RGB", _SIZE, _BACKGROUND)
    # Fabric: the colour with a fine weave texture (keeps the photo sharp for the blur check).
    fabric = np.clip(
        np.array(colour, dtype=np.float32) + rng.normal(0, 14, (h, w, 1)), 0, 255
    ).astype(np.uint8)
    cloth = Image.fromarray(fabric, "RGB")
    draw = ImageDraw.Draw(cloth)
    if pattern == "stripes":
        for x in range(0, w, 36):
            draw.rectangle((x, 0, x + 12, h), fill=(240, 240, 240))
    elif pattern == "plaid":
        for x in range(0, w, 60):
            draw.rectangle((x, 0, x + 10, h), fill=(30, 30, 30))
        for y in range(0, h, 60):
            draw.rectangle((0, y, w, y + 10), fill=(30, 30, 30))
    elif pattern == "logo":
        draw.rectangle((w // 2 - 90, h // 3, w // 2 + 90, h // 3 + 50), fill=(20, 20, 20))
    elif pattern == "shine":
        for y in range(0, h, 4):
            shade = int(40 * np.sin(y / 30))
            draw.line((0, y, w, y), fill=tuple(int(np.clip(c + shade, 0, 255)) for c in colour))
    mask = Image.new("L", _SIZE, 0)
    shape = ImageDraw.Draw(mask)
    shape.polygon(
        [(w * 0.25, h * 0.12), (w * 0.75, h * 0.12), (w * 0.82, h * 0.88), (w * 0.18, h * 0.88)],
        fill=255,
    )
    img.paste(cloth, (0, 0), mask)
    return _png(img)


def _silhouette(index: int) -> bytes:
    """A plain drawn figure standing in for a person photo (no real person)."""
    rng = np.random.default_rng(2000 + index)
    w, h = _SIZE
    noise = rng.normal(0, 8, (h, w, 1))
    base = np.clip(np.array((210, 214, 220), dtype=np.float32) + noise, 0, 255).astype(np.uint8)
    img = Image.fromarray(base, "RGB")
    draw = ImageDraw.Draw(img)
    skin = (196, 160, 130)
    draw.ellipse((w * 0.42, h * 0.05, w * 0.58, h * 0.17), fill=skin)
    draw.rectangle((w * 0.36, h * 0.18, w * 0.64, h * 0.55), fill=(120, 120, 125))
    draw.rectangle((w * 0.38, h * 0.55, w * 0.49, h * 0.95), fill=(70, 70, 80))
    draw.rectangle((w * 0.51, h * 0.55, w * 0.62, h * 0.95), fill=(70, 70, 80))
    return _png(img)


def make_sample(out: Path, count: int = 20) -> Path:
    """Writes `count` cases and their images into `out`; returns the manifest path."""
    images = out / "images"
    images.mkdir(parents=True, exist_ok=True)
    lines = []
    for i in range(count):
        category, extra, tags, colour, pattern, person = _KINDS[i % len(_KINDS)]
        case_id = f"sample-{i + 1:02d}"
        refs = []
        if person:
            (images / f"{case_id}-person.png").write_bytes(_silhouette(i))
            refs.append({"path": f"images/{case_id}-person.png", "role": person})
        (images / f"{case_id}-garment.png").write_bytes(_garment(colour, pattern, i))
        refs.append({"path": f"images/{case_id}-garment.png", "role": "GARMENT"})
        lines.append(
            {
                "id": case_id,
                "refs": refs,
                "structured": {"category": category, **extra},
                "tags": ["SYNTHETIC", *tags],
            }
        )
    manifest = out / "manifest.jsonl"
    manifest.write_text(
        "".join(json.dumps(line, ensure_ascii=False) + "\n" for line in lines), encoding="utf-8"
    )
    return manifest
