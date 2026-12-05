"""Prometheus metrics of the worker (M1.5 task 8; docs/06 §7): time in queue, run time, failure
rate per adapter, provider cost. Served on WORKER_METRICS_PORT when set."""

from typing import TYPE_CHECKING

from prometheus_client import Counter, Histogram, start_http_server

if TYPE_CHECKING:
    from ai_worker.router import Attempt

_BUCKETS = (0.1, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1800)

QUEUE_SECONDS = Histogram(
    "jobs_queue_seconds", "Time from job creation to claim", ["type"], buckets=_BUCKETS
)
RUN_SECONDS = Histogram("jobs_run_seconds", "Time to run a claimed job", ["type"], buckets=_BUCKETS)
JOBS_TOTAL = Counter("jobs_finished_total", "Jobs handled, by outcome", ["type", "outcome"])
ADAPTER_CALLS = Counter(
    "adapter_calls_total",
    "Provider calls by adapter and outcome",
    ["adapter", "provider", "outcome"],
)
PROVIDER_COST = Counter(
    "provider_cost_total", "Real provider cost as reported, by unit", ["provider", "unit"]
)


def serve(port: int | None) -> None:
    if port:
        start_http_server(port)


def job_claimed(job_type: str, queue_ms: int) -> None:
    QUEUE_SECONDS.labels(job_type).observe(queue_ms / 1000)


def job_finished(job_type: str, outcome: str, run_s: float) -> None:
    RUN_SECONDS.labels(job_type).observe(run_s)
    JOBS_TOTAL.labels(job_type, outcome).inc()


def adapter_call(attempt: "Attempt", fake: bool) -> None:
    adapter = attempt.adapter if not fake else f"fake:{attempt.route.protocol}"
    outcome = "ok" if attempt.ok else str(attempt.error)
    ADAPTER_CALLS.labels(adapter, attempt.route.provider, outcome).inc()
    result = attempt.result
    if result is not None and result.cost is not None and result.cost_unit:
        PROVIDER_COST.labels(attempt.route.provider, result.cost_unit).inc(float(result.cost))
