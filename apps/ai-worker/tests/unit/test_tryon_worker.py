"""M1.9 in the worker: the shopper's photo and the try-on result live only in shopper-private
(CLAUDE.md rule 7), and SHOPPER_PHOTO_CHECK refuses a photo before any credit is used. FakeAdapter
only (no network)."""

import io
from dataclasses import dataclass, field
from typing import Any

from PIL import Image
from test_ai_job import GARMENT, MemRepo, MemStorage, deps, job, person_png
from test_photoshoot import shot_job

from ai_worker.ai.job import RefRow, handle_ai_job
from ai_worker.ai.photo_check import handle_photo_check, verdict

REFS = [{"mediaId": "photo1", "role": "PERSON"}, {"mediaId": "g1", "role": "GARMENT"}]


@dataclass
class ShopperRepo(MemRepo):
    photos: dict[str, RefRow] = field(default_factory=dict)
    checking: set[str] = field(default_factory=set)
    results: dict[str, tuple[str, str | None]] = field(default_factory=dict)

    def load_shopper_photo(self, shop_id: str, photo_id: str) -> RefRow | None:
        return self.photos.get(photo_id) if photo_id not in self.checking else None

    def shopper_photo_for_check(self, shop_id: str, photo_id: str) -> RefRow | None:
        return self.photos.get(photo_id) if photo_id in self.checking else None

    def set_shopper_photo(
        self, shop_id: str, photo_id: str, status: str, reason: str | None
    ) -> None:
        self.results[photo_id] = (status, reason)


def setup(
    photo: bytes | None, *, checking: bool = False, script: dict[str, str] | None = None
) -> tuple[Any, Any, ShopperRepo, MemStorage, MemStorage]:
    repo = ShopperRepo(
        {"g1": RefRow("g1", "shops/shop1/g1.png")},
        photos={"photo1": RefRow("photo1", "p/abc")},
        checking={"photo1"} if checking else set(),
    )
    shop_store = MemStorage({"shops/shop1/g1.png": GARMENT})
    shopper_store = MemStorage({"p/abc": photo} if photo is not None else {})
    d, fake, _, _ = deps(script, repo=repo, storage=shop_store)
    d.shopper_storage = shopper_store
    return d, fake, repo, shop_store, shopper_store


def jpeg_with_exif() -> bytes:
    im = Image.open(io.BytesIO(person_png())).convert("RGB")
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"  # Make
    buf = io.BytesIO()
    im.save(buf, "JPEG", exif=exif.tobytes())
    return buf.getvalue()


def test_tryon_reads_the_photo_and_writes_the_result_only_in_the_shopper_bucket() -> None:
    d, _, repo, shop_store, shopper_store = setup(person_png())
    assert handle_ai_job(job("CONSUMER_TRYON", REFS), d) == "SUCCEEDED"
    key = repo.finished[0].output_keys[0]
    assert key.startswith("tryon/job1/")
    assert key in shopper_store.objects
    assert set(shop_store.objects) == {"shops/shop1/g1.png"}


def test_tryon_without_an_approved_photo_makes_no_call() -> None:
    d, fake, _repo, _, _ = setup(person_png(), checking=True)
    assert handle_ai_job(job("CONSUMER_TRYON", REFS), d) == "JOB_INPUT_INVALID"
    assert fake.calls == []


def test_tryon_without_the_shopper_bucket_refuses() -> None:
    d, fake, _, _, _ = setup(person_png())
    d.shopper_storage = None
    assert handle_ai_job(job("CONSUMER_TRYON", REFS), d) == "JOB_INPUT_INVALID"
    assert fake.calls == []


def test_photo_check_approves_and_rewrites_the_file_without_exif() -> None:
    d, fake, repo, _, shopper_store = setup(jpeg_with_exif(), checking=True)
    assert handle_photo_check(shot_job({"photoId": "photo1"}, "SHOPPER_PHOTO_CHECK"), d) == (
        "SUCCEEDED"
    )
    assert repo.results["photo1"] == ("APPROVED", None)
    assert fake.calls, "the check is one Router call"
    clean = Image.open(io.BytesIO(shopper_store.objects["p/abc"]))
    assert clean.format == "PNG" and len(clean.getexif()) == 0
    assert repo.finished[0].traces, "a trace for every attempt (rule 11)"
    assert repo.finished[0].qc["photo"] == {"reason": None}


def test_photo_check_refuses_a_broken_file_before_any_call() -> None:
    d, fake, repo, _, _ = setup(b"not an image", checking=True)
    assert handle_photo_check(shot_job({"photoId": "photo1"}, "SHOPPER_PHOTO_CHECK"), d) == (
        "PHOTO_REJECTED"
    )
    assert repo.results["photo1"] == ("REJECTED", "CORRUPT")
    assert fake.calls == []


def test_photo_check_of_a_file_never_uploaded() -> None:
    d, fake, repo, _, _ = setup(None, checking=True)
    handle_photo_check(shot_job({"photoId": "photo1"}, "SHOPPER_PHOTO_CHECK"), d)
    assert repo.results["photo1"] == ("REJECTED", "NOT_UPLOADED")
    assert fake.calls == []


def test_photo_check_provider_down_refuses_with_check_failed() -> None:
    d, _, repo, _, _ = setup(person_png(), checking=True, script={"*": "5xx"})
    out = handle_photo_check(shot_job({"photoId": "photo1"}, "SHOPPER_PHOTO_CHECK"), d)
    assert out == "PROVIDER_ERROR"
    assert repo.results["photo1"] == ("REJECTED", "CHECK_FAILED")


def test_photo_check_never_reaches_a_killed_provider() -> None:
    d, _fake, repo, _, _ = setup(person_png(), checking=True)
    d2, fake2, _, _ = deps(
        repo=repo,
        storage=MemStorage({}),
        providers_override={"apinex": {"allows_personal_images": False}},
    )
    d2.shopper_storage = d.shopper_storage
    handle_photo_check(shot_job({"photoId": "photo1"}, "SHOPPER_PHOTO_CHECK"), d2)
    assert fake2.calls == []
    assert repo.results["photo1"] == ("REJECTED", "CHECK_FAILED")


def test_verdict_refuses_children_uncertain_age_and_bad_framing() -> None:
    ok = {"people": 1, "framing": "FULL_BODY", "facing": "FRONT", "age_group": "ADULT"}
    assert verdict(ok) is None
    assert verdict({**ok, "framing": "HALF_BODY"}) is None
    assert verdict({**ok, "age_group": "MINOR"}) == "MINOR"
    assert verdict({**ok, "age_group": "UNSURE"}) == "MINOR"
    assert verdict({**ok, "people": 0}) == "NO_PERSON"
    assert verdict({**ok, "people": 2}) == "MANY_PEOPLE"
    assert verdict({**ok, "framing": "FACE_ONLY"}) == "NOT_FULL_BODY"
    assert verdict({**ok, "facing": "SIDE"}) == "NOT_FACING"


def test_photo_check_without_the_shopper_bucket_never_leaves_the_photo_checking() -> None:
    d, fake, repo, _, _ = setup(person_png(), checking=True)
    d.shopper_storage = None
    out = handle_photo_check(shot_job({"photoId": "photo1"}, "SHOPPER_PHOTO_CHECK"), d)
    assert out == "JOB_INPUT_INVALID"
    assert repo.results["photo1"] == ("REJECTED", "CHECK_FAILED")
    assert fake.calls == []
