"""The shared job queue (table `jobs`, docs/01 §4): claim with FOR UPDATE SKIP LOCKED, lock for
10 minutes, and return expired jobs to the queue until maxAttempts."""

from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.rows import dict_row

LOCK_MINUTES = 10


@dataclass(frozen=True)
class Job:
    id: str
    shop_id: str
    type: str
    input: dict[str, Any]
    attempts: int
    max_attempts: int


_CLAIM = """
WITH next AS (
  SELECT id FROM jobs
  WHERE type::text = ANY(%(types)s)
    AND (status = 'QUEUED' OR (status = 'RUNNING' AND "lockedUntil" < now()))
    AND attempts < "maxAttempts"
  ORDER BY "createdAt"
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
UPDATE jobs j
SET status = 'RUNNING',
    attempts = j.attempts + 1,
    "lockedUntil" = now() + make_interval(mins => %(lock)s),
    "startedAt" = coalesce(j."startedAt", now())
FROM next
WHERE j.id = next.id
RETURNING j.id, j."shopId" AS shop_id, j.type::text AS type, j.input, j.attempts,
          j."maxAttempts" AS max_attempts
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


def claim(conn: psycopg.Connection, types: list[str]) -> Job | None:
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        cur.execute(_CLAIM, {"types": types, "lock": LOCK_MINUTES})
        row = cur.fetchone()
    return Job(**row) if row else None


def sweep_expired(conn: psycopg.Connection) -> None:
    with conn.transaction():
        conn.execute(_SWEEP_MEDIA)
