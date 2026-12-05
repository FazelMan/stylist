"""run_one: an unexpected error expires the job's lock (fenced) so the sweeper decides per job type,
instead of a generic AI retry that left MEDIA_PROCESS images PENDING (spec review, M1.5)."""

import threading
from typing import Any

from ai_worker.__main__ import _EXPIRE_LOCK, run_one
from ai_worker.queue import Job
from ai_worker.settings import Settings


class Conn:
    def __init__(self) -> None:
        self.executed: list[tuple[str, dict[str, Any]]] = []

    def transaction(self) -> "Conn":
        return self

    def __enter__(self) -> "Conn":
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def execute(self, sql: str, params: dict[str, Any]) -> None:
        self.executed.append((sql, params))


def settings() -> Settings:
    return Settings.model_validate(
        {"DATABASE_URL": "postgresql://u:p@localhost:5432/db", "WORKER_HEARTBEAT_SECONDS": 60}
    )


def test_unexpected_error_expires_the_lock_for_the_sweeper() -> None:
    job = Job("j1", "s1", "MEDIA_PROCESS", {"mediaId": "m1"}, attempts=3, max_attempts=3)
    conn = Conn()

    def boom(_: Job) -> str:
        raise RuntimeError("storage down")

    outcome = run_one(job, boom, conn, settings(), threading.Event())  # type: ignore[arg-type]
    assert outcome == "retry"
    assert conn.executed == [(_EXPIRE_LOCK, {"id": "j1", "attempts": 3})]
    assert "WHERE id = %(id)s AND attempts = %(attempts)s AND status = 'RUNNING'" in _EXPIRE_LOCK


def test_handler_outcome_is_returned() -> None:
    job = Job("j2", "s1", "STUDIO_DRESS", {}, attempts=1, max_attempts=3)
    conn = Conn()
    assert run_one(job, lambda _: "SUCCEEDED", conn, settings(), threading.Event()) == "SUCCEEDED"  # type: ignore[arg-type]
    assert conn.executed == []
