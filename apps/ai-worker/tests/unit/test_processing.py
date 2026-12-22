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


@pytest.mark.parametrize(
    "size", [(2000, 511), (300, 300), (64, 900), (6000, 90), (3000, 2), (1, 1)]
)
def test_any_width_and_height_is_accepted(size: tuple[int, int]) -> None:
    """Owner request 2026-12-22 (ADR 0085): the size or shape of a photo never refuses it."""
    out = process_image(make("JPEG", size))
    assert (out.width, out.height) == size
    assert out.derivatives[1200].width == min(1200, size[0])
    assert (out.social["square"].width, out.social["story"].height) == (1080, 1920)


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


def _garment_on_white(size: tuple[int, int], box: tuple[int, int, int, int]) -> Image.Image:
    """A plain white studio background with a patterned dark "garment" in `box`."""
    image = Image.new("RGB", size, (250, 250, 250))
    garment = Image.new("RGB", (box[2] - box[0], box[3] - box[1]), (30, 40, 90))
    for y in range(0, garment.height, 12):
        garment.paste((200, 60, 60), (0, y, garment.width, y + 4))
    image.paste(garment, box[:2])
    return image


def test_social_crops_have_exact_sizes() -> None:
    from ai_worker.media.processing import SOCIAL_SIZES

    buf = io.BytesIO()
    _garment_on_white((1000, 1300), (300, 200, 700, 1100)).save(buf, "JPEG")
    processed = process_image(buf.getvalue())
    for name, size in SOCIAL_SIZES.items():
        out = Image.open(io.BytesIO(processed.social[name].data))
        assert out.format == "JPEG"
        assert out.size == size


def test_smart_crop_keeps_an_off_center_garment() -> None:
    from ai_worker.media.processing import smart_crop

    # Garment on the right third of a landscape photo; a center crop would cut it.
    image = _garment_on_white((1600, 1000), (1150, 150, 1450, 900))
    square = smart_crop(image, (1000, 1000))
    # The garment's stripes are in the crop: its right part is far from plain white.
    right = square.crop((550, 300, 850, 700)).convert("L")
    assert min(right.get_flattened_data()) < 100
    # A center crop (x 300..1300) would have contained only part of it; the chosen window holds
    # the whole garment: both of its edges are inside, with background on both sides.
    left_edge = square.crop((0, 500, 20, 520)).convert("L")
    assert min(left_edge.get_flattened_data()) > 200


def test_smart_crop_pads_instead_of_cutting_when_aspect_is_far_off() -> None:
    from ai_worker.media.processing import smart_crop

    image = _garment_on_white((1600, 1000), (200, 100, 1400, 900))
    story = smart_crop(image, (1080, 1920))
    assert story.size == (1080, 1920)
    # Padding uses the studio background color at top and bottom.
    top = story.crop((0, 0, 1080, 100)).convert("L")
    assert min(top.get_flattened_data()) > 240
    # The whole garment width is kept: stripes reach near both sides of the fitted image.
    middle = story.crop((60, 900, 1020, 1000)).convert("L")
    assert min(middle.get_flattened_data()) < 100
