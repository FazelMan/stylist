"""Entry point: `uv run python -m ai_worker [--drain]`.

Claims jobs from the shared Postgres queue (docs/01 §4). M1.3 handles MEDIA_PROCESS only
(Decision Q60); AI jobs and the Model Router arrive in M1.5. `--drain` exits when the queue is
empty (tests).
"""

import argparse
import signal
import sys
import time
from urllib.parse import urlsplit, urlunsplit

import psycopg

from ai_worker.log import log
from ai_worker.media.job import PgMediaRepo, handle_media_process
from ai_worker.queue import claim, sweep_expired
from ai_worker.settings import Settings, load_settings
from ai_worker.storage import S3Storage

JOB_TYPES = ["MEDIA_PROCESS"]


def _dsn(url: str) -> str:
    # Prisma URLs may carry ?schema=...; libpq does not know it.
    parts = urlsplit(url)
    return urlunsplit(parts._replace(query=""))


def run(settings: Settings, drain: bool) -> int:
    stopping = False

    def stop(*_: object) -> None:
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    storage = S3Storage(settings)
    with psycopg.connect(_dsn(str(settings.database_url)), autocommit=True) as conn:
        repo = PgMediaRepo(conn)
        log("ai-worker ready", env=settings.node_env, fake=settings.fake_provider, types=JOB_TYPES)
        while not stopping:
            sweep_expired(conn)
            job = claim(conn, JOB_TYPES)
            if job is None:
                if drain:
                    break
                time.sleep(settings.poll_interval)
                continue
            started = time.monotonic()
            outcome = handle_media_process(job, repo, storage)
            log(
                "job done",
                jobId=job.id,
                shopId=job.shop_id,
                type=job.type,
                outcome=outcome,
                ms=round((time.monotonic() - started) * 1000),
            )
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="ai_worker")
    parser.add_argument("--drain", action="store_true", help="exit when the queue is empty")
    args = parser.parse_args(argv)
    return run(load_settings(), drain=args.drain)


if __name__ == "__main__":
    sys.exit(main())
