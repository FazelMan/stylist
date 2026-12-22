"""Health checks through one member's probe inbound (or direct). Free GETs only; no API key."""

import time
from dataclasses import dataclass
from statistics import median

import httpx

# Same list as packages/contracts EGRESS_TARGETS.
TARGETS: tuple[tuple[str, str], ...] = (
    ("apinex", "https://api.apinex.bond/v1/models"),
    ("openrouter", "https://openrouter.ai/api/v1/models"),
    ("huggingface", "https://huggingface.co/api/whoami-v2"),
    ("gstatic", "https://www.gstatic.com/generate_204"),
)
LIVENESS = "https://www.gstatic.com/generate_204"
# A filtering page or a dead upstream answers with these; anything else reached the site.
BLOCKED = frozenset({403, 502, 504})
# APInex's own firewall answers 403 to every request without a valid key, from any address (measured
# 2026-12-22: 403 without and 200 with a key, through the same proxies). The check has no key, and
# TLS proves the answer came from the site, so there a 403 means the way is open.
KEYLESS_403 = frozenset({"apinex"})
TIMEOUT_S = 8.0


@dataclass(frozen=True)
class TargetResult:
    target: str
    ok: bool
    status: int | None
    ms: int | None
    error: str | None

    def as_json(self) -> dict[str, object]:
        return {
            "target": self.target,
            "ok": self.ok,
            "status": self.status,
            "ms": self.ms,
            "error": self.error,
        }


@dataclass(frozen=True)
class Round:
    results: tuple[TargetResult, ...]

    @property
    def ok(self) -> int:
        return sum(r.ok for r in self.results)

    @property
    def total(self) -> int:
        return len(self.results)

    @property
    def ms(self) -> int | None:
        times = [r.ms for r in self.results if r.ok and r.ms is not None]
        return round(median(times)) if times else None

    @property
    def error(self) -> str | None:
        if self.ok:
            return None
        return next((r.error for r in self.results if r.error), None)


def _once(client: httpx.Client, key: str, url: str) -> TargetResult:
    started = time.monotonic()
    try:
        resp = client.get(url)
    except httpx.HTTPError as err:
        return TargetResult(key, False, None, None, type(err).__name__)
    ms = round((time.monotonic() - started) * 1000)
    keyless = resp.status_code == 403 and key in KEYLESS_403
    ok = keyless or resp.status_code not in BLOCKED
    return TargetResult(key, ok, resp.status_code, ms, None if ok else f"HTTP {resp.status_code}")


def check(proxy: str | None, targets: tuple[tuple[str, str], ...] = TARGETS) -> Round:
    """Every target once, a failed one once more. `proxy` = http://127.0.0.1:port or None."""
    results = []
    with httpx.Client(
        proxy=proxy, timeout=TIMEOUT_S, trust_env=False, follow_redirects=False
    ) as client:
        for key, url in targets:
            first = _once(client, key, url)
            results.append(first if first.ok else _once(client, key, url))
    return Round(tuple(results))


def alive(proxy: str) -> bool:
    return check(proxy, (("gstatic", LIVENESS),)).ok == 1
