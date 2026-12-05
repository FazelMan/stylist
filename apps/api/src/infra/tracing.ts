import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import type { Env } from '../config/env';

/**
 * OpenTelemetry (docs/06 §7): spans are exported over OTLP HTTP only when
 * OTEL_EXPORTER_OTLP_ENDPOINT is set; otherwise the API's global no-op tracer stays in place and
 * nothing leaves the process (Decision Q90, CLAUDE.md rule 9). Registering also installs the W3C
 * propagator, so created jobs carry a `traceparent` the worker continues (Q83).
 */
export function setupTracing(env: Env): NodeTracerProvider | null {
  const endpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint) return null;
  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({ 'service.name': 'stylist-api' }),
    spanProcessors: [
      new BatchSpanProcessor(
        new OTLPTraceExporter({ url: `${endpoint.replace(/\/$/, '')}/v1/traces` }),
      ),
    ],
  });
  provider.register();
  return provider;
}
