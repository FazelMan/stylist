"""Queue gauges for the M1.12 alerts (docs/06 §9): sampled at most every 15 s."""

from ai_worker import metrics


def test_sample_queue_sets_gauges_and_throttles() -> None:
    calls: list[int] = []

    def read() -> tuple[int, float]:
        calls.append(1)
        return (120, 700.0)

    assert metrics.sample_queue(read, now=1000.0)
    assert metrics.QUEUED._value.get() == 120
    assert metrics.OLDEST_QUEUED._value.get() == 700.0
    assert not metrics.sample_queue(read, now=1010.0)
    assert metrics.sample_queue(lambda: (0, 0.0), now=1016.0)
    assert metrics.QUEUED._value.get() == 0
    assert len(calls) == 1
