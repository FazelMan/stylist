import io
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from PIL import Image

from ai_worker.router.embedding import (
    DIMENSION,
    EmbedderMissingError,
    FakeEmbedder,
    Labels,
    embedder_from,
    find_garments,
)
from ai_worker.visual import (
    EMBED_DERIVATIVE,
    MediaToEmbed,
    VisualQuery,
    embed_products,
    handle_query,
    sweep,
)


def png(color: tuple[int, int, int], size: tuple[int, int] = (300, 400)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, "PNG")
    return buf.getvalue()


class FakeStorage:
    def __init__(self, objects: dict[str, bytes] | None = None, fail_get: bool = False) -> None:
        self.objects = dict(objects or {})
        self.deleted: list[str] = []
        self.fail_get = fail_get
        self.fail_delete = False

    def get(self, key: str) -> bytes | None:
        if self.fail_get:
            raise ConnectionError("storage down")
        return self.objects.get(key)

    def put(self, key: str, data: bytes, content_type: str) -> None:
        self.objects[key] = data

    def delete(self, keys: list[str]) -> None:
        if self.fail_delete:
            raise ConnectionError("storage down")
        for k in keys:
            self.deleted.append(k)
            self.objects.pop(k, None)

    def put_public(self, key: str, data: bytes, content_type: str) -> None: ...
    def delete_public(self, keys: list[str]) -> None: ...


class FakeRepo:
    def __init__(self, media: list[MediaToEmbed] | None = None) -> None:
        self.finished: list[tuple[str, list[dict[str, Any]], str]] = []
        self.failed: list[tuple[str, str]] = []
        self.media = list(media or [])
        self.vectors: dict[str, tuple[list[float] | None, str]] = {}
        self.fail_finish = False
        # id → photo key still on the row (cleared only after the delete succeeded)
        self.keys: dict[str, str | None] = {}
        self.expired: set[str] = set()

    def claim_query(self) -> VisualQuery | None:
        return None

    def finish_query(self, q: VisualQuery, garments: list[dict[str, Any]], model: str) -> bool:
        if self.fail_finish:
            raise RuntimeError("db down")
        self.finished.append((q.id, garments, model))
        return True

    def fail_query(self, q: VisualQuery, code: str) -> bool:
        self.failed.append((q.id, code))
        return True

    def requeue_abandoned(self) -> None: ...

    def leftover_photos(self, limit: int) -> list[tuple[str, str]]:
        return [(i, k) for i, k in self.keys.items() if k][:limit]

    def photo_deleted(self, ids: list[str]) -> None:
        for i in ids:
            self.keys[i] = None

    def delete_expired(self) -> int:
        gone = [i for i in self.expired if self.keys.get(i) is None]
        for i in gone:
            self.expired.discard(i)
            self.keys.pop(i, None)
        return len(gone)

    def media_to_embed(self, model: str, limit: int) -> list[MediaToEmbed]:
        return [m for m in self.media if self.vectors.get(m.id, (None, ""))[1] != model][:limit]

    def set_embedding(self, m: MediaToEmbed, vector: list[float] | None, model: str) -> None:
        self.vectors[m.id] = (vector, model)

    def publish_model(self, model: str | None) -> None: ...


KEY = "visual/vs1/photo"


def test_query_stores_garments_and_deletes_the_photo() -> None:
    storage = FakeStorage({KEY: png((200, 30, 30))})
    repo = FakeRepo()
    out = handle_query(VisualQuery("vs1", KEY, 1), repo, storage, FakeEmbedder(), None)
    assert out == "done"
    assert KEY not in storage.objects and storage.deleted == [KEY]
    [(qid, garments, model)] = repo.finished
    assert qid == "vs1" and model == FakeEmbedder.model_id
    assert len(garments) == 1 and garments[0]["category"] is None
    assert len(garments[0]["vector"]) == DIMENSION
    assert abs(np.linalg.norm(garments[0]["vector"]) - 1) < 1e-3


def test_invalid_photo_fails_and_is_deleted() -> None:
    storage = FakeStorage({KEY: b"not an image"})
    repo = FakeRepo()
    out = handle_query(VisualQuery("vs1", KEY, 1), repo, storage, FakeEmbedder(), None)
    assert out == "invalid"
    assert repo.failed == [("vs1", "VISUAL_SEARCH_IMAGE_INVALID")]
    assert KEY not in storage.objects


def test_missing_photo_fails() -> None:
    repo = FakeRepo()
    out = handle_query(VisualQuery("vs1", KEY, 1), repo, FakeStorage(), FakeEmbedder(), None)
    assert out == "missing" and repo.failed == [("vs1", "VISUAL_SEARCH_IMAGE_MISSING")]


def test_error_still_deletes_the_photo() -> None:
    storage = FakeStorage({KEY: png((10, 10, 10))})
    repo = FakeRepo()
    repo.fail_finish = True
    out = handle_query(VisualQuery("vs1", KEY, 1), repo, storage, FakeEmbedder(), None)
    assert out == "error"
    assert repo.failed == [("vs1", "VISUAL_SEARCH_FAILED")]
    assert KEY not in storage.objects


def test_failed_delete_keeps_the_key_and_the_sweep_retries() -> None:
    storage = FakeStorage({KEY: png((200, 30, 30))})
    storage.fail_delete = True
    repo = FakeRepo()
    repo.keys["vs1"] = KEY
    assert handle_query(VisualQuery("vs1", KEY, 1), repo, storage, FakeEmbedder(), None) == "done"
    # Not deleted: the row still points at the photo (never an orphan file).
    assert KEY in storage.objects and repo.keys["vs1"] == KEY
    sweep(repo, storage)
    assert KEY in storage.objects and repo.keys["vs1"] == KEY
    storage.fail_delete = False
    sweep(repo, storage)
    assert KEY not in storage.objects and repo.keys["vs1"] is None


def test_expired_row_goes_only_after_its_photo() -> None:
    storage = FakeStorage({KEY: b"x"})
    storage.fail_delete = True
    repo = FakeRepo()
    repo.keys["vs1"] = KEY
    repo.expired.add("vs1")
    sweep(repo, storage)
    assert "vs1" in repo.keys  # kept: its photo is still stored
    storage.fail_delete = False
    sweep(repo, storage)
    assert "vs1" not in repo.keys and KEY not in storage.objects


def test_products_get_vectors_once_per_model() -> None:
    m1 = MediaToEmbed("m1", "s1", "shops/s1/media/m1/original.jpg")
    m2 = MediaToEmbed("m2", "s1", "shops/s1/media/m2/original.jpg")
    storage = FakeStorage({f"shops/s1/media/m1/{EMBED_DERIVATIVE}": png((0, 0, 200))})
    repo = FakeRepo([m1, m2])
    embedder = FakeEmbedder()
    assert embed_products(repo, storage, embedder, 8) == 2
    vec, model = repo.vectors["m1"]
    assert model == embedder.model_id and vec is not None and len(vec) == DIMENSION
    # No derivative: marked with the model and an empty vector, not retried forever.
    assert repo.vectors["m2"] == (None, embedder.model_id)
    assert embed_products(repo, storage, embedder, 8) == 0


def test_same_image_gives_same_vector_for_product_and_query() -> None:
    raw = png((120, 60, 20))
    e = FakeEmbedder()
    product = e.embed([Image.open(io.BytesIO(raw))])[0]
    [g] = find_garments(Image.open(io.BytesIO(raw)), e, None)
    assert float(product @ g.vector) > 0.999


def _labels(model_id: str) -> Labels:
    rng = np.random.default_rng(1)
    v = rng.standard_normal((3, DIMENSION)).astype(np.float32)
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    return Labels(["shirt", "jeans", "face"], ["tops.shirt", "bottoms.jeans", "none"], v, model_id)


class _ByRegion:
    """Embedder that returns a label vector per crop: full image → `full`, halves → upper/lower."""

    model_id = "test-model"

    def __init__(self, labels: Labels, full: int, upper: int, lower: int) -> None:
        self._v = labels.vectors
        self._order = [full, upper, lower]

    def embed(self, images: list[Image.Image]) -> np.ndarray:
        return np.stack([self._v[i] for i in self._order[: len(images)]])


def test_person_photo_gives_top_and_bottom() -> None:
    labels = _labels("test-model")
    found = find_garments(Image.new("RGB", (300, 600)), _ByRegion(labels, 2, 0, 1), labels)
    assert sorted(g.category for g in found) == ["bottoms.jeans", "tops.shirt"]


def test_product_photo_is_one_garment() -> None:
    labels = _labels("test-model")
    found = find_garments(Image.new("RGB", (300, 300)), _ByRegion(labels, 0, 0, 1), labels)
    assert [g.category for g in found] == ["tops.shirt"]
    assert found[0].box == (0.0, 0.0, 1.0, 1.0)


def test_labels_of_another_model_are_ignored() -> None:
    labels = _labels("other-model")
    found = find_garments(Image.new("RGB", (300, 300)), _ByRegion(labels, 0, 0, 1), labels)
    assert [g.category for g in found] == [""]


def test_embedder_backend(tmp_path: Path) -> None:
    assert embedder_from(tmp_path, "off", True) is None
    assert isinstance(embedder_from(tmp_path, "fake", False), FakeEmbedder)
    assert isinstance(embedder_from(tmp_path, "auto", True), FakeEmbedder)
    assert embedder_from(tmp_path, "auto", False) is None
    with pytest.raises(EmbedderMissingError):
        embedder_from(tmp_path, "siglip", True)
