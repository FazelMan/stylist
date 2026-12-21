import { chmod, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { aiProviderSchema } from '@stylist/contracts';
import { z } from 'zod';
import { ENV, type Env } from '../../config/env';
import { AiAccountsService } from './ai-accounts.service';

/** The production socket path (deploy/compose: a volume shared with the worker only). */
export const PRODUCTION_SOCKET = '/run/stylist-apinex/select.sock';
const MAX_BODY = 1024;

const selectQuery = z.object({
  provider: aiProviderSchema.default('apinex'),
  cents: z.coerce.number().int().min(0).max(99_999),
  tier: z.enum(['free', 'paid']).default('paid'),
  exclude: z
    .string()
    .max(2000)
    .optional()
    .transform((s) => (s ? s.split(',').filter(Boolean).slice(0, 64) : [])),
});
const reportBody = z
  .object({
    accountId: z.string().min(1).max(64),
    outcome: z.enum(['ok', 'payment', 'auth', 'rate', 'free_quota']),
  })
  .strict();

/**
 * ADR 0075: hands an account key to the worker over a unix socket (no TCP listener; only
 * containers with the socket volume reach it). GET /select answers the key as the body and the
 * account id in X-Account-Id: 404 = the provider has no accounts (use the env key), 402 = none
 * is usable now. POST /report records a definite refusal or a success.
 */
@Injectable()
export class AiKeySocket implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('AiKeySocket');
  private server?: Server;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(AiAccountsService) private readonly accounts: AiAccountsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const path = process.env.APINEX_SOCKET?.trim();
    // Only the API server process (not the CLI, not tests) serves the socket.
    if (!path || !process.argv[1]?.endsWith('/main.js')) return;
    if (this.env.NODE_ENV === 'production' && path !== PRODUCTION_SOCKET) {
      throw new Error('Invalid AI key socket path');
    }
    await rm(path, { force: true });
    const server = createServer((req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      void this.handle(req, res).catch(() => {
        if (!res.headersSent) res.writeHead(503);
        res.end();
      });
    });
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(path, resolve);
    });
    await chmod(path, 0o660);
  }

  onApplicationShutdown(): void {
    this.server?.close();
  }

  /** Exported for tests: one request without the socket. */
  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://socket');
    if (req.method === 'GET' && url.pathname === '/select') {
      const q = selectQuery.safeParse(Object.fromEntries(url.searchParams));
      if (!q.success) {
        res.writeHead(400).end();
        return;
      }
      const got = await this.accounts.select(q.data);
      if (got === 'none') res.writeHead(404).end();
      else if (got === 'exhausted') res.writeHead(402).end();
      else res.writeHead(200, { 'X-Account-Id': got.id }).end(got.key);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/report') {
      const body = reportBody.safeParse(await readJson(req));
      if (!body.success) {
        res.writeHead(400).end();
        return;
      }
      await this.accounts.report(body.data.accountId, body.data.outcome);
      this.logger.log({ accountId: body.data.accountId, outcome: body.data.outcome }, 'report');
      res.writeHead(204).end();
      return;
    }
    res.writeHead(404).end();
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let raw = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    raw += String(chunk);
    if (raw.length > MAX_BODY) return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
