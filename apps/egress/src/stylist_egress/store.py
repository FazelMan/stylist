"""Reads the panel's proxies (Postgres + Vault) and writes health, heartbeat and switches back.

The member config comes from Vault only (`secret/<prefix>/egress/<id>`, written by the API); the
database has no link. Nothing here logs a config or a token.
"""

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import psycopg
from psycopg.types.json import Jsonb

from stylist_egress.singbox import Member

MAX_SWITCHES = 20
MAX_SAMPLES = 30


def aware(value: datetime | None) -> datetime | None:
    """Prisma DateTime is `timestamp(3)` without zone, holding UTC: read it back as UTC."""
    if value is None or value.tzinfo is not None:
        return value
    return value.replace(tzinfo=UTC)


class VaultError(Exception):
    """Vault refused or did not answer (status or exception class only)."""


@dataclass(frozen=True)
class Row:
    id: str
    name: str
    revision: int
    auto_enabled: bool
    active: bool


@dataclass(frozen=True)
class Runtime:
    mode: str
    selected: str | None
    selected_at: datetime | None
    check_requested_at: datetime | None
    switches: list[dict[str, Any]]


class Vault:
    def __init__(self, addr: str, token_file: Path, prefix: str) -> None:
        self._addr = addr.rstrip("/")
        self._token_file = token_file
        self._prefix = prefix

    def member(self, row: Row) -> Member | None:
        """None when the entry is missing (removed in the meantime)."""
        token = self._token_file.read_text().strip()
        try:
            resp = httpx.get(
                f"{self._addr}/v1/secret/data/{self._prefix}/egress/{row.id}",
                headers={"X-Vault-Token": token},
                timeout=5,
                follow_redirects=False,
                trust_env=False,
            )
        except httpx.HTTPError as err:
            raise VaultError(type(err).__name__) from None
        if resp.status_code == 404:
            return None
        if resp.status_code != 200:
            raise VaultError(str(resp.status_code))
        data = resp.json()["data"]["data"]
        kind = data.get("kind")
        config = json.loads(data["config"])
        if kind not in ("outbound", "endpoint") or not isinstance(config, dict):
            raise VaultError("shape")
        return Member(row.id, row.name, row.revision, row.auto_enabled, kind, config)

    def renew(self) -> None:
        """Periodic tokens (deploy/vault/bootstrap.sh) live while renewed inside their period."""
        token = self._token_file.read_text().strip()
        try:
            httpx.post(
                f"{self._addr}/v1/auth/token/renew-self",
                headers={"X-Vault-Token": token},
                timeout=5,
                trust_env=False,
            )
        except httpx.HTTPError as err:
            raise VaultError(type(err).__name__) from None


class Db:
    def __init__(self, url: str) -> None:
        self._url = url
        self._conn: psycopg.Connection | None = None

    def _c(self) -> psycopg.Connection:
        if self._conn is None or self._conn.closed:
            # UTC session: now() lands in Prisma's zone-less columns as UTC, as Prisma writes them.
            self._conn = psycopg.connect(
                self._url, autocommit=True, connect_timeout=10, options="-c TimeZone=UTC"
            )
        return self._conn

    def rows(self) -> list[Row]:
        cur = self._c().execute(
            'SELECT id, name, revision, "autoEnabled", active FROM egress_proxies '
            'WHERE "removedAt" IS NULL ORDER BY "createdAt", id'
        )
        return [Row(*r) for r in cur.fetchall()]

    def dns(self) -> list[str]:
        row = self._c().execute("SELECT servers FROM egress_dns_sets WHERE active").fetchone()
        return list(row[0]) if row else []

    def runtime(self) -> Runtime:
        row = (
            self._c()
            .execute(
                'SELECT mode::text, "selectedProxyId", "selectedAt", "checkRequestedAt", switches '
                "FROM egress_runtime WHERE id = 1"
            )
            .fetchone()
        )
        if row is None:
            self._c().execute("INSERT INTO egress_runtime (id) VALUES (1) ON CONFLICT DO NOTHING")
            return Runtime("AUTO", None, None, None, [])
        switches = row[4] if isinstance(row[4], list) else []
        return Runtime(row[0], row[1], aware(row[2]), aware(row[3]), switches)

    def samples(self) -> dict[str, list[dict[str, Any]]]:
        cur = self._c().execute('SELECT "proxyId", samples FROM egress_health')
        return {r[0]: (r[1] if isinstance(r[1], list) else []) for r in cur.fetchall()}

    def heartbeat(self) -> None:
        self._c().execute('UPDATE egress_runtime SET "heartbeatAt" = now() WHERE id = 1')

    def config_errors(self, errors: dict[str, str]) -> None:
        self._c().execute(
            'UPDATE egress_runtime SET "configErrors" = %s WHERE id = 1', [Jsonb(errors)]
        )

    def health(
        self,
        proxy_id: str,
        *,
        ok: int,
        total: int,
        ms: int | None,
        error: str | None,
        targets: list[dict[str, Any]],
        samples: list[dict[str, Any]],
    ) -> None:
        self._c().execute(
            'INSERT INTO egress_health ("proxyId", "checkedAt", "okCount", "targetCount", '
            '"latencyMs", error, targets, samples) VALUES (%s, now(), %s, %s, %s, %s, %s, %s) '
            'ON CONFLICT ("proxyId") DO UPDATE SET "checkedAt" = now(), '
            '"okCount" = EXCLUDED."okCount", '
            '"targetCount" = EXCLUDED."targetCount", "latencyMs" = EXCLUDED."latencyMs", '
            "error = EXCLUDED.error, targets = EXCLUDED.targets, samples = EXCLUDED.samples",
            [proxy_id, ok, total, ms, error, Jsonb(targets), Jsonb(samples[-MAX_SAMPLES:])],
        )

    def select(self, runtime: Runtime, to: str | None, reason: str) -> None:
        now = datetime.now(UTC)
        entry = {"at": now.isoformat(), "fromId": runtime.selected, "toId": to, "reason": reason}
        switches = [entry, *runtime.switches][:MAX_SWITCHES]
        self._c().execute(
            'UPDATE egress_runtime SET "selectedProxyId" = %s, "selectedAt" = %s, '
            '"selectedReason" = %s, switches = %s WHERE id = 1',
            [to, now.replace(tzinfo=None), reason, Jsonb(switches)],
        )
