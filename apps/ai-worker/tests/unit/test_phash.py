"""Perceptual hash for cross-shop dedup (phase-2 M2.1 task 6)."""

import io

from PIL import Image, ImageDraw, ImageEnhance

from ai_worker.media.processing import perceptual_hash, process_image


def _garment(seed: int) -> Image.Image:
    img = Image.new("RGB", (600, 800), (240, 236, 230))
    d = ImageDraw.Draw(img)
    d.rectangle((150 + seed, 120, 450, 700), fill=(40 + seed, 40, 60))
    d.ellipse((240, 60 + seed, 360, 180), fill=(200, 160, 140))
    return img


def _distance(a: str, b: str) -> int:
    return bin(int(a, 16) ^ int(b, 16)).count("1")


def test_hash_is_64_bits_hex_and_stable():
    h = perceptual_hash(_garment(0))
    assert len(h) == 16
    assert int(h, 16) >= 0
    assert perceptual_hash(_garment(0)) == h


def test_resize_recompress_and_brightness_stay_close():
    base = _garment(0)
    h = perceptual_hash(base)
    small = base.resize((300, 400))
    buf = io.BytesIO()
    small.save(buf, "JPEG", quality=60)
    recompressed = Image.open(io.BytesIO(buf.getvalue()))
    brighter = ImageEnhance.Brightness(base).enhance(1.1)
    assert _distance(h, perceptual_hash(recompressed)) <= 4
    assert _distance(h, perceptual_hash(brighter)) <= 4


def test_different_images_are_far_apart():
    other = Image.new("RGB", (600, 800), (20, 120, 40))
    ImageDraw.Draw(other).polygon([(0, 800), (600, 0), (600, 800)], fill=(250, 250, 250))
    assert _distance(perceptual_hash(_garment(0)), perceptual_hash(other)) > 12


def test_process_image_returns_the_hash():
    buf = io.BytesIO()
    _garment(0).save(buf, "JPEG", quality=90)
    processed = process_image(buf.getvalue())
    assert processed.phash == perceptual_hash(Image.open(io.BytesIO(processed.original)))
