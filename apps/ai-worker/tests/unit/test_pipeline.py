"""Preprocessing (docs/03 §2), output normalisation (2:3, provenance kept) and prompts (§3)."""

import io
from pathlib import Path

import pytest
from PIL import Image, ImageFilter

from ai_worker.output import normalise
from ai_worker.preprocess import InputQualityLow, prepare_garment_image
from ai_worker.prompts import Prompts, model_family
from ai_worker.qc import load_qc_config
from ai_worker.router import ConfigError

LIMITS = load_qc_config().input
FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "qc"


def encode(im: Image.Image, fmt: str = "PNG", **kw: object) -> bytes:
    buf = io.BytesIO()
    im.save(buf, fmt, **kw)
    return buf.getvalue()


def textured(size: tuple[int, int] = (800, 1000)) -> Image.Image:
    """Mid-grey with sharp stripes: in focus, normal brightness."""
    im = Image.new("RGB", size, (128, 128, 128))
    for x in range(0, size[0], 16):
        im.paste((188, 188, 188), (x, 0, x + 4, size[1]))
    return im


# ---------- preprocessing ----------


def test_good_photo_passes_and_loses_exif() -> None:
    exif = Image.Exif()
    exif[0x010F] = "Camera maker"  # Make
    exif[0x8825] = {2: (35.0, 41.0, 0.0)}  # GPS
    raw = encode(textured(), "JPEG", exif=exif.tobytes())
    prepared = prepare_garment_image(raw, LIMITS)
    assert prepared.mime == "image/png" and prepared.warnings == []
    with Image.open(io.BytesIO(prepared.data)) as out:
        assert not out.getexif()


def test_garment_fixture_passes() -> None:
    prepared = prepare_garment_image((FIXTURES / "garment_red.png").read_bytes(), LIMITS)
    assert prepared.blur > LIMITS.blur_hard_min


@pytest.mark.parametrize(
    ("data", "reason"),
    [
        (encode(textured().filter(ImageFilter.GaussianBlur(10))), "blurry"),
        (encode(Image.new("RGB", (800, 800), (128, 128, 128))), "blurry"),
        (encode(Image.new("RGB", (800, 800), (5, 5, 5))), "dark"),
        (encode(Image.new("RGB", (800, 800), (252, 252, 252))), "bright"),
        (encode(textured((400, 900))), "too_small"),
        (b"GIF89a....", "corrupt"),
        (encode(textured(), "GIF"), "type"),
        (b"x" * (LIMITS.max_bytes + 1), "too_large"),
    ],
)
def test_low_quality_inputs_are_rejected(data: bytes, reason: str) -> None:
    with pytest.raises(InputQualityLow) as err:
        prepare_garment_image(data, LIMITS)
    assert err.value.reason == reason and err.value.code == "INPUT_QUALITY_LOW"


@pytest.mark.parametrize(
    ("image", "warning"),
    [
        (textured().filter(ImageFilter.GaussianBlur(10)), "BLURRY"),
        (Image.new("RGB", (800, 800), (5, 5, 5)), "DARK"),
        (Image.new("RGB", (800, 800), (252, 252, 252)), "BRIGHT"),
        (textured((200, 300)), "SMALL"),
        (textured((3000, 2)), "SMALL"),
        (Image.new("RGB", (1, 1), (90, 90, 90)), "SMALL"),
    ],
)
def test_any_photo_is_used_with_a_warning(image: Image.Image, warning: str) -> None:
    """The studio tools (ADR 0085): never refused for its size, light or sharpness."""
    prepared = prepare_garment_image(encode(image), LIMITS, any_photo=True)
    assert warning in prepared.warnings
    assert min(prepared.image.size) >= LIMITS.min_short_side
    assert prepared.blur == prepared.blur  # never NaN: the trace is JSON


def test_any_photo_changes_nothing_for_a_photo_that_passed_before() -> None:
    raw = encode(textured((2600, 520)))
    assert prepare_garment_image(raw, LIMITS, any_photo=True) == prepare_garment_image(raw, LIMITS)


def test_any_photo_still_refuses_what_is_no_photo() -> None:
    for data in (b"GIF89a....", b"x" * (LIMITS.max_bytes + 1)):
        with pytest.raises(InputQualityLow):
            prepare_garment_image(data, LIMITS, any_photo=True)


def test_a_cut_out_garment_stands_on_white() -> None:
    cut = Image.new("RGBA", (800, 800), (0, 0, 0, 0))
    cut.paste((200, 40, 40, 255), (200, 200, 600, 600))
    prepared = prepare_garment_image(encode(cut), LIMITS, any_photo=True)
    assert prepared.image.getpixel((5, 5)) == (255, 255, 255)
    assert prepared.image.getpixel((400, 400)) == (200, 40, 40)


def test_person_photo_skips_garment_quality_thresholds() -> None:
    from ai_worker.preprocess import prepare_person_image

    soft = encode(textured().filter(ImageFilter.GaussianBlur(10)))
    prepared = prepare_person_image(soft, LIMITS)
    assert prepared.warnings == []
    with pytest.raises(InputQualityLow) as err:
        prepare_person_image(encode(textured((400, 900))), LIMITS)
    assert err.value.reason == "too_small"


def test_soft_blur_is_only_a_warning() -> None:
    soft = textured().filter(ImageFilter.GaussianBlur(2.5))
    prepared = prepare_garment_image(encode(soft), LIMITS)
    assert "BLURRY" in prepared.warnings


# ---------- output ----------


@pytest.mark.parametrize("size", [(1024, 1024), (800, 1600), (2000, 3000), (500, 750)])
def test_output_is_padded_to_two_by_three(size: tuple[int, int]) -> None:
    stored = normalise(encode(Image.new("RGB", size, (10, 200, 30))))
    assert stored.content_type == "image/webp" and not stored.provenance_kept
    assert stored.width * 3 == stored.height * 2
    assert stored.width >= 1024
    with Image.open(io.BytesIO(stored.data)) as im:
        assert im.size == (stored.width, stored.height)


def test_wide_output_is_padded_not_cropped() -> None:
    im = Image.new("RGB", (1200, 1200), (250, 250, 250))
    im.paste((200, 0, 0), (0, 500, 1200, 700))  # a band across the full width
    stored = normalise(encode(im))
    with Image.open(io.BytesIO(stored.data)) as out:
        rgb = out.convert("RGB")
        # Left and right edges of the band are still there (no crop).
        assert rgb.getpixel((2, stored.height // 2))[0] > 150
        assert rgb.getpixel((stored.width - 3, stored.height // 2))[0] > 150


def test_provenance_metadata_is_never_stripped() -> None:
    raw = encode(Image.new("RGB", (900, 900), (1, 2, 3)))
    # A PNG with a caBX chunk (C2PA manifest store in JUMBF).
    with_c2pa = raw[:-12] + b"\x00\x00\x00\x08caBXjumbc2pa" + raw[-12:]
    stored = normalise(with_c2pa)
    assert stored.provenance_kept and stored.data == with_c2pa
    assert stored.content_type == "image/png"


# ---------- prompts ----------


def test_prompt_is_built_from_structured_data() -> None:
    text, version = Prompts().render(
        "garment_on_model",
        "google/gemini-3.1-flash-image",
        {
            "roles": ["person", "garment"],
            "category": "women.bottoms.trousers",
            "length_class": "ANKLE",
            "fit": "REGULAR",
            "leg_shape": "WIDE",
            "length_cm": 102,
            "model_height_cm": 170,
            "details": None,
        },
    )
    assert version == "garment_on_model/default@10"
    assert text.startswith("Image 1 is the person. Image 2 is the garment.")
    assert "Keep exact garment silhouette: ANKLE, REGULAR, WIDE." in text
    assert "Garment total length 102 cm on a 170 cm model." in text
    assert "Do not change the person's face, body shape or skin tone." in text
    assert "Important details" not in text


def test_prompt_without_a_person_image_does_not_name_one() -> None:
    text, _ = Prompts().render(
        "garment_on_model",
        "google/gemini-3.1-flash-image",
        {
            "roles": ["garment"],
            "category": "women.tops.shirts",
            "length_class": None,
            "fit": None,
            "leg_shape": None,
            "length_cm": None,
            "model_height_cm": None,
            "details": None,
        },
    )
    assert text.startswith("Image 1 is the garment.")
    assert "Show the garment of Image 1 worn by a realistic fictional fashion model." in text
    assert "Dress the person" not in text
    assert "person's face" not in text and "plain light grey seamless studio background" in text


def test_persona_and_garment_are_numbered_from_their_positions() -> None:
    text, _ = Prompts().render(
        "garment_on_model",
        "m",
        {
            "roles": ["model", "garment", "garment detail close-up"],
            "category": "c",
            "length_class": None,
            "fit": None,
            "leg_shape": None,
            "length_cm": None,
            "model_height_cm": None,
            "details": None,
        },
    )
    assert "Dress the person of Image 1 in the garment of Image 2." in text


def test_missing_variable_is_an_error() -> None:
    with pytest.raises(Exception, match="roles"):
        Prompts().render("garment_on_model", "m", {})


def test_every_image_capability_has_a_versioned_prompt() -> None:
    from ai_worker.ai.job import CAPABILITIES

    for capability in CAPABILITIES.values():
        path = Prompts()._dir / capability / "default.j2"
        assert path.is_file(), capability
        assert "{# version: " in path.read_text().splitlines()[0]


def test_unknown_capability_prompt(tmp_path: Path) -> None:
    (tmp_path / "prompts").mkdir()
    with pytest.raises(ConfigError) as err:
        Prompts(tmp_path).render("garment_on_model", "m", {})
    assert err.value.code == "PROMPT_MISSING"


@pytest.mark.parametrize(
    ("model", "family"),
    [
        ("google/gemini-3.1-flash-image", "gemini"),
        ("openai/gpt-image-2.6", "gpt"),
        ("claude-sonnet-5.5", "claude"),
    ],
)
def test_model_family(model: str, family: str) -> None:
    assert model_family(model) == family


def test_prompt_describes_a_persona_without_an_image() -> None:
    """M1.7 ب: a library persona without a photo is described in words (garment_on_model@3)."""
    text, version = Prompts().render(
        "garment_on_model",
        "google/gemini-3.1-flash-image",
        {
            "roles": ["garment"],
            "category": "women.tops.shirts",
            "length_class": None,
            "fit": None,
            "leg_shape": None,
            "length_cm": None,
            "model_height_cm": None,
            "details": None,
            "person": "a woman around thirty, 167 cm tall, slim build",
        },
    )
    assert version == "garment_on_model/default@10"
    assert "worn by a fictional fashion model: a woman around thirty, 167 cm tall" in text
    assert "Not a real person." in text and "Dress the person" not in text


def test_product_shot_background_is_the_merchants_choice() -> None:
    base = {"roles": ["garment"], "category": "women.tops.shirts"}
    text, version = Prompts().render(
        "product_shot", "x/y", {**base, "background": "a plain pure white studio background"}
    )
    assert version == "product_shot/default@2"
    assert "on a plain pure white studio background" in text
    grey, _ = Prompts().render("product_shot", "x/y", base)
    assert "on a plain light grey studio background" in grey
