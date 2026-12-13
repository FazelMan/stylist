// M1.13 (Q163): HTTP metrics carry the route pattern only and are served on their own port.
import { EventEmitter, once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { createMetrics, metricsMiddleware, serveMetrics } from '../../src/infra/metrics';

function hit(mw: ReturnType<typeof metricsMiddleware>, status: number, route: string | null): void {
  const req = {
    method: 'GET',
    baseUrl: '',
    originalUrl: '/v1/shops/shop_secret123/products?phone=09120000000',
    route: route ? { path: route } : undefined,
  } as unknown as Request;
  const res = Object.assign(new EventEmitter(), { statusCode: status }) as unknown as Response;
  mw(req, res, () => undefined);
  res.emit('finish');
}

describe('API metrics', () => {
  it('labels by route pattern, counts 5xx, and never puts an id or a query in a label', async () => {
    const metrics = createMetrics();
    const mw = metricsMiddleware(metrics);
    hit(mw, 200, '/v1/shops/:shopId/products');
    hit(mw, 503, '/v1/boom');
    hit(mw, 404, null);

    const server = serveMetrics(metrics, 0);
    await once(server, 'listening');
    try {
      const port = (server.address() as AddressInfo).port;
      const body = await (await fetch(`http://127.0.0.1:${port}/metrics`)).text();
      expect(body).toContain('route="/v1/shops/:shopId/products"');
      expect(body).toContain('route="unmatched"');
      expect(body).toMatch(
        /http_requests_errors_total\{method="GET",route="\/v1\/boom",status="5xx"\} 1/,
      );
      // Only label values can leak a path; sample values are numbers (a byte count may contain
      // the digits 0912 by chance).
      const labels = [...body.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]).join('\n');
      expect(labels).not.toMatch(/shop_secret123|0912|phone=/);
      expect((await fetch(`http://127.0.0.1:${port}/other`)).status).toBe(404);
    } finally {
      server.close();
    }
  });
});
