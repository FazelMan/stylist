"""ADR 0080: the dollar rate from bonbast.com, read without the internet (fixture + mock)."""

from pathlib import Path

import httpx

from ai_worker.fx import (
    TICK_SECONDS,
    RunResult,
    fetch_rial_per_usd,
    next_wait,
    parse_param,
    usd_sell_toman,
    window_seconds,
)

PAGE = (Path(__file__).parent.parent / "fixtures" / "bonbast_page.html").read_text()


def test_parses_the_one_time_param() -> None:
    assert parse_param(PAGE) == "0f3c9a1b2c3d4e5f60718293a4b5c6d7,Abcde,2026-12-21-10-00-00"
    assert parse_param("<html>nothing</html>") is None


def test_sell_rate_only_when_plausible() -> None:
    assert usd_sell_toman({"usd1": "131500", "usd2": "131400"}) == 131_500
    assert usd_sell_toman({"usd1": "1,315"}) is None  # far below any real rate
    assert usd_sell_toman({"usd2": "131400"}) is None
    assert usd_sell_toman({"usd1": "abc"}) is None


def test_reads_page_then_json_with_its_cookie() -> None:
    seen: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        if req.method == "GET":
            return httpx.Response(200, text=PAGE, headers={"set-cookie": "s=1; Path=/"})
        assert b"param=0f3c9a1b" in req.content
        assert req.headers["x-requested-with"] == "XMLHttpRequest"
        assert req.headers["cookie"] == "s=1"
        return httpx.Response(200, json={"usd1": "131500", "usd2": "131400", "eur1": "150000"})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert fetch_rial_per_usd(client) == 1_315_000
    assert [r.method for r in seen] == ["GET", "POST"]


def test_blocked_json_gives_no_rate() -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        if req.method == "GET":
            return httpx.Response(200, text=PAGE)
        return httpx.Response(200, json={"rest": "1"})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert fetch_rial_per_usd(client) is None


def test_job_runs_every_six_hours_less_one_tick() -> None:
    # A rate younger than 5h55m means nothing to do; the wake-up drift never skips a run.
    assert window_seconds(6) == 6 * 3600 - TICK_SECONDS
    assert window_seconds(1) == 3600 - TICK_SECONDS


def test_failure_backs_off_and_never_exceeds_the_interval() -> None:
    assert next_wait(RunResult.SKIPPED, 0) == TICK_SECONDS
    assert next_wait(RunResult.STORED, 0) == TICK_SECONDS
    waits = [next_wait(RunResult.FAILED, n) for n in range(1, 8)]
    assert waits[:4] == [15 * 60, 30 * 60, 60 * 60, 120 * 60]
    assert max(waits) == 6 * 3600
    assert next_wait(RunResult.FAILED, 9, interval_hours=1) == 3600
