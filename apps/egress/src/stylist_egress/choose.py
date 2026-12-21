"""Which proxy carries the traffic (ADR 0075; the rule tested on the Varzeshkar panel).

Score = median latency of the last 5 rounds + 10 000 per target the latest round could not open
+ (1 - stability over the last 10 rounds) * 5 000. Lower is better. Switch at once when the
current way is dead or another opens more targets; otherwise only after 10 minutes on the current
one, for a score under 0.75 x the current and more than 100 ms better.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from statistics import median

FAIL_PENALTY = 10_000
STABILITY_PENALTY = 5_000
HOLD = timedelta(minutes=10)
RATIO = 0.75
MIN_GAIN_MS = 100


@dataclass(frozen=True)
class Sample:
    ok: int
    total: int
    ms: int | None


@dataclass(frozen=True)
class Standing:
    """One candidate: a proxy id, or None for direct. `samples` newest last."""

    id: str | None
    samples: tuple[Sample, ...]

    @property
    def latest(self) -> Sample | None:
        return self.samples[-1] if self.samples else None

    @property
    def opens(self) -> int:
        return self.latest.ok if self.latest else 0

    @property
    def alive(self) -> bool:
        return self.opens > 0

    @property
    def score(self) -> float:
        latest = self.latest
        if latest is None:
            return float("inf")
        times = [s.ms for s in self.samples[-5:] if s.ms is not None]
        latency = median(times) if times else FAIL_PENALTY
        window = self.samples[-10:]
        total = sum(s.total for s in window)
        stability = sum(s.ok for s in window) / total if total else 0.0
        failing = latest.total - latest.ok
        return latency + FAIL_PENALTY * failing + (1 - stability) * STABILITY_PENALTY


@dataclass(frozen=True)
class Decision:
    to: str | None
    reason: str


def _best(candidates: list[Standing]) -> Standing | None:
    alive = [c for c in candidates if c.alive]
    if not alive:
        return None
    return min(alive, key=lambda c: (-c.opens, c.score))


def choose(
    current: str | None,
    candidates: list[Standing],
    selected_at: datetime | None,
    now: datetime,
) -> Decision | None:
    """AUTO mode: None keeps the current way."""
    best = _best(candidates)
    if best is None:
        return None
    by_id = {c.id: c for c in candidates}
    cur = by_id.get(current)
    if cur is None or not cur.alive:
        return None if best.id == current else Decision(best.id, "CURRENT_DEAD")
    if best.id == current:
        return None
    if best.opens > cur.opens:
        return Decision(best.id, "MORE_TARGETS")
    held = selected_at is None or now - selected_at >= HOLD
    if held and best.score < RATIO * cur.score and cur.score - best.score > MIN_GAIN_MS:
        return Decision(best.id, "FASTER")
    return None
