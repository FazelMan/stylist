"""ADR 0080: the free-market dollar rate from bonbast.com (rial per USD), for the SUPER_ADMIN cost
report: every AI call is priced in rial at the rate of its moment. Only the worker connects to
the outside (CLAUDE.md rule 9). Shops and users never see a dollar or rial cost; their credits
stay credits.

bonbast.com gives its table to the page's own script: the page sets a session cookie and holds a
one-time `param`; POST /json with both returns the rates in toman (`usd1` sell, `usd2` buy). We
buy dollars, so the sell rate is the cost. A scheduled job reads it every 6 hours (owner request
2026-12-21), one row per interval whatever the number of workers; a failure is retried with a
growing back-off and the last rate stays in use meanwhile.
"""

from __future__ import annotations

import re
import threading
import uuid
from collections.abc import Mapping
from typing import Any

import httpx
import psycopg

from ai_worker.log import log

BONBAST = "https://www.bonbast.com"
USER_AGENT = "Mozilla/5.0 (compatible; stylist-cost-report/1.0)"
# A rate outside this band (toman per dollar) is a parse error, never stored.
MIN_TOMAN = 10_000
MAX_TOMAN = 10_000_000
_PARAM = re.compile(r'param:\s*"([^"]{8,200})"')


def parse_param(html: str) -> str | None:
    """The one-time parameter the page's script posts to /json."""
    m = _PARAM.search(html)
    return m.group(1) if m else None


def usd_sell_toman(data: Mapping[str, Any]) -> int | None:
    """The dollar sell rate in toman, or None when missing or implausible."""
    raw = data.get("usd1")
    try:
        toman = int(str(raw).replace(",", "").strip())
    except ValueError:
        return None
    return toman if MIN_TOMAN <= toman <= MAX_TOMAN else None


def fetch_rial_per_usd(client: httpx.Client) -> int | None:
    """Reads the page, then its JSON; the dollar sell rate in rial (toman x 10) or None."""
    headers = {"User-Agent": USER_AGENT}
    page = client.get(f"{BONBAST}/", headers=headers, timeout=20, follow_redirects=True)
    page.raise_for_status()
    param = parse_param(page.text)
    if param is None:
        return None
    res = client.post(
        f"{BONBAST}/json",
        data={"param": param},
        headers={
            **headers,
            "Referer": f"{BONBAST}/",
            "Origin": BONBAST,
            "X-Requested-With": "XMLHttpRequest",
        },
        timeout=20,
    )
    res.raise_for_status()
    body = res.json()
    toman = usd_sell_toman(body) if isinstance(body, dict) else None
    return toman * 10 if toman is not None else None


# ---------- the scheduled job: every INTERVAL_HOURS, once for all workers ----------

INTERVAL_HOURS = 6
# The job wakes up this often to see whether a run is due; a run is due when the last stored
# BONBAST rate is older than the interval less one tick (so the wake-up drift never skips a run).
TICK_SECONDS = 5 * 60
# After a failed run: 15, 30, 60, 120 … minutes, never longer than the interval. bonbast is never
# asked more often than this while it fails.
FIRST_RETRY_SECONDS = 15 * 60

_DUE = (
    "SELECT NOT EXISTS (SELECT 1 FROM usd_rates WHERE source = 'BONBAST' AND \"fetchedAt\" > "
    "now() - make_interval(secs => %s))"
)
_INSERT = (
    'INSERT INTO usd_rates (id, "rialPerUsd", source, "fetchedAt") '
    "SELECT %s, %s, 'BONBAST', now() WHERE NOT EXISTS (SELECT 1 FROM usd_rates WHERE "
    "source = 'BONBAST' AND \"fetchedAt\" > now() - make_interval(secs => %s))"
)


def window_seconds(interval_hours: float) -> int:
    """A stored rate younger than this means the job has nothing to do."""
    return max(60, int(interval_hours * 3600) - TICK_SECONDS)


def due(conn: psycopg.Connection[Any], interval_hours: float = INTERVAL_HOURS) -> bool:
    row = conn.execute(_DUE, (window_seconds(interval_hours),)).fetchone()
    return bool(row and row[0])


def store(
    conn: psycopg.Connection[Any], rial_per_usd: int, interval_hours: float = INTERVAL_HOURS
) -> bool:
    """One row per interval even when several workers run the job at once (advisory lock)."""
    with conn.transaction():
        conn.execute("SELECT pg_advisory_xact_lock(hashtext('usd_rates.bonbast'))")
        cur = conn.execute(
            _INSERT, (f"bb-{uuid.uuid4().hex}", rial_per_usd, window_seconds(interval_hours))
        )
        return cur.rowcount == 1


class RunResult:
    """What one tick of the job did: SKIPPED (not due), STORED, or FAILED."""

    SKIPPED = "SKIPPED"
    STORED = "STORED"
    FAILED = "FAILED"


def run_once(
    conn: psycopg.Connection[Any], client: httpx.Client, interval_hours: float = INTERVAL_HOURS
) -> str:
    """One tick: fetches and stores when a run is due."""
    if not due(conn, interval_hours):
        return RunResult.SKIPPED
    rate = fetch_rial_per_usd(client)
    if rate is None:
        log("usd rate job failed", source="bonbast", reason="NOT_READ")
        return RunResult.FAILED
    if store(conn, rate, interval_hours):
        log("usd rate stored", source="bonbast", rialPerUsd=rate)
    return RunResult.STORED


def next_wait(result: str, failures: int, interval_hours: float = INTERVAL_HOURS) -> float:
    """Seconds until the next tick: a tick after success or skip, a growing back-off after a
    failure (15 min doubling, at most the interval)."""
    if result != RunResult.FAILED:
        return TICK_SECONDS
    cap = interval_hours * 3600
    return float(min(cap, FIRST_RETRY_SECONDS * (2 ** max(0, failures - 1))))


def start_rate_job(
    dsn: str, stop: threading.Event, interval_hours: float = INTERVAL_HOURS
) -> threading.Thread:
    """The dollar-rate job: a daemon thread with its own connection; an error never stops the
    worker, it only waits for the next try."""

    def loop() -> None:
        failures = 0
        log("usd rate job started", source="bonbast", intervalHours=interval_hours)
        while not stop.is_set():
            try:
                with psycopg.connect(dsn, autocommit=True) as conn, httpx.Client() as client:
                    result = run_once(conn, client, interval_hours)
            except Exception as err:  # network or database: retried with the back-off
                log("usd rate job failed", source="bonbast", reason=type(err).__name__)
                result = RunResult.FAILED
            failures = failures + 1 if result == RunResult.FAILED else 0
            stop.wait(next_wait(result, failures, interval_hours))

    t = threading.Thread(target=loop, name="usd-rate-job", daemon=True)
    t.start()
    return t
