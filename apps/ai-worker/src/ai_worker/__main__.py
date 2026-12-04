"""Entry point: `uv run python -m ai_worker`. The job loop arrives with M1.5 and M1.7."""

import json
import sys

from ai_worker.settings import load_settings


def main() -> int:
    settings = load_settings()
    # Structured log line; never prints the database URL (it contains a password).
    print(
        json.dumps(
            {"msg": "ai-worker ready", "env": settings.node_env, "fake": settings.fake_provider}
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
