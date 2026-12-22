"""Virtual photoshoot in the worker (M1.7 الف, docs/08 §2): geometry plan, colour correction,
ranking, provenance copy, back-shot refusal, detail pass only when borderline, a trace row per
step, and IDENTITY_PACK_CREATE."""

import io
from typing import Any

import numpy as np
import pytest
from PIL import Image
from test_ai_job import GARMENT, MemRepo, MemStorage, deps, person_png

from ai_worker.ai.job import RefRow
from ai_worker.ai.photo_finish import (
    DELTA_E_MAX,
    MIN_GARMENT_AREA,
    correct_color,
    finish,
    geometry_phrase,
    hex_to_lab,
    insert_segments,
    provenance_segments,
)
from ai_worker.ai.photoshoot import (
    PACK_POSES,
    candidate_score,
    describe_person,
    handle_identity_pack,
    handle_photoshoot_shot,
)
from ai_worker.qc import QcResult
from ai_worker.queue import Job
from ai_worker.router.fake import FAKE_JUMBF, FAKE_XMP, fake_signed_image
from ai_worker.router.types import GenerationRequest

BRAND = {
    "background": {"type": "COLOR", "value": "#EDEDED"},
    "lighting": "SOFT_STUDIO",
    "aspectRatio": "4:5",
    "outputWidthPx": 1000,
    "headroomPct": 8,
    "grainLevel": 2,
}


def shot_input(**over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "productId": "prod1",
        "batchId": "batch1",
        "shotType": "FRONT_FULL",
        "colorName": "قرمز",
        "refs": [
            {"mediaId": "p1", "role": "PERSONA", "photoRole": None},
            {"mediaId": "g1", "role": "GARMENT", "photoRole": "FRONT"},
        ],
        "garment": {
            "category": "women.tops.shirt",
            "garmentKind": "TOP",
            "fit": "REGULAR",
            "lengthClass": None,
            "legShape": None,
            "neckline": None,
            "sleeveType": None,
            "pattern": "SOLID",
            "stretch": None,
            "knitType": "PLAIN",
            "thickness": "MEDIUM",
        },
        "measurements": {"length": 70, "chest_flat": 52},
        "modelSize": "M",
        "modelHeightCm": 172,
        "brand": BRAND,
        "colorTarget": None,
        "regenerate": None,
    }
    base.update(over)
    return base


def shot_job(inp: dict[str, Any], job_type: str = "PHOTOSHOOT_SHOT") -> Job:
    return Job(
        id="job1",
        shop_id="shop1",
        type=job_type,
        input=inp,
        attempts=1,
        max_attempts=3,
        queue_ms=10,
        traceparent=None,
    )


def shot_deps(script: dict[str, str] | None = None):  # type: ignore[no-untyped-def]
    repo = MemRepo(
        {
            "p1": RefRow("p1", "shops/shop1/p1.png"),
            "g1": RefRow("g1", "shops/shop1/g1.png"),
            "b1": RefRow("b1", "shops/shop1/b1.png"),
            "d1": RefRow("d1", "shops/shop1/d1.png"),
        }
    )
    storage = MemStorage(
        {
            "shops/shop1/p1.png": person_png(),
            "shops/shop1/g1.png": GARMENT,
            "shops/shop1/b1.png": GARMENT,
            "shops/shop1/d1.png": GARMENT,
        }
    )
    return deps(script, repo=repo, storage=storage)


# ---------- geometry ----------


def test_geometry_top_hem_position() -> None:
    # 172 cm: shoulder at ~140.7 cm; a 70 cm top ends at ~70.7 cm (share 0.41) → mid/upper thigh.
    phrase = geometry_phrase("TOP", {"length": 70}, 172)
    assert phrase is not None and "thigh" in phrase
    short = geometry_phrase("TOP", {"length": 50}, 172)
    assert short is not None and ("waist" in short or "hip" in short)
    assert "knee" in (geometry_phrase("ONE_PIECE", {"length": 105}, 170) or "")


def test_geometry_bottom_from_inseam_and_missing_length() -> None:
    assert "ankle" in (geometry_phrase("BOTTOM", {"inseam": 78}, 172) or "")
    assert geometry_phrase("TOP", {}, 172) is None
    assert geometry_phrase("ACCESSORY", {"length": 30}, 172) is None


# ---------- colour ----------


def _shirt(rgb: tuple[int, int, int]) -> Image.Image:
    im = Image.new("RGB", (400, 600), (235, 235, 235))
    im.paste(rgb, (100, 150, 300, 450))
    return im


def test_color_correction_lowers_delta_e_and_keeps_lightness() -> None:
    target = hex_to_lab("#C0392B")  # red
    src = _shirt((200, 90, 60))  # an orange-ish red
    fixed = correct_color(src, target)
    assert fixed.delta_e_after < fixed.delta_e_before
    from ai_worker.qc.color import rgb_to_lab

    before_l = rgb_to_lab(np.asarray(src, dtype=np.float64)[300, 200])[0]
    after_l = rgb_to_lab(np.asarray(fixed.image, dtype=np.float64)[300, 200])[0]
    assert abs(after_l - before_l) < 2.5  # L is not changed (only rounding / gamut)
    # The background barely moves.
    assert (
        np.abs(
            np.asarray(fixed.image, dtype=np.int16)[10, 10]
            - np.asarray(src, dtype=np.int16)[10, 10]
        ).max()
        <= 3
    )


def test_color_correction_never_makes_it_worse() -> None:
    target = hex_to_lab("#C86040")
    src = _shirt((200, 96, 64))
    fixed = correct_color(src, target)
    assert fixed.delta_e_after <= fixed.delta_e_before


# ---------- ranking ----------


def test_ranking_weights_fidelity_over_naturalness() -> None:
    fid = ("color_delta_e", "garment_similarity")
    nat = ("output_valid", "safety")
    faithful = [
        QcResult("color_delta_e", "hard", "PASS"),
        QcResult("garment_similarity", "soft", "PASS"),
        QcResult("output_valid", "hard", "BORDERLINE"),
    ]
    natural = [
        QcResult("color_delta_e", "hard", "BORDERLINE"),
        QcResult("garment_similarity", "soft", "BORDERLINE"),
        QcResult("output_valid", "hard", "PASS"),
    ]
    assert candidate_score(faithful, fid, nat, (0.7, 0.3)) > candidate_score(
        natural, fid, nat, (0.7, 0.3)
    )
    skipped = [QcResult("color_delta_e", "hard", "SKIPPED")]
    assert candidate_score(skipped, fid, nat, (0.7, 0.3)) == pytest.approx(1.0)


# ---------- provenance ----------


def test_provenance_segments_copied_from_provider_jpeg() -> None:
    provider = fake_signed_image(GenerationRequest(prompt="x"))
    segs = provenance_segments(provider)
    assert (0xE1, FAKE_XMP) in segs and (0xEB, FAKE_JUMBF) in segs
    with Image.open(io.BytesIO(provider)) as im:
        im.load()
        done = finish(
            im.convert("RGB"), provider, aspect_ratio="4:5", width=800, grain_level=1, seed=1
        )
    assert done.provenance_kept
    assert FAKE_XMP in done.data and FAKE_JUMBF in done.data
    assert (done.width, done.height) == (800, 1000)
    with Image.open(io.BytesIO(done.data)) as out:
        assert out.format == "JPEG"
        assert out.info.get("icc_profile")


def test_provenance_from_png_chunks() -> None:
    im = Image.new("RGB", (64, 64), (10, 20, 30))
    buf = io.BytesIO()
    from PIL import PngImagePlugin

    info = PngImagePlugin.PngInfo()
    info.add_itxt("XML:com.adobe.xmp", "<x:xmpmeta>png</x:xmpmeta>")
    im.save(buf, "PNG", pnginfo=info)
    segs = provenance_segments(buf.getvalue())
    assert segs and segs[0][0] == 0xE1 and b"<x:xmpmeta>png</x:xmpmeta>" in segs[0][1]
    jpeg = io.BytesIO()
    im.save(jpeg, "JPEG")
    out = insert_segments(jpeg.getvalue(), segs)
    assert b"<x:xmpmeta>png</x:xmpmeta>" in out
    with Image.open(io.BytesIO(out)) as decoded:
        decoded.load()  # still a valid JPEG


def test_shot_job_keeps_provider_provenance_in_every_output() -> None:
    d, _, repo, storage = shot_deps({"*": "provenance"})
    assert handle_photoshoot_shot(shot_job(shot_input()), d) in ("SUCCEEDED", "NEEDS_REVIEW")
    fin = repo.finished[0]
    assert fin.output_keys
    for key in fin.output_keys:
        data = storage.objects[key]
        assert FAKE_XMP in data and FAKE_JUMBF in data
    assert all(o["provenanceKept"] for o in fin.qc["outputs"])


# ---------- the job ----------


def test_shot_job_outputs_ranked_with_trace_per_step() -> None:
    d, fake, repo, _storage = shot_deps()
    outcome = handle_photoshoot_shot(shot_job(shot_input()), d)
    assert outcome in ("SUCCEEDED", "NEEDS_REVIEW")
    fin = repo.finished[0]
    outputs = fin.qc["outputs"]
    # 3 candidates on the free route (routing.yaml): best first, JPEG at the Brand Kit width.
    assert [o["rank"] for o in outputs] == list(range(len(outputs)))
    assert len(outputs) >= 1 and outputs[0]["top"]
    assert all(o["contentType"] == "image/jpeg" and o["width"] == 1000 for o in outputs)
    scores = [o["score"] for o in outputs]
    assert scores == sorted(scores, reverse=True)
    adapters = [t.adapter for t in fin.traces]
    assert "local/prepare_refs" in adapters
    assert "local/ranking" in adapters
    assert "local/geometry" in adapters
    assert "local/color_lab" in adapters
    assert "local/finishing" in adapters
    assert any(a.startswith("fake:apinex") for a in adapters)
    assert [t.attempt for t in fin.traces] == list(range(len(fin.traces)))
    ps = fin.qc["photoshoot"]
    assert ps["geometry"] and "thigh" in ps["geometry"]
    assert ps["colorCorrection"] and "deltaEAfter" in ps["colorCorrection"][0]
    assert fin.qc["promptVersion"].startswith("photoshoot_shot/default@3")
    assert fin.trace_common["structuredInput"]["shotType"] == "FRONT_FULL"
    # One Router call (the free route; candidates are requests inside the adapter).
    assert fake.calls == ["apinex:grok-imagine-2"]


def test_back_shot_without_back_photo_is_refused_before_any_call() -> None:
    d, fake, repo, _ = shot_deps()
    outcome = handle_photoshoot_shot(shot_job(shot_input(shotType="BACK_FULL")), d)
    assert outcome == "JOB_INPUT_INVALID"
    assert repo.finished[0].qc["input"]["reason"] == "BACK_PHOTO_MISSING"
    assert fake.calls == []


def test_back_shot_with_back_photo_runs() -> None:
    d, _, repo, _ = shot_deps()
    refs = [
        {"mediaId": "p1", "role": "PERSONA", "photoRole": None},
        {"mediaId": "b1", "role": "GARMENT", "photoRole": "BACK"},
    ]
    assert handle_photoshoot_shot(shot_job(shot_input(shotType="BACK_FULL", refs=refs)), d) in (
        "SUCCEEDED",
        "NEEDS_REVIEW",
    )
    assert repo.finished[0].output_keys


def test_detail_pass_only_when_detail_checks_are_borderline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    refs = [
        {"mediaId": "p1", "role": "PERSONA", "photoRole": None},
        {"mediaId": "g1", "role": "GARMENT", "photoRole": "FRONT"},
        {"mediaId": "d1", "role": "DETAIL", "photoRole": "DETAIL"},
    ]
    # Clean QC: no detail pass.
    d, fake, repo, _ = shot_deps()
    handle_photoshoot_shot(shot_job(shot_input(refs=refs)), d)
    assert len(fake.calls) == 1
    assert repo.finished[0].qc["photoshoot"]["detailPass"] == {"ran": False}

    # A borderline logo check: exactly one detail pass, recorded in the trace.
    d, fake, repo, _ = shot_deps()
    original = d.qc.run

    def borderline(qc_in, out):  # type: ignore[no-untyped-def]
        return [*original(qc_in, out), QcResult("logo_text", "soft", "BORDERLINE", 0.5)]

    monkeypatch.setattr(d.qc, "run", borderline)
    handle_photoshoot_shot(shot_job(shot_input(refs=refs)), d)
    assert len(fake.calls) == 2  # the shot, then exactly one detail pass
    fin = repo.finished[0]
    assert fin.qc["photoshoot"]["detailPass"]["ran"] is True
    assert fin.status == "NEEDS_REVIEW"


def test_regeneration_reason_reaches_the_prompt() -> None:
    d, _, repo, _ = shot_deps()
    inp = shot_input(regenerate={"reason": "COLOR_WRONG", "comment": None})
    handle_photoshoot_shot(shot_job(inp), d)
    assert repo.finished[0].trace_common["structuredInput"]["regenerate"] == "COLOR_WRONG"


def test_all_providers_failing_releases_with_provider_error() -> None:
    d, _, repo, storage = shot_deps({"*": "5xx"})
    assert handle_photoshoot_shot(shot_job(shot_input()), d) == "PROVIDER_ERROR"
    fin = repo.finished[0]
    assert fin.status == "FAILED" and fin.output_keys == []
    assert not any(k.startswith("shops/shop1/jobs/") for k in storage.objects)


def test_invalid_shot_input() -> None:
    d, _, _repo, _ = shot_deps()
    assert handle_photoshoot_shot(shot_job({"productId": "x"}), d) == "JOB_INPUT_INVALID"


# ---------- identity pack ----------


def pack_input(**over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "packId": "pack1",
        "description": {
            "gender": "FEMALE",
            "ageBand": "26_35",
            "heightCm": 170,
            "bodyShape": "AVERAGE",
            "skinTone": "MEDIUM",
            "hair": "LONG_WAVY",
        },
        "text": None,
        "count": 6,
    }
    base.update(over)
    return base


def test_identity_pack_makes_six_images_of_one_person() -> None:
    d, fake, repo, storage = shot_deps()
    assert handle_identity_pack(shot_job(pack_input(), "IDENTITY_PACK_CREATE"), d) == "SUCCEEDED"
    fin = repo.finished[0]
    assert len(fin.output_keys) == 6
    assert all(storage.content_types[k] == "image/jpeg" for k in fin.output_keys)
    assert len(fake.calls) == 6  # the first from text, five more keeping its identity
    assert fin.trace_common["structuredInput"]["count"] == 6
    assert fin.qc["promptVersion"] == "identity_pack_create/default@3"


def test_identity_pack_refuses_a_likeness_request() -> None:
    d, fake, _repo, _ = shot_deps()
    job = shot_job(pack_input(text="شبیه یک بازیگر معروف"), "IDENTITY_PACK_CREATE")
    assert handle_identity_pack(job, d) == "CONTENT_REFUSED"
    assert fake.calls == []


def test_identity_pack_fails_when_the_first_image_fails() -> None:
    d, _, repo, _ = shot_deps({"*": "5xx"})
    assert (
        handle_identity_pack(shot_job(pack_input(), "IDENTITY_PACK_CREATE"), d) == "PROVIDER_ERROR"
    )
    assert repo.finished[0].output_keys == []


def test_describe_person() -> None:
    from ai_worker.ai.photoshoot import PersonaDescription

    text = describe_person(PersonaDescription.model_validate(pack_input()["description"]))
    assert text.startswith("a woman around thirty") and "170 cm" in text


# ---------- provenance survives media processing (publish path, rule 8) ----------


def _riff_chunks(webp: bytes) -> dict[bytes, bytes]:
    import struct as _struct

    out: dict[bytes, bytes] = {}
    i = 12
    while i + 8 <= len(webp):
        kind = webp[i : i + 4]
        (size,) = _struct.unpack("<I", webp[i + 4 : i + 8])
        out[kind] = webp[i + 8 : i + 8 + size]
        i += 8 + size + (size % 2)
    return out


def test_processing_keeps_provider_provenance_only_for_ai_media() -> None:
    from ai_worker.media.processing import process_image

    provider = fake_signed_image(GenerationRequest(prompt="x"))
    with Image.open(io.BytesIO(provider)) as im:
        im.load()
        done = finish(
            im.convert("RGB"), provider, aspect_ratio="4:5", width=1300, grain_level=0, seed=1
        )
    ai = process_image(done.data, keep_provenance=True)
    segs = provenance_segments(ai.original)
    assert (0xE1, FAKE_XMP) in segs
    assert (0xEB, FAKE_JUMBF) in segs
    for d in ai.derivatives.values():
        chunks = _riff_chunks(d.data)
        assert chunks[b"XMP "] == FAKE_XMP[len(b"http://ns.adobe.com/xap/1.0/\x00") :]
        assert FAKE_JUMBF[16:] in chunks[b"C2PA"]
        Image.open(io.BytesIO(d.data)).load()  # still a valid WebP
    for crop in ai.social.values():
        assert (0xEB, FAKE_JUMBF) in provenance_segments(crop.data)

    seller = process_image(done.data)
    assert provenance_segments(seller.original) == []
    for d in seller.derivatives.values():
        assert b"C2PA" not in _riff_chunks(d.data)
        assert b"XMP " not in _riff_chunks(d.data)


# ---------- Q13 ΔE limit, Q181 small area, Q182 poses ----------


def test_color_correction_skips_a_garment_too_small_to_trust() -> None:
    # Random colours everywhere: no region shares the centre's colour, so there is no garment.
    rng = np.random.default_rng(3)
    noise = rng.integers(0, 255, size=(400, 300, 3), dtype=np.uint8)
    src = Image.fromarray(noise, "RGB")
    fixed = correct_color(src, hex_to_lab("#B02C34"))
    assert fixed.skipped == "SMALL_AREA"
    assert fixed.shift_ab == (0.0, 0.0)
    assert fixed.area_share < MIN_GARMENT_AREA


def test_shot_goes_to_review_when_colour_stays_far_from_target() -> None:
    d, _, repo, _ = shot_deps()
    # The fake output's garment is nowhere near pure green: one correction (≤25 in a/b) can't
    # reach it, so ΔE after correction stays above 5.
    handle_photoshoot_shot(shot_job(shot_input(colorTarget="#00FF00")), d)
    fin = repo.finished[0]
    row = fin.qc["photoshoot"]["colorCorrection"][0]
    assert row["deltaEAfter"] > DELTA_E_MAX
    assert row["verdict"] == "FAIL"
    assert fin.status == "NEEDS_REVIEW"


def test_identity_pack_uses_the_six_fixed_angles_of_q182() -> None:
    assert len(PACK_POSES) == 6
    joined = " | ".join(PACK_POSES).lower()
    for angle in ("front view", "from the left", "from the right", "half-body", "back view"):
        assert angle in joined
    assert "close-up of the face" in PACK_POSES[5].lower()
    # @3 (owner request 2026-12-20): relaxed catalogue poses, never the stiff ID-photo pose.
    assert "standing straight" not in joined
    assert "neutral expression" not in joined
    assert "smile" in joined
