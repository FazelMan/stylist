"""AiJobRepo on Postgres. The worker writes only `jobs` and `generation_traces` (Decision Q20)
and reads the reference media of the job's own shop."""

import json
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from ai_worker.ai.job import Finish, RefRow
from ai_worker.queue import Job

_FINISH = """
UPDATE jobs
SET status = %(status)s::"JobStatus", "errorCode" = %(code)s, qc = %(qc)s,
    "outputKeys" = %(keys)s, provider = %(provider)s, "providerModel" = %(model)s,
    "finishedAt" = now(), "lockedUntil" = NULL
WHERE id = %(id)s AND attempts = %(attempts)s AND status = 'RUNNING'
"""

_TRACE = """
INSERT INTO generation_traces (
  id, "shopId", "jobId", attempt, adapter, "providerModel", "routerConfigVersion",
  "promptVersion", "qcConfigVersion", "workerVersion", "inputHashes", "structuredInput",
  "qcResults", "finalVerdict", "fallbackReason", "queueMs", "runMs", "providerMs",
  "providerCost", "providerCostUnit", "outputKey", "experimentKey", "accountId"
) VALUES (
  'gt_' || md5(random()::text || clock_timestamp()::text), %(shop)s, %(job)s, %(attempt)s,
  %(adapter)s, %(model)s, %(rcv)s, %(pv)s, %(qcv)s, %(wv)s, %(hashes)s, %(structured)s,
  %(qc)s, %(verdict)s, %(fallback)s, %(queue)s, %(run)s, %(pms)s, %(cost)s, %(unit)s,
  %(out)s, %(exp)s, %(account)s
)
"""


class PgAiJobRepo:
    def __init__(self, conn: psycopg.Connection) -> None:
        self._conn = conn

    def load_refs(self, shop_id: str, media_ids: list[str]) -> dict[str, RefRow]:
        with self._conn.transaction():
            rows = self._conn.execute(
                """SELECT id, "storageKey" FROM media
                   WHERE "shopId" = %s AND id = ANY(%s)
                     AND status IN ('APPROVED', 'PUBLISHED')""",
                (shop_id, media_ids),
            ).fetchall()
        return {r[0]: RefRow(r[0], r[1]) for r in rows}

    def load_shopper_photo(self, shop_id: str, photo_id: str) -> RefRow | None:
        """M1.9: the shopper's photo for a try-on, only APPROVED, not deleted, not expired."""
        with self._conn.transaction():
            row = self._conn.execute(
                """SELECT id, "storageKey" FROM shopper_photos
                   WHERE "shopId" = %s AND id = %s AND status = 'APPROVED'
                     AND "deletedAt" IS NULL AND "expiresAt" > now()""",
                (shop_id, photo_id),
            ).fetchone()
        return RefRow(row[0], row[1]) if row else None

    def shopper_photo_for_check(self, shop_id: str, photo_id: str) -> RefRow | None:
        """M1.9: a photo waiting for its check (status CHECKING, not deleted)."""
        with self._conn.transaction():
            row = self._conn.execute(
                """SELECT id, "storageKey" FROM shopper_photos
                   WHERE "shopId" = %s AND id = %s AND status = 'CHECKING'
                     AND "deletedAt" IS NULL""",
                (shop_id, photo_id),
            ).fetchone()
        return RefRow(row[0], row[1]) if row else None

    def set_shopper_photo(
        self, shop_id: str, photo_id: str, status: str, reason: str | None
    ) -> None:
        """M1.9: the check result; a photo deleted meanwhile stays deleted."""
        with self._conn.transaction():
            self._conn.execute(
                """UPDATE shopper_photos
                   SET status = %s::"ShopperPhotoStatus", "rejectReason" = %s, "checkedAt" = now()
                   WHERE "shopId" = %s AND id = %s AND status = 'CHECKING'
                     AND "deletedAt" IS NULL""",
                (status, reason, shop_id, photo_id),
            )

    def trace_count(self, job: Job) -> int:
        with self._conn.transaction():
            row = self._conn.execute(
                'SELECT count(*) FROM generation_traces WHERE "jobId" = %s AND "shopId" = %s',
                (job.id, job.shop_id),
            ).fetchone()
        return int(row[0]) if row else 0

    def finish(self, job: Job, finish: Finish) -> bool:
        # CLAUDE.md rule 11: no SUCCEEDED (or NEEDS_REVIEW) without a complete trace.
        if finish.status != "FAILED" and not finish.traces:
            raise ValueError("a delivered job needs its GenerationTrace rows")
        try:
            self._write(job, finish)
        except _LockLostError:
            return False
        return True

    def _write(self, job: Job, finish: Finish) -> None:
        common: dict[str, Any] = finish.trace_common
        with self._conn.transaction():
            cur = self._conn.execute(
                _FINISH,
                {
                    "status": finish.status,
                    "code": finish.error_code,
                    "qc": Jsonb(finish.qc),
                    "keys": finish.output_keys,
                    "provider": finish.provider,
                    "model": finish.provider_model,
                    "id": job.id,
                    "attempts": job.attempts,
                },
            )
            if cur.rowcount != 1:
                raise _LockLostError  # rolls the transaction back: nothing is written
            for t in finish.traces:
                self._conn.execute(
                    _TRACE,
                    {
                        "shop": job.shop_id,
                        "job": job.id,
                        "attempt": t.attempt,
                        "adapter": t.adapter,
                        "model": t.provider_model,
                        "rcv": common["routerConfigVersion"],
                        "pv": t.prompt_version,
                        "qcv": common["qcConfigVersion"],
                        "wv": common["workerVersion"],
                        "hashes": common["inputHashes"],
                        "structured": Jsonb(json.loads(json.dumps(common["structuredInput"]))),
                        "qc": Jsonb(t.qc_results),
                        "verdict": t.final_verdict,
                        "fallback": t.fallback_reason,
                        "queue": common["queueMs"],
                        "run": t.run_ms,
                        "pms": t.provider_ms,
                        "cost": t.provider_cost,
                        "unit": t.provider_cost_unit,
                        "out": t.output_key,
                        "exp": common["experimentKey"],
                        "account": t.account_id,
                    },
                )


class _LockLostError(Exception):
    pass
