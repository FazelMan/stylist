"""Visual search in the worker (M2.2, ADR 0021).

1. Buyer queries (`visual_searches`, a platform table): claimed before any job, the garments of
   the photo are found and stored with their vectors, and the photo is deleted from
   shopper-private at once, whatever the outcome (CLAUDE.md rule 7). Expired rows are deleted.
2. Product vectors: published or approved product images without a vector of the current model
   get one (`media.embedding`); the media trigger then reindexes the product (M2.1 outbox).

No photo, key or vector is ever logged.
"""

import io
import json
from dataclasses import dataclass
from typing import Any, Protocol

import numpy as np
import psycopg
from PIL import Image, UnidentifiedImageError

from ai_worker.log import log
from ai_worker.router.embedding import Garment, ImageEmbedder, Labels, find_garments
from ai_worker.storage import Storage

# [پیکربندی] A query whose worker vanished is tried this many times.
MAX_ATTEMPTS = 3
LOCK_SECONDS = 60
# Product image the vector is made from: the 400 px WebP derivative (media/processing.py).
EMBED_DERIVATIVE = "w400.webp"
# Largest buyer photo decoded (the API caps the upload size too).
MAX_PIXELS = 40_000_000
# settings key: model of the running worker's embedder, or null (visual search off). The API reads
# it to answer VISUAL_SEARCH_UNAVAILABLE and to index only vectors of this model.
MODEL_SETTING = "visual.embeddingModel"


@dataclass(frozen=True)
class VisualQuery:
    id: str
    image_key: str | None
    attempts: int


@dataclass(frozen=True)
class MediaToEmbed:
    id: str
    shop_id: str
    storage_key: str


class VisualRepo(Protocol):
    def claim_query(self) -> VisualQuery | None: ...
    def finish_query(self, q: VisualQuery, garments: list[dict[str, Any]], model: str) -> bool: ...
    def fail_query(self, q: VisualQuery, code: str) -> bool: ...
    def requeue_abandoned(self) -> None:
        """Queries whose worker vanished: back to the queue, or FAILED after the last attempt."""
        ...

    def leftover_photos(self, limit: int) -> list[tuple[str, str]]:
        """(id, photo key) of finished or expired queries whose photo is still stored."""
        ...

    def photo_deleted(self, ids: list[str]) -> None:
        """Clears the photo key of these queries (only after the files are gone)."""
        ...

    def delete_expired(self) -> int: ...

    def media_to_embed(self, model: str, limit: int) -> list[MediaToEmbed]: ...
    def set_embedding(self, m: MediaToEmbed, vector: list[float] | None, model: str) -> None: ...
    def publish_model(self, model: str | None) -> None: ...


def _vector(v: np.ndarray) -> list[float]:
    return [round(float(x), 6) for x in v]


def garments_json(garments: list[Garment]) -> list[dict[str, Any]]:
    return [
        {
            "box": [round(x, 4) for x in g.box],
            "category": g.category or None,
            "confidence": round(g.confidence, 4),
            "vector": _vector(g.vector),
        }
        for g in garments
    ]


def _open(raw: bytes) -> Image.Image | None:
    try:
        img = Image.open(io.BytesIO(raw))
        if img.width * img.height > MAX_PIXELS:
            return None
        img.load()
        return img.convert("RGB")
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return None


def handle_query(
    q: VisualQuery,
    repo: VisualRepo,
    storage: Storage,
    embedder: ImageEmbedder,
    labels: Labels | None,
) -> str:
    """One buyer query; the photo is gone from storage when this returns."""
    try:
        raw = storage.get(q.image_key) if q.image_key else None
        if raw is None:
            repo.fail_query(q, "VISUAL_SEARCH_IMAGE_MISSING")
            return "missing"
        img = _open(raw)
        del raw
        if img is None:
            repo.fail_query(q, "VISUAL_SEARCH_IMAGE_INVALID")
            return "invalid"
        found = find_garments(img, embedder, labels)
        repo.finish_query(q, garments_json(found), embedder.model_id)
        return "done"
    except Exception as err:
        # The photo is deleted below either way, so a retry could not read it: the query fails
        # and the buyer sends it again.
        log("visual search error", searchId=q.id, error=type(err).__name__)
        repo.fail_query(q, "VISUAL_SEARCH_FAILED")
        return "error"
    finally:
        if q.image_key:
            _delete_photos(repo, storage, [(q.id, q.image_key)])


def _delete_photos(repo: VisualRepo, storage: Storage, photos: list[tuple[str, str]]) -> bool:
    """Deletes the files first and only then forgets their keys: a failed delete leaves the key
    on the row, and the next sweep tries again (CLAUDE.md rule 7: no photo without a pointer)."""
    if not photos:
        return True
    try:
        storage.delete([key for _, key in photos])
    except Exception as err:
        log("visual photo delete failed; retried by the sweep", error=type(err).__name__)
        return False
    repo.photo_deleted([qid for qid, _ in photos])
    return True


def sweep(repo: VisualRepo, storage: Storage, limit: int = 100) -> None:
    """Every loop turn: abandoned queries, photos still stored, expired rows (in this order, so an
    expired row is deleted only once its photo is gone)."""
    repo.requeue_abandoned()
    if _delete_photos(repo, storage, repo.leftover_photos(limit)):
        repo.delete_expired()


def embed_products(repo: VisualRepo, storage: Storage, embedder: ImageEmbedder, limit: int) -> int:
    """Embeds up to `limit` product images; returns how many were handled. An image whose
    derivative is missing or unreadable gets an empty vector with the model (not retried)."""
    batch = repo.media_to_embed(embedder.model_id, limit)
    if not batch:
        return 0
    images: list[tuple[MediaToEmbed, Image.Image | None]] = []
    for m in batch:
        prefix = m.storage_key.rsplit("/", 1)[0] + "/"
        raw = storage.get(prefix + EMBED_DERIVATIVE)
        images.append((m, _open(raw) if raw else None))
    ok = [(m, img) for m, img in images if img is not None]
    if ok:
        vectors = embedder.embed([img for _, img in ok])
        for (m, _), vec in zip(ok, vectors, strict=True):
            repo.set_embedding(m, _vector(vec), embedder.model_id)
    for m, img in images:
        if img is None:
            log("product image not embeddable", shopId=m.shop_id, mediaId=m.id)
            repo.set_embedding(m, None, embedder.model_id)
    return len(batch)


_CLAIM = """
WITH next AS (
  SELECT id FROM visual_searches
  WHERE status = 'QUEUED' AND attempts < %(max)s AND "expiresAt" > now()
  ORDER BY "createdAt"
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
UPDATE visual_searches v
SET status = 'RUNNING', attempts = v.attempts + 1,
    "lockedUntil" = now() + make_interval(secs => %(lock)s)
FROM next WHERE v.id = next.id
RETURNING v.id, v."imageKey", v.attempts
"""

_FINISH = """
UPDATE visual_searches
SET status = %(status)s::"VisualSearchStatus", garments = %(garments)s::jsonb, model = %(model)s,
    "errorCode" = %(code)s, "lockedUntil" = NULL, "finishedAt" = now()
WHERE id = %(id)s AND attempts = %(attempts)s AND status = 'RUNNING'
"""

# Photos still stored: of finished queries (a delete that failed) and of expired ones (an upload
# never submitted). The key is cleared only after the delete succeeded.
_LEFTOVER = """
SELECT id, "imageKey" FROM visual_searches
WHERE "imageKey" IS NOT NULL AND (status IN ('DONE', 'FAILED') OR "expiresAt" <= now())
ORDER BY "createdAt" LIMIT %(limit)s
"""

_DELETE_EXPIRED = """
DELETE FROM visual_searches WHERE "expiresAt" <= now() AND "imageKey" IS NULL
"""

# A worker vanished mid-query: back to the queue, or FAILED after the last attempt (its photo is
# then deleted by the leftover sweep).
_ABANDONED = """
UPDATE visual_searches
SET status = CASE WHEN attempts >= %(max)s THEN 'FAILED'::"VisualSearchStatus"
                  ELSE 'QUEUED'::"VisualSearchStatus" END,
    "errorCode" = CASE WHEN attempts >= %(max)s THEN 'WORKER_LOST' END,
    "finishedAt" = CASE WHEN attempts >= %(max)s THEN now() END,
    "lockedUntil" = NULL
WHERE status = 'RUNNING' AND "lockedUntil" < now()
"""

_TO_EMBED = """
SELECT id, "shopId", "storageKey" FROM media
WHERE "productId" IS NOT NULL AND status IN ('APPROVED', 'PUBLISHED')
  AND ("embeddingModel" IS NULL OR "embeddingModel" <> %(model)s)
ORDER BY (status = 'PUBLISHED') DESC, "createdAt" DESC
LIMIT %(limit)s
"""


class PgVisualRepo:
    def __init__(self, conn: psycopg.Connection) -> None:
        self._conn = conn

    def claim_query(self) -> VisualQuery | None:
        with self._conn.transaction():
            row = self._conn.execute(_CLAIM, {"max": MAX_ATTEMPTS, "lock": LOCK_SECONDS}).fetchone()
        return VisualQuery(*row) if row else None

    def _end(self, q: VisualQuery, status: str, garments: Any, model: Any, code: Any) -> bool:
        with self._conn.transaction():
            cur = self._conn.execute(
                _FINISH,
                {
                    "status": status,
                    "garments": json.dumps(garments) if garments is not None else None,
                    "model": model,
                    "code": code,
                    "id": q.id,
                    "attempts": q.attempts,
                },
            )
            return cur.rowcount == 1

    def finish_query(self, q: VisualQuery, garments: list[dict[str, Any]], model: str) -> bool:
        return self._end(q, "DONE", garments, model, None)

    def fail_query(self, q: VisualQuery, code: str) -> bool:
        return self._end(q, "FAILED", None, None, code)

    def requeue_abandoned(self) -> None:
        with self._conn.transaction():
            self._conn.execute(_ABANDONED, {"max": MAX_ATTEMPTS})

    def leftover_photos(self, limit: int) -> list[tuple[str, str]]:
        with self._conn.transaction():
            rows = self._conn.execute(_LEFTOVER, {"limit": limit}).fetchall()
        return [(r[0], r[1]) for r in rows]

    def photo_deleted(self, ids: list[str]) -> None:
        with self._conn.transaction():
            self._conn.execute(
                'UPDATE visual_searches SET "imageKey" = NULL WHERE id = ANY(%s)', (ids,)
            )

    def delete_expired(self) -> int:
        with self._conn.transaction():
            return self._conn.execute(_DELETE_EXPIRED).rowcount

    def media_to_embed(self, model: str, limit: int) -> list[MediaToEmbed]:
        with self._conn.transaction():
            rows = self._conn.execute(_TO_EMBED, {"model": model, "limit": limit}).fetchall()
        return [MediaToEmbed(*r) for r in rows]

    def set_embedding(self, m: MediaToEmbed, vector: list[float] | None, model: str) -> None:
        with self._conn.transaction():
            self._conn.execute(
                """UPDATE media SET embedding = %s::real[], "embeddingModel" = %s
                   WHERE id = %s AND "shopId" = %s""",
                (vector or [], model, m.id, m.shop_id),
            )

    def publish_model(self, model: str | None) -> None:
        with self._conn.transaction():
            self._conn.execute(
                """INSERT INTO settings (key, value) VALUES (%s, %s::jsonb)
                   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value""",
                (MODEL_SETTING, json.dumps(model)),
            )
