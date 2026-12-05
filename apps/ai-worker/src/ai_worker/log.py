"""Structured JSON log lines. Never log personal data, signed URLs or the database URL."""

import json
import sys
from typing import Any


def log(msg: str, **fields: Any) -> None:
    print(
        json.dumps({"msg": msg, **fields}, ensure_ascii=False, default=str),
        file=sys.stdout,
        flush=True,
    )
