"""OpenTelemetry in the worker (M1.5 task 9): one span per job, child of the API span whose W3C
context the API stored in jobs.traceparent (Decision Q83). Exported only when
OTEL_EXPORTER_OTLP_ENDPOINT is set; otherwise the no-op tracer (Decision Q90)."""

import os
from contextlib import AbstractContextManager

from opentelemetry import trace
from opentelemetry.trace import Span
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator


def setup(service_version: str) -> None:
    if not os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT"):
        return
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor

    provider = TracerProvider(
        resource=Resource.create(
            {"service.name": "stylist-ai-worker", "service.version": service_version}
        )
    )
    provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
    trace.set_tracer_provider(provider)


def job_span(job_id: str, job_type: str, traceparent: str | None) -> AbstractContextManager[Span]:
    ctx = TraceContextTextMapPropagator().extract(
        {"traceparent": traceparent} if traceparent else {}
    )
    return trace.get_tracer("ai-worker").start_as_current_span(
        "job.run", context=ctx, attributes={"jobId": job_id, "jobType": job_type}
    )
