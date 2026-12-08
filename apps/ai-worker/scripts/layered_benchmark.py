"""Golden-set acceptance of the layered try-on (M3.4 item 3): `uv run python
scripts/layered_benchmark.py <golden.jsonl>`. Prints the report as JSON; writes nothing, calls no
model. Only `passes: true` may be copied to the `tryon.multi.goldenAcceptance` setting."""

import argparse
import dataclasses
import json
from pathlib import Path

from ai_worker.ai.layered_benchmark import run_file


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("golden", type=Path)
    a = ap.parse_args()
    print(json.dumps(dataclasses.asdict(run_file(a.golden)), indent=1))


if __name__ == "__main__":
    main()
