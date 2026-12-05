import io

import pytest
from PIL import Image

from ai_worker.media.processing import MAX_BYTES, MediaRejected, process_image


def make(
    fmt: str, size: tuple[int, int], mode: str = "RGB", exif_orientation: int | None = None
) -> bytes:
    image = Image.new(mode, size, (200, 30, 30) if mode == "RGB" else (200, 30, 30, 128))
    buf = io.BytesIO()
    kwargs = {}
    if exif_orientation is not None:
        exif = Image.Exif()
        exif[0x0112] = exif_orientation  # Orientation
        exif[0x010F] = "PhoneMaker"  # Make
        exif[0x8825] = {2: (35.0, 41.0, 0.0)}  # GPS
        kwargs["exif"] = exif.tobytes()
    image.save(buf, fmt, **kwargs)
    return buf.getvalue()


def rejected(data: bytes) -> str:
    with pytest.raises(MediaRejected) as err:
        process_image(data)
    return err.value.code


def test_jpeg_gets_orientation_applied_and_exif_removed() -> None:
    out = process_image(make("JPEG", (1600, 900), exif_orientation=6))
    assert (out.width, out.height) == (900, 1600)
    assert out.extension == "jpg"
    cleaned = Image.open(io.BytesIO(out.original))
    assert cleaned.size == (900, 1600)
    assert not cleaned.getexif()
    assert "exif" not in cleaned.info


def test_webp_copies_at_400_and_1200_width_without_upscaling() -> None:
    out = process_image(make("JPEG", (2000, 2500)))
    assert {w: (d.width, d.height) for w, d in out.derivatives.items()} == {
        400: (400, 500),
        1200: (1200, 1500),
    }
    for d in out.derivatives.values():
        assert Image.open(io.BytesIO(d.data)).format == "WEBP"
    small = process_image(make("PNG", (800, 1000)))
    assert (small.derivatives[1200].width, small.derivatives[400].width) == (800, 400)


def test_png_keeps_its_format_and_transparency() -> None:
    out = process_image(make("PNG", (600, 600), mode="RGBA"))
    assert out.extension == "png"
    assert Image.open(io.BytesIO(out.original)).mode == "RGBA"
    assert len(out.sha256) == 64


def test_short_side_under_512_is_rejected() -> None:
    assert rejected(make("JPEG", (2000, 511))) == "IMAGE_TOO_SMALL"
    assert process_image(make("JPEG", (2000, 512))).height == 512


def test_corrupt_and_truncated_files_are_rejected() -> None:
    assert rejected(b"not an image at all") == "IMAGE_CORRUPT"
    good = make("JPEG", (800, 800))
    assert rejected(good[: len(good) // 2]) == "IMAGE_CORRUPT"
    assert rejected(b"\x89PNG\r\n\x1a\n" + b"\x00" * 100) == "IMAGE_CORRUPT"


def test_only_jpeg_png_webp_are_accepted() -> None:
    assert rejected(make("GIF", (800, 800))) == "IMAGE_TYPE_UNSUPPORTED"
    assert rejected(make("BMP", (800, 800))) == "IMAGE_TYPE_UNSUPPORTED"
    assert process_image(make("WEBP", (800, 800))).extension == "webp"


def test_files_over_15_mb_are_rejected() -> None:
    assert rejected(b"\xff\xd8\xff" + b"\x00" * MAX_BYTES) == "IMAGE_TOO_LARGE"
