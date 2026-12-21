"""ADR 0075: the switching rule (Varzeshkar's, measured there)."""

from datetime import UTC, datetime, timedelta

from stylist_egress.choose import Decision, Sample, Standing, choose

NOW = datetime(2026, 12, 20, 12, 0, tzinfo=UTC)


def way(pid: str | None, ok: int, ms: int | None, rounds: int = 5, total: int = 4) -> Standing:
    return Standing(pid, tuple(Sample(ok, total, ms) for _ in range(rounds)))


def test_a_dead_current_way_switches_at_once_to_the_one_opening_most() -> None:
    got = choose("a", [way("a", 0, None), way("b", 3, 900), way("c", 4, 2000)], NOW, NOW)
    assert got == Decision("c", "CURRENT_DEAD")


def test_more_open_targets_wins_even_inside_the_hold() -> None:
    got = choose("a", [way("a", 3, 200), way("b", 4, 900)], NOW, NOW)
    assert got == Decision("b", "MORE_TARGETS")


def test_a_faster_way_only_after_ten_minutes_and_a_real_gain() -> None:
    standings = [way("a", 4, 1000), way("b", 4, 300)]
    assert choose("a", standings, NOW - timedelta(minutes=5), NOW) is None
    assert choose("a", standings, NOW - timedelta(minutes=10), NOW) == Decision("b", "FASTER")
    # 25 % better but under 100 ms: stay.
    assert choose("a", [way("a", 4, 300), way("b", 4, 220)], None, NOW) is None


def test_nothing_alive_keeps_the_current_way() -> None:
    assert choose("a", [way("a", 0, None), way(None, 0, None)], None, NOW) is None


def test_direct_is_a_candidate() -> None:
    got = choose("a", [way("a", 0, None), way(None, 2, 100)], None, NOW)
    assert got == Decision(None, "CURRENT_DEAD")


def test_instability_counts_against_a_way() -> None:
    flaky = Standing(
        "b", tuple([Sample(4, 4, 200)] * 5 + [Sample(0, 4, None)] * 4 + [Sample(4, 4, 200)])
    )
    steady = way("a", 4, 400)
    assert steady.score < flaky.score
    assert choose("a", [steady, flaky], None, NOW) is None
