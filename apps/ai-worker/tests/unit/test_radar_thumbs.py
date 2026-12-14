"""Radar thumbnails (ADR 0051): no database, no network."""

import io
from contextlib import nullcontext
from typing import Any

import pytest
from PIL import Image

from ai_worker.radar_thumbs import (
    MAX_PIXELS,
    RadarPhoto,
    ThumbError,
    make_thumb,
    process_thumbs,
    thumb_key,
)


def _jpeg(w: int, h: int, color: str = "red") -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), color).save(buf, "JPEG")
    return buf.getvalue()


class FakeStorage:
    def __init__(self, objects: dict[str, bytes]) -> None:
        self.objects = dict(objects)
        self.public: dict[str, tuple[bytes, str]] = {}
        self.deleted: list[str] = []
        self.fail_put = False

    def get(self, key: str) -> bytes | None:
        return self.objects.get(key)

    def put(self, key: str, data: bytes, content_type: str) -> None:
        self.objects[key] = data

    def delete(self, keys: list[str]) -> None:
        for k in keys:
            self.deleted.append(k)
            self.objects.pop(k, None)

    def put_public(self, key: str, data: bytes, content_type: str) -> None:
        if self.fail_put:
            raise ConnectionError("storage down")
        self.public[key] = (data, content_type)

    def delete_public(self, keys: list[str]) -> None: ...


class FakeRepo:
    def __init__(self, photos: list[RadarPhoto]) -> None:
        self.pending = list(photos)
        self.ready_rows: dict[str, tuple[str, int, int]] = {}
        self.failed_rows: dict[str, str] = {}

    def transaction(self) -> Any:
        return nullcontext()

    def next_pending(self) -> RadarPhoto | None:
        return self.pending[0] if self.pending else None

    def ready(self, photo: RadarPhoto, key: str, width: int, height: int) -> None:
        self.pending.remove(photo)
        self.ready_rows[photo.id] = (key, width, height)

    def failed(self, photo: RadarPhoto, code: str) -> None:
        self.pending.remove(photo)
        self.failed_rows[photo.id] = code


def test_thumb_is_a_400px_webp_and_never_upscaled() -> None:
    t = make_thumb(_jpeg(1200, 1600))
    assert (t.width, t.height) == (400, 533)
    with Image.open(io.BytesIO(t.data)) as img:
        assert img.format == "WEBP"
    small = make_thumb(_jpeg(300, 400))
    assert (small.width, small.height) == (300, 400)


def test_bad_or_huge_photos_are_refused() -> None:
    with pytest.raises(ThumbError) as bad:
        make_thumb(b"<html>not an image</html>")
    assert bad.value.code == "IMAGE_INVALID"
    side = int(MAX_PIXELS**0.5) + 10
    buf = io.BytesIO()
    Image.new("L", (side, side)).save(buf, "PNG")
    with pytest.raises(ThumbError) as huge:
        make_thumb(buf.getvalue())
    assert huge.value.code == "IMAGE_TOO_LARGE"


def test_process_makes_ready_thumbs_and_always_deletes_the_raw_file() -> None:
    good = RadarPhoto("rimg_good", "radar/raw/rimg_good")
    broken = RadarPhoto("rimg_bad", "radar/raw/rimg_bad")
    gone = RadarPhoto("rimg_gone", "radar/raw/rimg_gone")
    storage = FakeStorage({good.raw_key: _jpeg(800, 1000), broken.raw_key: b"nope"})
    repo = FakeRepo([good, broken, gone])
    assert process_thumbs(repo, storage, limit=10) == 3
    assert repo.ready_rows == {"rimg_good": (thumb_key("rimg_good"), 400, 500)}
    assert repo.failed_rows == {"rimg_bad": "IMAGE_INVALID", "rimg_gone": "IMAGE_MISSING"}
    assert storage.public[thumb_key("rimg_good")][1] == "image/webp"
    assert set(storage.deleted) == {good.raw_key, broken.raw_key, gone.raw_key}


def test_a_storage_failure_keeps_the_raw_file_for_the_next_turn() -> None:
    photo = RadarPhoto("rimg_x", "radar/raw/rimg_x")
    storage = FakeStorage({photo.raw_key: _jpeg(800, 800)})
    storage.fail_put = True
    repo = FakeRepo([photo])
    with pytest.raises(ConnectionError):
        process_thumbs(repo, storage, limit=5)
    assert storage.deleted == []
    assert repo.pending == [photo]


def test_limit_is_respected() -> None:
    photos = [RadarPhoto(f"rimg_{i}", f"radar/raw/rimg_{i}") for i in range(5)]
    storage = FakeStorage({p.raw_key: _jpeg(500, 500) for p in photos})
    repo = FakeRepo(photos)
    assert process_thumbs(repo, storage, limit=2) == 2
    assert len(repo.pending) == 3
