"""Thumbnails of market-radar product photos (ADR 0051).

The API fetches each photo a radar shop publishes once and keeps it raw in the private bucket
(`radar/raw/<id>`, row PENDING in `radar_images`). Here, while the queue is idle, each raw photo
becomes a 400 px WebP in public-media (`radar/<id>/w400.webp`, row READY) and the raw file is
deleted, whatever the outcome. No model is called (any worker scope, media included).
"""

import io
from contextlib import AbstractContextManager
from dataclasses import dataclass
from typing import Any, Protocol

import psycopg
from PIL import Image, ImageOps, UnidentifiedImageError

from ai_worker.log import log
from ai_worker.storage import Storage

# [پیکربندی] Width of the card image and WebP quality.
WIDTH = 400
QUALITY = 80
# Largest photo decoded (the API caps the download at 8 MB too).
MAX_PIXELS = 40_000_000


@dataclass(frozen=True)
class RadarPhoto:
    id: str
    raw_key: str


@dataclass(frozen=True)
class Thumb:
    data: bytes
    width: int
    height: int


class ThumbError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def thumb_key(photo_id: str) -> str:
    return f"radar/{photo_id}/w{WIDTH}.webp"


def make_thumb(data: bytes) -> Thumb:
    """400 px wide WebP (never upscaled), EXIF orientation applied, metadata dropped."""
    try:
        with Image.open(io.BytesIO(data)) as probe:
            if probe.width * probe.height > MAX_PIXELS:
                raise ThumbError("IMAGE_TOO_LARGE")
            probe.load()
            img = ImageOps.exif_transpose(probe)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as err:
        raise ThumbError("IMAGE_INVALID") from err
    if img.mode not in ("RGB", "RGBA"):
        img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
    if img.width > WIDTH:
        img = img.resize((WIDTH, max(1, round(img.height * WIDTH / img.width))), Image.LANCZOS)
    out = io.BytesIO()
    img.save(out, "WEBP", quality=QUALITY, method=4)
    return Thumb(out.getvalue(), img.width, img.height)


class RadarThumbRepo(Protocol):
    def transaction(self) -> AbstractContextManager[Any]: ...

    def next_pending(self) -> RadarPhoto | None:
        """One PENDING photo, locked until `ready` or `failed` ends the transaction."""
        ...

    def ready(self, photo: RadarPhoto, key: str, width: int, height: int) -> None: ...
    def failed(self, photo: RadarPhoto, code: str) -> None: ...


def process_one(repo: RadarThumbRepo, storage: Storage) -> bool:
    """Makes the thumbnail of one pending photo; False when none is waiting."""
    with repo.transaction():
        photo = repo.next_pending()
        if photo is None:
            return False
        raw = storage.get(photo.raw_key)
        if raw is None:
            repo.failed(photo, "IMAGE_MISSING")
        else:
            try:
                t = make_thumb(raw)
            except ThumbError as err:
                repo.failed(photo, err.code)
            else:
                key = thumb_key(photo.id)
                storage.put_public(key, t.data, "image/webp")
                repo.ready(photo, key, t.width, t.height)
    storage.delete([photo.raw_key])
    return True


def process_thumbs(repo: RadarThumbRepo, storage: Storage, limit: int) -> int:
    """Up to `limit` thumbnails; how many photos were handled."""
    done = 0
    while done < limit and process_one(repo, storage):
        done += 1
    if done:
        log("radar thumbnails", count=done)
    return done


_NEXT = """
SELECT id, "rawKey" FROM radar_images
WHERE status = 'PENDING' AND "rawKey" IS NOT NULL
ORDER BY "createdAt"
LIMIT 1
FOR UPDATE SKIP LOCKED
"""
_READY = """
UPDATE radar_images
SET status = 'READY', "thumbKey" = %(key)s, width = %(w)s, height = %(h)s,
    "readyAt" = now(), "rawKey" = NULL, "errorCode" = NULL
WHERE id = %(id)s AND status = 'PENDING'
"""
_FAILED = """
UPDATE radar_images SET status = 'FAILED', "errorCode" = %(code)s, "rawKey" = NULL
WHERE id = %(id)s AND status = 'PENDING'
"""


class PgRadarThumbRepo:
    def __init__(self, conn: psycopg.Connection) -> None:
        self._conn = conn

    def transaction(self) -> psycopg.Transaction:
        return self._conn.transaction()

    def next_pending(self) -> RadarPhoto | None:
        row = self._conn.execute(_NEXT).fetchone()
        return RadarPhoto(row[0], row[1]) if row else None

    def ready(self, photo: RadarPhoto, key: str, width: int, height: int) -> None:
        self._conn.execute(_READY, {"id": photo.id, "key": key, "w": width, "h": height})

    def failed(self, photo: RadarPhoto, code: str) -> None:
        self._conn.execute(_FAILED, {"id": photo.id, "code": code})
