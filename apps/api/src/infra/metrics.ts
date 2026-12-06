// Prometheus metrics of the API (M1.13, Q163, docs/06 §7): HTTP latency (P95) and error rate for
// the system-health dashboard. Served on API_METRICS_PORT, a separate port that is never public.
// Labels hold the route pattern only (`/v1/shops/:shopId/...`), never an id, a phone or a query.
import { createServer, type Server } from 'node:http';
import type { NextFunction, Request, Response } from 'express';
import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

export interface ApiMetrics {
  registry: Registry;
  duration: Histogram<'method' | 'route' | 'status'>;
  errors: Counter<'method' | 'route' | 'status'>;
}

export function createMetrics(): ApiMetrics {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  return {
    registry,
    duration: new Histogram({
      name: 'http_request_duration_seconds',
      help: 'HTTP request duration by route pattern and status class',
      labelNames: ['method', 'route', 'status'],
      buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [registry],
    }),
    errors: new Counter({
      name: 'http_requests_errors_total',
      help: 'HTTP responses with status 5xx',
      labelNames: ['method', 'route', 'status'],
      registers: [registry],
    }),
  };
}

/** The route pattern Express matched, or `unmatched` (a 404 never makes a label from the URL). */
export function routeLabel(req: Request): string {
  const pattern = (req.route as { path?: unknown } | undefined)?.path;
  if (typeof pattern !== 'string') return 'unmatched';
  return `${req.baseUrl}${pattern}` || '/';
}

export function metricsMiddleware(metrics: ApiMetrics) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const end = metrics.duration.startTimer();
    res.on('finish', () => {
      const labels = {
        method: req.method,
        route: routeLabel(req),
        status: `${Math.floor(res.statusCode / 100)}xx`,
      };
      end(labels);
      if (res.statusCode >= 500) metrics.errors.inc(labels);
    });
    next();
  };
}

/** GET /metrics on its own port (127.0.0.1 unless the host says otherwise). */
export function serveMetrics(metrics: ApiMetrics, port: number, host = '127.0.0.1'): Server {
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    metrics.registry
      .metrics()
      .then((body) => {
        res.writeHead(200, { 'Content-Type': metrics.registry.contentType }).end(body);
      })
      .catch(() => res.writeHead(500).end());
  });
  server.listen(port, host);
  return server;
}
