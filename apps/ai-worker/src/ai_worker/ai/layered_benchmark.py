"""Golden-set acceptance of the layered try-on (M3.4 item 3, ADR 0032).

A golden item is one layered try-on result judged by a person against the references of every
piece: accepted only if every piece kept its identity (colour, pattern, cut, length) and the layer
order is right. Layered try-on is offered to everyone only when the acceptance of the current
versions is at least 70 %; the result goes to the `tryon.multi.goldenAcceptance` setting.

Golden file: JSON Lines, one object per line:
  {"id": "...", "pieces": 2, "accepted": true, "reasons": [], "layeredVersion": "...",
   "routerVersion": "...", "promptVersion": "..."}
"""

from __future__ import annotations

import json
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path

from ai_worker.ai.layered import LAYERED_VERSION

MIN_ACCEPTANCE = 0.7  # TRYON_MULTI_MIN_ACCEPTANCE in @stylist/contracts
# A rate from fewer judged results than this is not a gate result.
MIN_ITEMS = 50


@dataclass(frozen=True)
class GoldenVerdict:
    id: str
    pieces: int
    accepted: bool
    reasons: tuple[str, ...]
    layered_version: str | None
    router_version: str | None
    prompt_version: str | None


@dataclass(frozen=True)
class AcceptanceReport:
    layered_version: str
    items: int
    accepted: int
    rate: float | None
    passes: bool
    min_items: int
    min_acceptance: float
    by_pieces: dict[str, float] = field(default_factory=dict)
    reasons: dict[str, int] = field(default_factory=dict)
    versions: tuple[str, ...] = ()


def parse(lines: Iterable[str]) -> list[GoldenVerdict]:
    out: list[GoldenVerdict] = []
    for raw in lines:
        if not raw.strip():
            continue
        d = json.loads(raw)
        out.append(
            GoldenVerdict(
                id=str(d["id"]),
                pieces=int(d["pieces"]),
                accepted=bool(d["accepted"]),
                reasons=tuple(str(r) for r in d.get("reasons", [])),
                layered_version=d.get("layeredVersion"),
                router_version=d.get("routerVersion"),
                prompt_version=d.get("promptVersion"),
            )
        )
    return out


def report(items: list[GoldenVerdict], version: str = LAYERED_VERSION) -> AcceptanceReport:
    """Only results of the current layered version count: an older version proves nothing."""
    current = [i for i in items if i.layered_version == version]
    accepted = sum(i.accepted for i in current)
    rate = round(accepted / len(current), 4) if current else None
    by_pieces: dict[str, float] = {}
    for n in sorted({i.pieces for i in current}):
        group = [i for i in current if i.pieces == n]
        by_pieces[str(n)] = round(sum(i.accepted for i in group) / len(group), 4)
    reasons = Counter(r for i in current if not i.accepted for r in i.reasons)
    versions = sorted({f"{i.router_version}/{i.prompt_version}" for i in current})
    return AcceptanceReport(
        layered_version=version,
        items=len(current),
        accepted=accepted,
        rate=rate,
        passes=rate is not None and len(current) >= MIN_ITEMS and rate >= MIN_ACCEPTANCE,
        min_items=MIN_ITEMS,
        min_acceptance=MIN_ACCEPTANCE,
        by_pieces=by_pieces,
        reasons=dict(reasons),
        versions=tuple(versions),
    )


def run_file(path: Path) -> AcceptanceReport:
    return report(parse(path.read_text(encoding="utf-8").splitlines()))
