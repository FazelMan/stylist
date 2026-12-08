"""Hem-position error on a golden set (M3.2 item 5): `uv run python scripts/hem_benchmark.py
<golden.jsonl> [--tolerance 3]`. Prints the report as JSON; writes nothing, calls no model."""

import argparse
import dataclasses
import json
from pathlib import Path

from ai_worker.ai.hem_benchmark import run_file


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("golden", type=Path)
    ap.add_argument("--tolerance", type=float, default=3.0)
    a = ap.parse_args()
    print(json.dumps(dataclasses.asdict(run_file(a.golden, a.tolerance)), indent=1))


if __name__ == "__main__":
    main()
