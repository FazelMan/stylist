"""MEDIA_PROCESS job (Decision Q60): validate the upload, store the cleaned original and the WebP
copies next to it in shop-private, then approve or reject the Media row (Decision Q63)."""

from dataclasses import dataclass
from typing import Protocol

import psycopg
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ai_worker.log import log
from ai_worker.media.processing import MediaRejected, process_image
from ai_worker.queue import Job
from ai_worker.storage import Storage

FAILED = "IMAGE_PROCESSING_FAILED"


class MediaProcessInput(BaseModel):
    """Same shape as mediaProcessInputSchema in @stylist/contracts."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    media_id: str = Field(alias="mediaId", min_length=1)


@dataclass(frozen=True)
class MediaRecord:
    id: str
    shop_id: str
    status: str
    storage_key: str


@dataclass(frozen=True)
class Approval:
    storage_key: str
    width: int
    height: int
    bytes: int
    sha256: str
    output_keys: list[str]


class MediaRepo(Protocol):
    def load(self, shop_id: str, media_id: str) -> MediaRecord | None: ...
    def approve(self, job: Job, media_id: str, approval: Approval) -> bool: ...
    def reject(self, job: Job, media_id: str, code: str) -> None: ...
    def retry_or_fail(self, job: Job, media_id: str, code: str) -> None: ...
    def finish(self, job: Job) -> None: ...


def _prefix(storage_key: str) -> str:
    return storage_key.rsplit("/", 1)[0] + "/"


def handle_media_process(job: Job, repo: MediaRepo, storage: Storage) -> str:
    """Processes one job; returns the outcome (for logs and tests)."""
    try:
        media_id = MediaProcessInput.model_validate(job.input).media_id
    except ValidationError:
        repo.reject(job, "", FAILED)
        return "invalid-input"
    media = repo.load(job.shop_id, media_id)
    if media is None or media.status != "PENDING":
        repo.finish(job)
        return "nothing-to-do"
    try:
        raw = storage.get(media.storage_key)
        if raw is None:
            repo.reject(job, media.id, FAILED)
            return "missing-upload"
        try:
            image = process_image(raw)
        except MediaRejected as rejected:
            storage.delete([media.storage_key])
            repo.reject(job, media.id, rejected.code)
            return rejected.code
        prefix = _prefix(media.storage_key)
        original_key = f"{prefix}original.{image.extension}"
        written = [original_key]
        storage.put(original_key, image.original, image.content_type)
        for width, derivative in image.derivatives.items():
            key = f"{prefix}w{width}.webp"
            storage.put(key, derivative.data, "image/webp")
            written.append(key)
        approved = repo.approve(
            job,
            media.id,
            Approval(
                storage_key=original_key,
                width=image.width,
                height=image.height,
                bytes=len(image.original),
                sha256=image.sha256,
                output_keys=written,
            ),
        )
        # The seller deleted the image meanwhile: leave no files behind.
        storage.delete([media.storage_key] if approved else [media.storage_key, *written])
        return "approved" if approved else "deleted-meanwhile"
    except Exception as err:  # transient (storage, database): retried up to maxAttempts
        log("media job error", jobId=job.id, shopId=job.shop_id, error=type(err).__name__)
        repo.retry_or_fail(job, media.id, FAILED)
        return "retry"


class PgMediaRepo:
    """MediaRepo on the shared Postgres database (the worker owns the result of its jobs)."""

    def __init__(self, conn: psycopg.Connection) -> None:
        self._conn = conn

    def load(self, shop_id: str, media_id: str) -> MediaRecord | None:
        with self._conn.transaction():
            row = self._conn.execute(
                'SELECT id, "shopId", status::text, "storageKey" FROM media '
                'WHERE id = %s AND "shopId" = %s',
                (media_id, shop_id),
            ).fetchone()
        return MediaRecord(*row) if row else None

    def approve(self, job: Job, media_id: str, approval: Approval) -> bool:
        with self._conn.transaction():
            row = self._conn.execute(
                """UPDATE media SET status = 'APPROVED', "storageKey" = %s, width = %s, height = %s,
                          bytes = %s, sha256 = %s
                   WHERE id = %s AND "shopId" = %s AND status = 'PENDING' RETURNING id""",
                (
                    approval.storage_key,
                    approval.width,
                    approval.height,
                    approval.bytes,
                    approval.sha256,
                    media_id,
                    job.shop_id,
                ),
            ).fetchone()
            self._conn.execute(
                """UPDATE jobs SET status = 'SUCCEEDED', "outputKeys" = %s, "errorCode" = NULL,
                          "finishedAt" = now(), "lockedUntil" = NULL WHERE id = %s""",
                (approval.output_keys if row else [], job.id),
            )
        return row is not None

    def reject(self, job: Job, media_id: str, code: str) -> None:
        with self._conn.transaction():
            self._conn.execute(
                """UPDATE media SET status = 'REJECTED'
                   WHERE id = %s AND "shopId" = %s AND status = 'PENDING'""",
                (media_id, job.shop_id),
            )
            self._conn.execute(
                """UPDATE jobs SET status = 'FAILED', "errorCode" = %s, "finishedAt" = now(),
                          "lockedUntil" = NULL WHERE id = %s""",
                (code, job.id),
            )

    def retry_or_fail(self, job: Job, media_id: str, code: str) -> None:
        if job.attempts >= job.max_attempts:
            self.reject(job, media_id, code)
            return
        with self._conn.transaction():
            self._conn.execute(
                """UPDATE jobs SET status = 'QUEUED', "errorCode" = %s, "lockedUntil" = NULL
                   WHERE id = %s""",
                (code, job.id),
            )

    def finish(self, job: Job) -> None:
        with self._conn.transaction():
            self._conn.execute(
                """UPDATE jobs SET status = 'SUCCEEDED', "finishedAt" = now(), "lockedUntil" = NULL
                   WHERE id = %s""",
                (job.id,),
            )
