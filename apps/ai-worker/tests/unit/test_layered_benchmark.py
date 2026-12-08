"""M3.4 item 3: the public gate needs ≥ 70 % acceptance of the current version on enough judged
results; older versions do not count."""

import json

from ai_worker.ai.layered import LAYERED_VERSION
from ai_worker.ai.layered_benchmark import MIN_ITEMS, parse, report


def lines(accepted: int, rejected: int, version: str = LAYERED_VERSION) -> list[str]:
    out = []
    for i in range(accepted + rejected):
        ok = i < accepted
        out.append(
            json.dumps(
                {
                    "id": f"{version}-{i}",
                    "pieces": 2 + i % 2,
                    "accepted": ok,
                    "reasons": [] if ok else ["COLOR_CHANGED" if i % 2 else "LAYER_ORDER"],
                    "layeredVersion": version,
                    "routerVersion": "r1",
                    "promptVersion": "consumer_tryon/default@2",
                }
            )
        )
    return out


def test_seventy_percent_of_enough_results_passes() -> None:
    r = report(parse(lines(35, 15)))
    assert r.items == MIN_ITEMS and r.rate == 0.7 and r.passes


def test_below_seventy_percent_fails() -> None:
    r = report(parse(lines(34, 16)))
    assert r.rate == 0.68 and not r.passes
    assert sum(r.reasons.values()) == 16


def test_too_few_results_never_pass_even_all_accepted() -> None:
    r = report(parse(lines(MIN_ITEMS - 1, 0)))
    assert r.rate == 1.0 and not r.passes


def test_an_older_version_proves_nothing() -> None:
    r = report(parse(lines(60, 0, "layered-old") + lines(10, 40)))
    assert r.items == 50 and r.rate == 0.2 and not r.passes
    assert set(r.by_pieces) == {"2", "3"}


def test_the_sample_file_format_is_read_and_is_too_small_to_pass() -> None:
    from pathlib import Path

    from ai_worker.ai.layered_benchmark import run_file

    sample = Path(__file__).resolve().parents[1] / "fixtures" / "layered_golden_sample.jsonl"
    r = run_file(sample)
    assert r.items == 6 and r.accepted == 4 and not r.passes
    assert r.reasons == {"COLOR_CHANGED": 1, "LAYER_ORDER": 1}


def test_the_contracts_version_matches_the_worker() -> None:
    """The API only honours a golden result of the version the worker runs (rule 12)."""
    from pathlib import Path

    contracts = Path(__file__).resolve().parents[4] / "packages" / "contracts" / "src" / "tryon.ts"
    assert f"TRYON_LAYERED_VERSION = '{LAYERED_VERSION}'" in contracts.read_text(encoding="utf-8")
