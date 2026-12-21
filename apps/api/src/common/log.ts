import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Params } from 'nestjs-pino';
import type { Env } from '../config/env';

const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Masks a phone number to its last 4 digits (docs/04 §8: no personal data in logs). */
export function maskPhone(phone: string): string {
  return phone.length <= 4 ? '****' : `***${phone.slice(-4)}`;
}

/** Structured JSON logs with requestId; no headers, cookies, bodies or query strings. */
export function pinoParams(env: Env): Params {
  return {
    pinoHttp: {
      level: env.NODE_ENV === 'test' ? 'silent' : 'info',
      genReqId: (req: IncomingMessage, res: ServerResponse) => {
        const header = req.headers['x-request-id'];
        const id = typeof header === 'string' && REQUEST_ID.test(header) ? header : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      customProps: (req: IncomingMessage) => {
        const r = req as IncomingMessage & { id: unknown; auth?: { imp?: string } };
        // ADR 0081: requests of an impersonation session carry the real admin's id.
        return r.auth?.imp
          ? { requestId: r.id, impersonatorId: r.auth.imp }
          : { requestId: r.id };
      },
      serializers: {
        req: (req: { method?: string; url?: string }) => ({
          method: req.method,
          path: (req.url ?? '').split('?')[0],
        }),
        res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
      },
      redact: { paths: ['phone', 'code', '*.phone', '*.code'], censor: '[redacted]' },
    },
  };
}
