"""ModelCatalog writes (table `model_catalog`, docs/02) and the routed-model check (Q99)."""

import json
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

import psycopg
from ai_worker.router import RouterConfig

from models_sync.fetch import CatalogEntry


class CatalogRepo(Protocol):
    def statuses(self, provider: str) -> dict[str, str]: ...
    def upsert(self, entries: list[CatalogEntry], seen_at: datetime) -> None: ...
    def mark_removed(self, provider: str, model_ids: Iterable[str]) -> None: ...
    def record_check(self, checked_at: datetime, problems: list[str]) -> None: ...


@dataclass(frozen=True)
class SyncReport:
    provider: str
    seen: int
    added: list[str]
    removed: list[str]


def sync_provider(
    repo: CatalogRepo, provider: str, entries: list[CatalogEntry], now: datetime
) -> SyncReport:
    """Upserts what the provider lists (ACTIVE or DEPRECATED) and marks the rest REMOVED. Only
    called after the provider's list was read in full, so a failed request removes nothing."""
    before = repo.statuses(provider)
    repo.upsert(entries, now)
    listed = {e.model_id for e in entries}
    gone = sorted(m for m, status in before.items() if m not in listed and status != "REMOVED")
    repo.mark_removed(provider, gone)
    return SyncReport(provider, len(entries), sorted(listed - before.keys()), gone)


def routed_model_problems(
    config: RouterConfig, repo: CatalogRepo, unread: frozenset[str] = frozenset()
) -> list[str]:
    """Models used by routing.yaml that the catalog lists as REMOVED, DEPRECATED or unknown.
    Providers in `unread` (list not read this run) are not judged: their failure is reported as a
    fetch error, not as missing models. Nothing is changed in routing: a new model needs a
    benchmark and an EvalRun (docs/03 §1.5)."""
    problems: list[str] = []
    cache: dict[str, dict[str, str]] = {}
    for capability, routes in config.routing.capabilities.items():
        for route in routes:
            if route.provider not in config.providers:  # local models are not in the catalog
                continue
            if route.provider in unread:
                continue
            statuses = cache.setdefault(route.provider, repo.statuses(route.provider))
            status = statuses.get(route.model, "UNKNOWN")
            if status != "ACTIVE":
                problems.append(f"{capability}: {route.key} is {status}")
    return problems


_UPSERT = """
INSERT INTO model_catalog (id, provider, "modelId", "outputModality", "supportsImageIn",
  "supportsMask", "maxRefImages", params, pricing, status, "lastSeenAt")
VALUES (%(id)s, %(provider)s, %(model_id)s, %(modality)s, %(image_in)s, %(mask)s, %(max_refs)s,
  %(params)s, %(pricing)s, %(status)s, %(seen)s)
ON CONFLICT (provider, "modelId") DO UPDATE SET
  "outputModality" = EXCLUDED."outputModality", "supportsImageIn" = EXCLUDED."supportsImageIn",
  "supportsMask" = EXCLUDED."supportsMask", "maxRefImages" = EXCLUDED."maxRefImages",
  params = EXCLUDED.params, pricing = EXCLUDED.pricing, status = EXCLUDED.status,
  "lastSeenAt" = EXCLUDED."lastSeenAt"
"""


class PgCatalogRepo:
    def __init__(self, conn: psycopg.Connection) -> None:
        self._conn = conn

    def statuses(self, provider: str) -> dict[str, str]:
        rows = self._conn.execute(
            'SELECT "modelId", status FROM model_catalog WHERE provider = %s', (provider,)
        ).fetchall()
        return {r[0]: r[1] for r in rows}

    def upsert(self, entries: list[CatalogEntry], seen_at: datetime) -> None:
        with self._conn.transaction(), self._conn.cursor() as cur:
            cur.executemany(
                _UPSERT,
                [
                    {
                        "id": uuid.uuid4().hex,
                        "provider": e.provider,
                        "model_id": e.model_id,
                        "modality": e.output_modality,
                        "image_in": e.supports_image_in,
                        "mask": e.supports_mask,
                        "max_refs": e.max_ref_images,
                        "params": json.dumps(e.params, default=str),
                        "pricing": json.dumps(e.pricing, default=str),
                        "status": "DEPRECATED" if e.deprecated else "ACTIVE",
                        "seen": seen_at,
                    }
                    for e in entries
                ],
            )

    def record_check(self, checked_at: datetime, problems: list[str]) -> None:
        """Result of the routed-model check in `settings` (`ai.modelsSync.status`); the API's
        scheduler turns new problems into an in-app alert for SUPER_ADMIN (Q99, M1.11)."""
        value = json.dumps({"checkedAt": checked_at.isoformat(), "problems": problems})
        with self._conn.transaction():
            self._conn.execute(
                """INSERT INTO settings (key, value) VALUES ('ai.modelsSync.status', %s::jsonb)
                   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value""",
                (value,),
            )

    def mark_removed(self, provider: str, model_ids: Iterable[str]) -> None:
        ids = list(model_ids)
        if not ids:
            return
        with self._conn.transaction():
            self._conn.execute(
                """UPDATE model_catalog SET status = 'REMOVED'
                   WHERE provider = %s AND "modelId" = ANY(%s)""",
                (provider, ids),
            )
