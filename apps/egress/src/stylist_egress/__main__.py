"""The egress service loop (ADR 0075).

Every 5 s: heartbeat; reload the member set when the panel changed it (restart sing-box after
`sing-box check`); every 20 s a liveness probe of the way in use; every 2 min (or when the panel
asks) a full check of every member and direct, then the switching rule. Logs are JSON lines with
ids, names and reason codes only.
"""

import hashlib
import json
import logging
import os
import signal
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from types import FrameType

import psycopg

from stylist_egress.check import Round, alive, check
from stylist_egress.choose import Decision, Sample, Standing, choose
from stylist_egress.runner import SingBox
from stylist_egress.singbox import Member, probe_port
from stylist_egress.store import Db, Row, Runtime, Vault, VaultError

TICK_S = 5
LIVENESS_S = 20
FULL_CHECK_S = 120
HEARTBEAT_S = 15
RENEW_S = 12 * 3600

log = logging.getLogger("egress")


def _log(event: str, **fields: object) -> None:
    log.info(json.dumps({"event": event, **fields}, ensure_ascii=False, default=str))


def _fingerprint(members: list[Member], dns: list[str]) -> str:
    raw = json.dumps([*sorted([m.id, m.revision] for m in members), dns])
    return hashlib.sha256(raw.encode()).hexdigest()


def _sample(r: Round) -> dict[str, object]:
    return {"at": datetime.now(UTC).isoformat(), "ok": r.ok, "total": r.total, "ms": r.ms}


def _int(v: object) -> int | None:
    return v if isinstance(v, int) and not isinstance(v, bool) else None


def _standing(proxy_id: str | None, samples: list[dict[str, object]]) -> Standing:
    return Standing(
        proxy_id,
        tuple(
            Sample(_int(s.get("ok")) or 0, _int(s.get("total")) or 0, _int(s.get("ms")))
            for s in samples
        ),
    )


class Service:
    def __init__(self) -> None:
        self.db = Db(os.environ["DATABASE_URL"])
        self.vault = Vault(
            os.environ["VAULT_ADDR"],
            Path(os.environ["VAULT_TOKEN_FILE"]),
            os.environ.get("VAULT_KV_PREFIX", "stylist"),
        )
        self.port = int(os.environ.get("EGRESS_LISTEN_PORT", "8888"))
        self.box = SingBox(
            os.environ.get("SING_BOX_BIN", "/usr/local/bin/sing-box"),
            Path(os.environ.get("EGRESS_WORKDIR", "/tmp/egress")),  # noqa: S108 - tmpfs in the container
            self.port,
        )
        self.members: list[Member] = []
        self.fingerprint = ""
        self.direct: list[dict[str, object]] = []
        self.last_full = 0.0
        self.last_live = 0.0
        self.last_beat = 0.0
        self.last_renew = 0.0
        self.handled_request: datetime | None = None
        self.live_failures = 0
        self.stopping = False

    # ---- members ---------------------------------------------------------------------------

    def load(self) -> tuple[list[Member], list[str], list[Row]]:
        rows = self.db.rows()
        members = []
        for row in rows:
            member = self.vault.member(row)
            if member is not None:
                members.append(member)
        return members, self.db.dns(), rows

    def reload(self, runtime: Runtime) -> None:
        members, dns, _ = self.load()
        fp = _fingerprint(members, dns)
        if fp == self.fingerprint and self.box.running:
            return
        why = "changed" if fp != self.fingerprint else "exited"
        good, errors = self.box.usable(members, dns)
        self.db.config_errors(errors)
        for proxy_id in errors:
            _log("member_refused", proxyId=proxy_id)
        selected = runtime.selected if any(m.id == runtime.selected for m in good) else None
        self.box.start(good, dns, selected)
        self.members = good
        self.fingerprint = fp
        self.last_full = 0.0  # check the new set at once
        _log("singbox_started", members=len(good), refused=len(errors), why=why)
        if selected != runtime.selected:
            self.db.select(runtime, selected, "MEMBER_GONE")

    # ---- checks ----------------------------------------------------------------------------

    def full_check(self, runtime: Runtime) -> None:
        stored = self.db.samples()
        jobs: dict[str | None, str | None] = {
            m.id: f"http://127.0.0.1:{probe_port(i)}" for i, m in enumerate(self.members)
        }
        jobs[None] = None
        with ThreadPoolExecutor(max_workers=8) as pool:
            futures = {pid: pool.submit(check, url) for pid, url in jobs.items()}
            rounds = {pid: f.result() for pid, f in futures.items()}
        standings = []
        for pid, r in rounds.items():
            if pid is None:
                self.direct = [*self.direct, _sample(r)][-30:]
                standings.append(_standing(None, self.direct))
                continue
            samples = [*stored.get(pid, []), _sample(r)]
            self.db.health(
                pid,
                ok=r.ok,
                total=r.total,
                ms=r.ms,
                error=r.error,
                targets=[t.as_json() for t in r.results],
                samples=samples,
            )
            standings.append(_standing(pid, samples))
        self.decide(runtime, standings)

    def decide(self, runtime: Runtime, standings: list[Standing]) -> None:
        now = datetime.now(UTC)
        decision: Decision | None
        if runtime.mode == "MANUAL":
            active = next((r.id for r in self.db.rows() if r.active), None)
            target = active if any(m.id == active for m in self.members) else None
            decision = None if target == runtime.selected else Decision(target, "MANUAL")
        else:
            auto = {m.id for m in self.members if m.auto_enabled}
            pool = [s for s in standings if s.id is None or s.id in auto]
            decision = choose(runtime.selected, pool, runtime.selected_at, now)
        if decision is None:
            return
        if self.box.switch(decision.to):
            self.db.select(runtime, decision.to, decision.reason)
            _log("switched", fromId=runtime.selected, toId=decision.to, reason=decision.reason)

    # ---- loop ------------------------------------------------------------------------------

    def tick(self) -> None:
        now = time.monotonic()
        if now - self.last_beat >= HEARTBEAT_S:
            self.db.heartbeat()
            self.last_beat = now
        if now - self.last_renew >= RENEW_S:
            self.last_renew = now
            self.vault.renew()
        runtime = self.db.runtime()
        self.reload(runtime)
        if runtime.mode == "MANUAL":
            # The operator's choice needs no health round: apply it on this tick.
            self.decide(self.db.runtime(), [])
        requested = runtime.check_requested_at
        asked = requested is not None and requested != self.handled_request
        if asked or now - self.last_full >= FULL_CHECK_S:
            self.handled_request = requested
            self.last_full = now
            self.last_live = now
            self.full_check(self.db.runtime())
            return
        if now - self.last_live >= LIVENESS_S:
            self.last_live = now
            if alive(f"http://127.0.0.1:{self.port}"):
                self.live_failures = 0
            else:
                self.live_failures += 1
                if self.live_failures >= 2:
                    _log("liveness_failed", selectedId=runtime.selected)
                    self.live_failures = 0
                    self.last_full = 0.0

    def run(self) -> None:
        def stop(_signum: int, _frame: FrameType | None) -> None:
            self.stopping = True

        signal.signal(signal.SIGTERM, stop)
        signal.signal(signal.SIGINT, stop)
        try:
            while not self.stopping:
                try:
                    self.tick()
                except (VaultError, psycopg.Error, OSError, ValueError) as err:
                    # Postgres, Vault or sing-box trouble: keep the running proxy, try again.
                    _log("tick_failed", error=type(err).__name__, detail=str(err)[:120])
                except Exception as err:  # a bug must not take the running proxy down
                    log.exception("tick crashed")
                    _log("tick_crashed", error=type(err).__name__)
                time.sleep(TICK_S)
        finally:
            self.box.stop()


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s", stream=sys.stdout)
    # One line per health request would bury the switches.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    Service().run()
    return 0


if __name__ == "__main__":
    sys.exit(main())
