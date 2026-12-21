"""ADR 0075: Prisma's zone-less timestamps are UTC."""

from datetime import UTC, datetime, timedelta, timezone

from stylist_egress.store import aware


def test_naive_database_times_are_read_as_utc() -> None:
    assert aware(datetime(2026, 12, 20, 12, 0)) == datetime(2026, 12, 20, 12, 0, tzinfo=UTC)
    tehran = datetime(2026, 12, 20, 15, 30, tzinfo=timezone(timedelta(hours=3, minutes=30)))
    assert aware(tehran) is tehran
    assert aware(None) is None
