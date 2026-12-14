"""The shared job queue (table `jobs`, docs/01 §4): claim with FOR UPDATE SKIP LOCKED, lock for
WORKER_LOCK_SECONDS (10 minutes by default), keep the lock alive with a heartbeat, and return
expired jobs to the queue until maxAttempts.

Fencing: every write about a claimed job is conditioned on (id, attempts, status=RUNNING). A
worker whose lock expired and whose job was claimed again (attempts incremented) can no longer
write anything about it."""

from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.rows import dict_row

# AI job types handled by ai_worker.ai.
AI_JOB_TYPES = [
    "STYLIST_PARSE",
    "STUDIO_DRESS",
    "STUDIO_PRODUCT_SHOT",
    "STUDIO_MODEL_CREATE",
    "CONSUMER_TRYON",
    "PHOTOSHOOT_SHOT",
    "IDENTITY_PACK_CREATE",
    "ENRICH_ATTRIBUTES",
    "SHOPPER_PHOTO_CHECK",
    "STUDIO_GARMENT_EXTRACT",
    "STUDIO_RESTYLE",
    "STUDIO_RACK",
]
MEDIA_JOB_TYPES = ["MEDIA_PROCESS"]
# ADR 0061: the stylist expert; a shopper waits on the screen, so it is claimed first (priority).
STYLIST_JOB_TYPES = ["STYLIST_PARSE"]


@dataclass(frozen=True)
class Job:
    id: str
    shop_id: str
    type: str
    input: dict[str, Any]
    attempts: int
    max_attempts: int
    # Milliseconds between creation and this claim (GenerationTrace.queueMs).
    queue_ms: int = 0
    # W3C trace context written by the API (Decision Q83).
    traceparent: str | None = None


_CLAIM = """
WITH next AS (
  SELECT id FROM jobs
  WHERE type::text = ANY(%(types)s)
    AND (status = 'QUEUED' OR (status = 'RUNNING' AND "lockedUntil" < now()))
    AND attempts < "maxAttempts"
    AND ("runAfter" IS NULL OR "runAfter" <= now())
  ORDER BY priority DESC, "createdAt"  -- collection shots (-1) after single jobs (SCP-0008)
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
UPDATE jobs j
SET status = 'RUNNING',
    attempts = j.attempts + 1,
    "lockedUntil" = now() + make_interval(secs => %(lock)s),
    "startedAt" = coalesce(j."startedAt", now())
FROM next
WHERE j.id = next.id
RETURNING j.id, j."shopId" AS shop_id, j.type::text AS type, j.input, j.attempts,
          j."maxAttempts" AS max_attempts,
          (extract(epoch FROM now() - j."createdAt") * 1000)::int AS queue_ms,
          j.traceparent
"""

# A MEDIA_PROCESS job whose lock expired after its last attempt fails, and its image is rejected.
_SWEEP_MEDIA = """
WITH dead AS (
  UPDATE jobs
  SET status = 'FAILED', "errorCode" = 'IMAGE_PROCESSING_FAILED', "finishedAt" = now(),
      "lockedUntil" = NULL
  WHERE type = 'MEDIA_PROCESS' AND status = 'RUNNING' AND "lockedUntil" < now()
    AND attempts >= "maxAttempts"
  RETURNING "shopId", input->>'mediaId' AS media_id
)
UPDATE media m SET status = 'REJECTED'
FROM dead
WHERE m.id = dead.media_id AND m."shopId" = dead."shopId" AND m.status = 'PENDING'
"""

# An AI job whose worker vanished during its last attempt (Decision Q95).
_SWEEP_AI = """
UPDATE jobs
SET status = 'FAILED', "errorCode" = 'WORKER_LOST', "finishedAt" = now(), "lockedUntil" = NULL
WHERE type::text = ANY(%(types)s) AND status = 'RUNNING' AND "lockedUntil" < now()
  AND attempts >= "maxAttempts"
"""

_HEARTBEAT = """
UPDATE jobs SET "lockedUntil" = now() + make_interval(secs => %(lock)s)
WHERE id = %(id)s AND attempts = %(attempts)s AND status = 'RUNNING'
"""

# Graceful shutdown (Decision Q97): back to the queue, this attempt not counted.
_RELEASE = """
UPDATE jobs SET status = 'QUEUED', attempts = attempts - 1, "lockedUntil" = NULL
WHERE id = %(id)s AND attempts = %(attempts)s AND status = 'RUNNING'
"""


# Queue depth for the alert "queue > 100 or oldest job > 10 min" (docs/06 §9, M1.12).
_DEPTH = """
SELECT count(*)::int AS queued,
       coalesce(extract(epoch FROM now() - min("createdAt")), 0)::float AS oldest_s
FROM jobs WHERE status = 'QUEUED' AND ("runAfter" IS NULL OR "runAfter" <= now())
"""


def queue_depth(conn: psycopg.Connection) -> tuple[int, float]:
    """Jobs waiting now (every type) and the age in seconds of the oldest one."""
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(_DEPTH)
        row = cur.fetchone()
    return (int(row["queued"]), float(row["oldest_s"])) if row else (0, 0.0)


def claim(conn: psycopg.Connection, types: list[str], lock_seconds: int = 600) -> Job | None:
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        cur.execute(_CLAIM, {"types": types, "lock": lock_seconds})
        row = cur.fetchone()
    return Job(**row) if row else None


def sweep_expired(conn: psycopg.Connection) -> None:
    with conn.transaction():
        conn.execute(_SWEEP_MEDIA)
        conn.execute(_SWEEP_AI, {"types": AI_JOB_TYPES})


def heartbeat(conn: psycopg.Connection, job: Job, lock_seconds: int) -> bool:
    """Extends the lock; False when this worker no longer owns the job."""
    with conn.transaction():
        cur = conn.execute(
            _HEARTBEAT, {"id": job.id, "attempts": job.attempts, "lock": lock_seconds}
        )
        return cur.rowcount == 1


def release(conn: psycopg.Connection, job: Job) -> bool:
    with conn.transaction():
        cur = conn.execute(_RELEASE, {"id": job.id, "attempts": job.attempts})
        return cur.rowcount == 1
