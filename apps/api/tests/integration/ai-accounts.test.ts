// ADR 0075: AI provider accounts — keys in the secret store only, selection by strategy,
// cooldowns from worker reports, and the console routes. No provider is reached: the probe
// fetcher is a fake (mock, not a provider run).
import { mkdtempSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AiAccount, AiAccountsDashboard } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { AiAccountsService } from '../../src/infra/ai-accounts/ai-accounts.service';
import { AiKeySocket } from '../../src/infra/ai-accounts/key-socket';
import type { Fetcher } from '../../src/infra/ai-accounts/provider-probe';
import { type MemorySecretStore, SECRET_STORE } from '../../src/infra/secret-store';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let service: AiAccountsService;
let secrets: MemorySecretStore;
let sup: { userId: string; token: string; cookie: string };
let support: { userId: string; token: string; cookie: string };
let phone = 9_720_000;
const nextPhone = () => `+98912${(phone += 1)}`;
const http = () => request(t.app.getHttpServer());
const as = (who: { token: string; cookie: string }) => ({
  authorization: `Bearer ${who.token}`,
  cookie: who.cookie,
});

/** Fake provider answers per key (balances in USD, as APInex reports them). */
type Wallet = { balance: number; plan?: { allowed: boolean } | null; status?: number };
const wallets = new Map<string, Wallet>();
const fake: Fetcher = (url, key) => {
  const w = wallets.get(key);
  if (!w) return Promise.resolve({ status: 0, error: 'network' });
  if (w.status) return Promise.resolve({ status: w.status, body: null });
  if (url.endsWith('/v1/balance')) {
    return Promise.resolve({
      status: 200,
      body: { balance_usd: w.balance, reserved_usd: 0, rpm: 15, api_key: { spent_usd: 1.5 } },
    });
  }
  if (url.endsWith('/v1/subscription')) {
    if (!w.plan) return Promise.resolve({ status: 404, body: null });
    return Promise.resolve({
      status: 200,
      body: {
        plan: 'plan15',
        expires_at_utc: new Date(Date.now() + 20 * 86_400_000).toISOString(),
        token_limit: 1000,
        tokens_remaining: 900,
        allowed: w.plan.allowed,
      },
    });
  }
  return Promise.resolve({ status: 404, body: null });
};

const KEY_A = 'sk-apx-aaaaaaaaaaaaaaaa1111';
const KEY_B = 'sk-apx-bbbbbbbbbbbbbbbb2222';
const KEY_C = 'sk-apx-cccccccccccccccc3333';

async function add(name: string, key: string): Promise<AiAccount> {
  const res = await http()
    .post('/v1/admin/ai-accounts')
    .set(as(sup))
    .send({ provider: 'apinex', name, key })
    .expect(201);
  return res.body as AiAccount;
}

beforeAll(async () => {
  t = await startApp({ ADMIN_MUTATION_LIMIT_PER_MINUTE: '1000' });
  db = createPrismaClient(inject('databaseUrl'));
  service = t.app.get(AiAccountsService);
  service.fetcher = fake;
  secrets = t.app.get<MemorySecretStore>(SECRET_STORE);
  sup = await t.admin(nextPhone(), 'SUPER_ADMIN');
  support = await t.admin(nextPhone(), 'SUPPORT');
});
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});
beforeEach(async () => {
  await db.aiAccount.deleteMany({});
  await db.aiProviderPolicy.deleteMany({});
  secrets.values.clear();
  wallets.clear();
});

describe('console routes', () => {
  it('stores the key only in the secret store and answers the masked form', async () => {
    wallets.set(KEY_A, { balance: 7.61, plan: { allowed: true } });
    const account = await add('حساب اول', KEY_A);
    expect(account).toMatchObject({
      provider: 'apinex',
      name: 'حساب اول',
      maskedKey: 'sk-ap…1111',
      health: 'ok',
      balanceMicroUsd: 7_610_000,
      freeUsable: true,
      paidUsable: true,
      plan: 'plan15',
      rpm: 15,
    });
    expect(JSON.stringify(account)).not.toContain(KEY_A);
    expect(secrets.values.get(`ai-accounts/${account.id}`)).toEqual({ key: KEY_A });
    const row = await db.aiAccount.findUniqueOrThrow({ where: { id: account.id } });
    expect(
      JSON.stringify(row, (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v)),
    ).not.toContain(KEY_A);
    const audit = await db.auditLog.findMany({
      where: { action: 'AI_ACCOUNT_CHANGED', targetId: account.id },
    });
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0]?.meta)).not.toContain(KEY_A);
  });

  it('refuses a key the provider rejects, and a duplicate', async () => {
    wallets.set(KEY_A, { balance: 1, status: 401 });
    const bad = await http()
      .post('/v1/admin/ai-accounts')
      .set(as(sup))
      .send({ provider: 'apinex', name: 'x', key: KEY_A })
      .expect(400);
    expect(bad.body).toMatchObject({ error: { code: 'AI_ACCOUNT_KEY_INVALID' } });
    expect(await db.aiAccount.count()).toBe(0);
    expect(secrets.values.size).toBe(0);

    wallets.set(KEY_A, { balance: 1 });
    await add('a', KEY_A);
    const dup = await http()
      .post('/v1/admin/ai-accounts')
      .set(as(sup))
      .send({ provider: 'apinex', name: 'b', key: KEY_A })
      .expect(409);
    expect(dup.body).toMatchObject({ error: { code: 'AI_ACCOUNT_DUPLICATE' } });
  });

  it('saves a key it could not check (provider unreachable) with health «error»', async () => {
    const account = await add('offline', KEY_C);
    expect(account).toMatchObject({ health: 'error', healthMessage: 'UNREACHABLE' });
  });

  it('is SUPER_ADMIN only', async () => {
    await http().get('/v1/admin/ai-accounts').set(as(support)).expect(403);
    const res = await http().get('/v1/admin/ai-accounts').set(as(sup)).expect(200);
    const dash = res.body as AiAccountsDashboard;
    expect(dash.vault).toBe('ok');
    expect(dash.providers.map((p) => p.provider)).toEqual(['apinex', 'openrouter']);
  });

  it('rotates a key, removes the account and its secret', async () => {
    wallets.set(KEY_A, { balance: 3 });
    wallets.set(KEY_B, { balance: 4 });
    const a = await add('a', KEY_A);
    const b = await add('b', KEY_B);
    wallets.set(KEY_C, { balance: 5 });
    const rotated = await http()
      .put(`/v1/admin/ai-accounts/${a.id}/key`)
      .set(as(sup))
      .send({ key: KEY_C })
      .expect(200);
    expect((rotated.body as AiAccount).maskedKey).toBe('sk-ap…3333');
    expect(secrets.values.get(`ai-accounts/${a.id}`)).toEqual({ key: KEY_C });
    await http().delete(`/v1/admin/ai-accounts/${b.id}`).set(as(sup)).expect(200);
    expect(secrets.values.has(`ai-accounts/${b.id}`)).toBe(false);
  });

  it('keeps the last active account of a provider without an env key', async () => {
    const saved = process.env.APINEX_API_KEY;
    delete process.env.APINEX_API_KEY;
    try {
      wallets.set(KEY_A, { balance: 3 });
      const a = await add('a', KEY_A);
      const res = await http()
        .patch(`/v1/admin/ai-accounts/${a.id}`)
        .set(as(sup))
        .send({ enabled: false })
        .expect(409);
      expect(res.body).toMatchObject({ error: { code: 'AI_ACCOUNT_LAST_ACTIVE' } });
      await http().delete(`/v1/admin/ai-accounts/${a.id}`).set(as(sup)).expect(409);
    } finally {
      if (saved !== undefined) process.env.APINEX_API_KEY = saved;
    }
  });
});

describe('selection', () => {
  async function three() {
    wallets.set(KEY_A, { balance: 0.004, plan: { allowed: true } });
    wallets.set(KEY_B, { balance: 7.61, plan: null });
    wallets.set(KEY_C, { balance: 2, plan: { allowed: true } });
    return [await add('a', KEY_A), await add('b', KEY_B), await add('c', KEY_C)] as const;
  }

  it('answers none for a provider without accounts (the env key stays in use)', async () => {
    expect(await service.select({ provider: 'openrouter', tier: 'paid', cents: 5 })).toBe('none');
  });

  it('paid calls go to the first account with enough money; free calls need a usable plan', async () => {
    const [a, b, c] = await three();
    const paid = await service.select({ provider: 'apinex', tier: 'paid', cents: 10 });
    expect(paid).toEqual({ id: b.id, key: KEY_B });
    const free = await service.select({ provider: 'apinex', tier: 'free', cents: 0 });
    expect(free).toEqual({ id: a.id, key: KEY_A });
    // Excluding the ready ones still hands out a benched account rather than nothing.
    const rest = await service.select({
      provider: 'apinex',
      tier: 'paid',
      cents: 10,
      exclude: [b.id, c.id],
    });
    expect(rest).toEqual({ id: a.id, key: KEY_A });
    expect(
      await service.select({
        provider: 'apinex',
        tier: 'paid',
        cents: 10,
        exclude: [a.id, b.id, c.id],
      }),
    ).toBe('exhausted');
  });

  it('a payment refusal benches the account for ten minutes', async () => {
    const [, b, c] = await three();
    const now = new Date();
    await service.report(b.id, 'payment', now);
    const row = await db.aiAccount.findUniqueOrThrow({ where: { id: b.id } });
    expect(row.cooldownUntil?.getTime()).toBe(now.getTime() + 10 * 60_000);
    expect(await service.select({ provider: 'apinex', tier: 'paid', cents: 10 }, now)).toEqual({
      id: c.id,
      key: KEY_C,
    });
  });

  it('the daily free limit benches only free calls, until 00:00 UTC', async () => {
    const [a, , c] = await three();
    const now = new Date('2026-12-20T21:30:00Z');
    await service.report(a.id, 'free_quota', now);
    const row = await db.aiAccount.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.freeCooldownUntil?.toISOString()).toBe('2026-12-21T00:00:00.000Z');
    expect(await service.select({ provider: 'apinex', tier: 'free', cents: 0 }, now)).toEqual({
      id: c.id,
      key: KEY_C,
    });
  });

  it('round robin rotates the ready accounts; priority keeps the order', async () => {
    wallets.set(KEY_A, { balance: 5 });
    wallets.set(KEY_B, { balance: 5 });
    const a = await add('a', KEY_A);
    const b = await add('b', KEY_B);
    const pick = async () => {
      const got = await service.select({ provider: 'apinex', tier: 'paid', cents: 5 });
      return typeof got === 'string' ? got : got.id;
    };
    expect([await pick(), await pick()]).toEqual([a.id, a.id]);
    await http()
      .put('/v1/admin/ai-providers/apinex/policy')
      .set(as(sup))
      .send({ strategy: 'ROUND_ROBIN', lowBalanceMicroUsd: 1_000_000 })
      .expect(200);
    const seen = new Set([await pick(), await pick()]);
    expect(seen).toEqual(new Set([a.id, b.id]));
    await http()
      .post('/v1/admin/ai-accounts/order')
      .set(as(sup))
      .send({ provider: 'apinex', ids: [b.id, a.id] })
      .expect(201);
    expect((await db.aiAccount.findUniqueOrThrow({ where: { id: b.id } })).priority).toBe(1);
  });

  it('never hands out a paused, disabled or refused account', async () => {
    const [a, b, c] = await three();
    await db.aiAccount.update({
      where: { id: a.id },
      data: { pausedUntil: new Date(Date.now() + 3_600_000) },
    });
    await db.aiAccount.update({ where: { id: b.id }, data: { enabled: false } });
    await db.aiAccount.update({ where: { id: c.id }, data: { health: 'invalid' } });
    expect(await service.select({ provider: 'apinex', tier: 'paid', cents: 1 })).toBe('exhausted');
  });
});

describe('worker socket', () => {
  let server: Server;
  let socketPath: string;
  const call = (method: string, url: string, body?: string) =>
    new Promise<{ status: number; account: string | undefined; text: string }>(
      (resolve, reject) => {
        const req = httpRequest({ socketPath, method, path: url }, (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (c: string) => (text += c));
          res.on('end', () => {
            const account = res.headers['x-account-id'];
            resolve({
              status: res.statusCode ?? 0,
              account: typeof account === 'string' ? account : undefined,
              text,
            });
          });
        });
        req.on('error', reject);
        req.end(body);
      },
    );

  beforeAll(async () => {
    socketPath = path.join(mkdtempSync(path.join(tmpdir(), 'ai-sock-')), 's.sock');
    const socket = t.app.get(AiKeySocket);
    server = createServer((req, res) => void socket.handle(req, res));
    await new Promise<void>((r) => server.listen(socketPath, r));
  });
  afterAll(() => {
    server.close();
  });

  it('serves the key with the account id, 404 without accounts, and records reports', async () => {
    expect((await call('GET', '/select?cents=5')).status).toBe(404);
    wallets.set(KEY_B, { balance: 7 });
    const b = await add('b', KEY_B);
    const got = await call('GET', '/select?provider=apinex&tier=paid&cents=5');
    expect(got).toEqual({ status: 200, account: b.id, text: KEY_B });
    // The pre-ADR worker asked with cents only: same answer.
    expect((await call('GET', '/select?cents=5')).text).toBe(KEY_B);
    expect((await call('GET', `/select?cents=5&exclude=${b.id}`)).status).toBe(402);
    expect((await call('GET', '/select?cents=abc')).status).toBe(400);
    const rep = await call('POST', '/report', JSON.stringify({ accountId: b.id, outcome: 'rate' }));
    expect(rep.status).toBe(204);
    const row = await db.aiAccount.findUniqueOrThrow({ where: { id: b.id } });
    expect(row.cooldownReason).toBe('rate');
    expect((await call('POST', '/report', '{"accountId":1}')).status).toBe(400);
  });
});
