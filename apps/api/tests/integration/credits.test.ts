// M1.6 integration: wallet endpoints, the credits.changed SSE stream (pg_notify), the plan list,
// a plan purchase through the fake gateway (subscription + discount), and the scheduled expiry
// and reconciliation jobs.
import type { CreditSummary, CreditsChanged } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { CreditsScheduler } from '../../src/modules/billing/credits.scheduler';
import { BillingService } from '../../src/modules/billing/billing.service';
import { CreditsService } from '../../src/modules/credits';
import { JobsService } from '../../src/modules/jobs';
import { PrismaService } from '../../src/infra/prisma.service';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let baseUrl: string;
let phone = 9_400_000;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

async function seller(slug: string) {
  phone += 1;
  const owner = await t.login(`+98912${phone}`);
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  return { ...owner, shopId: (res.body as { id: string }).id };
}

const grant = (owner: { shopId: string } | { userId: string }, amount: number, expiresAt?: Date) =>
  t.app.get(CreditsService).adminGrant({
    owner,
    direction: 'GRANT',
    amount,
    reasonCode: 'TEST',
    reasonText: 'integration',
    idempotencyKey: `it-${Math.random()}`,
    actorUserId: 'it',
    expiresAt,
  });

beforeAll(async () => {
  t = await startApp({ JOBS_LISTENER: 'true' });
  await t.app.listen(0, '127.0.0.1');
  baseUrl = (await t.app.getUrl()).replace('[::1]', '127.0.0.1');
  db = createPrismaClient(inject('databaseUrl'));
});

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('wallet endpoints', () => {
  it('a new shop shows the welcome credit; members read, the user wallet is separate', async () => {
    const s = await seller('m16-wallet');
    const summary = await http()
      .get(`/v1/shops/${s.shopId}/credits`)
      .set(bearer(s.token))
      .expect(200);
    expect(summary.body as CreditSummary).toMatchObject({
      ownerType: 'SHOP',
      balance: 30,
      reserved: 0,
      available: 30,
      lowBalanceAt: 20,
      plan: null,
    });
    const ledger = await http()
      .get(`/v1/shops/${s.shopId}/credits/ledger`)
      .set(bearer(s.token))
      .expect(200);
    expect((ledger.body as { items: { kind: string }[] }).items.map((i) => i.kind)).toEqual([
      'AUTO_GRANT',
    ]);
    const me = await http().get('/v1/me/credits').set(bearer(s.token)).expect(200);
    expect(me.body as CreditSummary).toMatchObject({ ownerType: 'USER', balance: 0 });
    const stranger = await t.login('+989129999001');
    await http().get(`/v1/shops/${s.shopId}/credits`).set(bearer(stranger.token)).expect(404);
  });

  it('GET /v1/plans lists plans and packages without login', async () => {
    const res = await http().get('/v1/plans').expect(200);
    const body = res.body as { plans: { code: string }[]; packages: { id: string }[] };
    expect(body.plans.map((p) => p.code)).toEqual(['FREE', 'STARTER', 'PRO']);
    expect(body.packages.map((p) => p.id)).toEqual(['p50', 'p200', 'p500']);
  });
});

describe('plan purchase (decision Q123)', () => {
  it('a paid plan adds its monthly credits and its discount applies', async () => {
    const s = await seller('m16-plan');
    const start = await http()
      .post(`/v1/shops/${s.shopId}/payments`)
      .set(bearer(s.token))
      .send({ planCode: 'PRO' })
      .expect(201);
    const authority = /\/pay\/fake\/([^/?#]+)/.exec(
      (start.body as { redirectUrl: string }).redirectUrl,
    )?.[1];
    const done = await http()
      .post(`/v1/payments/fake/${authority}/complete`)
      .send({ result: 'OK' })
      .expect(200);
    const back = new URL((done.body as { callbackUrl: string }).callbackUrl);
    const cb = await http().get(`/v1/payments/callback/fake${back.search}`).expect(302);
    expect(cb.headers.location).toMatch(/\/dashboard\/credits\?payment=.+&status=paid/);
    const summary = await http()
      .get(`/v1/shops/${s.shopId}/credits`)
      .set(bearer(s.token))
      .expect(200);
    expect(summary.body as CreditSummary).toMatchObject({
      balance: 30 + 400,
      plan: { code: 'PRO', discountPct: 10 },
    });
  });
});

describe('credits.changed SSE (decision Q121)', () => {
  it('sends the current wallets first, then each change', async () => {
    const s = await seller('m16-sse');
    const controller = new AbortController();
    const res = await fetch(`${baseUrl}/v1/credits/stream`, {
      headers: bearer(s.token),
      signal: controller.signal,
    });
    expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
    if (!res.body) throw new Error('no stream body');
    const reader: ReadableStreamDefaultReader<Uint8Array> = res.body.getReader();
    const decoder = new TextDecoder();
    const events: CreditsChanged[] = [];
    let buffer = '';
    const readUntil = async (predicate: () => boolean) => {
      const deadline = Date.now() + 10_000;
      while (!predicate() && Date.now() < deadline) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';
        for (const part of parts) {
          const data = /^data: (.*)$/m.exec(part)?.[1];
          if (part.startsWith('event: credits.changed') && data) {
            events.push(JSON.parse(data) as CreditsChanged);
          }
        }
      }
    };
    await readUntil(() => events.some((e) => e.shopId === s.shopId));
    expect(events.find((e) => e.shopId === s.shopId)).toMatchObject({ balance: 30 });
    expect(events.some((e) => e.ownerType === 'USER')).toBe(true);
    await grant({ shopId: s.shopId }, 12);
    await readUntil(() => events.some((e) => e.shopId === s.shopId && e.balance === 42));
    expect(events.at(-1)).toMatchObject({ shopId: s.shopId, balance: 42, available: 42 });
    controller.abort();
  });
});

describe('scheduled jobs (decisions Q115, Q118, Q119)', () => {
  it('expiry removes expired credit; reconciliation finds no mismatch', async () => {
    const s = await seller('m16-expire');
    const lot = await grant({ shopId: s.shopId }, 9, new Date(Date.now() + 1000));
    await db.creditLot.update({
      where: { id: lot.lotId ?? '' },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const scheduler = t.app.get(CreditsScheduler);
    await scheduler.expire();
    const wallet = await db.creditAccount.findFirstOrThrow({ where: { shopId: s.shopId } });
    expect(wallet.balance).toBe(30);
    expect(await db.creditLedger.count({ where: { accountId: wallet.id, kind: 'EXPIRE' } })).toBe(
      1,
    );
    expect(await t.app.get(CreditsService).reconcile()).toEqual([]);
    await scheduler.reconcile();
    expect(await db.auditLog.count({ where: { action: 'CREDITS_RECONCILE_MISMATCH' } })).toBe(0);
  });

  it('settles a finished job whose reservation the listener missed', async () => {
    const s = await seller('m16-stale');
    const { id } = await t.app.get(PrismaService).forShop(s.shopId, (tx) =>
      t.app.get(JobsService).createAiJob(tx, s.shopId, {
        type: 'STUDIO_DRESS',
        input: {
          refs: [{ mediaId: 'm-stale', role: 'GARMENT' }],
          structured: { category: 'women.tops.shirts', lengthClass: 'HIP', fit: 'REGULAR' },
        },
      }),
    );
    // Finish the job with triggers off, as if the API (and its listener) had been down.
    await db.$transaction([
      db.$executeRaw`SET LOCAL session_replication_role = replica`,
      db.$executeRaw`UPDATE jobs SET status = 'SUCCEEDED', "finishedAt" = now() WHERE id = ${id}`,
    ]);
    const kinds = async () =>
      (await db.creditLedger.findMany({ where: { jobId: id }, orderBy: { createdAt: 'asc' } })).map(
        (r) => r.kind,
      );
    expect(await kinds()).toEqual(['RESERVE']);
    expect(
      await t.app.get(JobsService).settleStaleReservations(new Date(Date.now() + 60_000)),
    ).toBeGreaterThanOrEqual(1);
    expect(await kinds()).toEqual(['RESERVE', 'CAPTURE']);
    expect(await t.app.get(CreditsService).reconcile()).toEqual([]);
  });

  it('a subscription past its end becomes EXPIRED', async () => {
    const s = await seller('m16-subexp');
    const accountId = await t.app.get(CreditsService).accountFor({ shopId: s.shopId });
    const sub = await db.subscription.create({
      data: {
        accountId,
        planCode: 'STARTER',
        startsAt: new Date(Date.now() - 31 * 86_400_000),
        endsAt: new Date(Date.now() - 86_400_000),
        status: 'ACTIVE',
      },
    });
    expect(await t.app.get(BillingService).expireSubscriptions()).toBeGreaterThanOrEqual(1);
    expect((await db.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe(
      'EXPIRED',
    );
  });

  it('credit expiring within 7 days is noticed once per wallet and day', async () => {
    const s = await seller('m16-expiring');
    await grant({ shopId: s.shopId }, 5, new Date(Date.now() + 3 * 86_400_000));
    const scheduler = t.app.get(CreditsScheduler);
    await scheduler.expire();
    await scheduler.expire();
    const wallet = await db.creditAccount.findFirstOrThrow({ where: { shopId: s.shopId } });
    expect(
      await db.auditLog.count({ where: { action: 'CREDITS_EXPIRING', targetId: wallet.id } }),
    ).toBe(1);
  });
});
it('a buyer package credits their own account once across payment and callback retries', async () => {
  const { token } = await t.login('+989380090014');
  const buy = () =>
    http()
      .post('/v1/me/payments')
      .set(bearer(token))
      .set('Idempotency-Key', 'buyer-payment')
      .send({ packageId: 'p50' });
  const opened = await buy().expect(201);
  expect((await buy()).body).toEqual(opened.body);
  const authority =
    new URL((opened.body as { redirectUrl: string }).redirectUrl).pathname.split('/').pop() ?? '';
  const done = await http()
    .post('/v1/payments/fake/' + authority + '/complete')
    .send({ result: 'OK' })
    .expect(200);
  const cb = new URL((done.body as { callbackUrl: string }).callbackUrl);
  await Promise.all(
    [1, 2].map(() =>
      http()
        .get(cb.pathname + cb.search)
        .expect(302),
    ),
  );
  expect((await http().get('/v1/me/credits').set(bearer(token))).body).toMatchObject({
    balance: 50,
    reserved: 0,
  });
  const credits = t.app.get(CreditsService);
  const payment = await db.payment.findUniqueOrThrow({ where: { authority } });
  const account = await db.creditAccount.findUniqueOrThrow({ where: { id: payment.accountId } });
  if (!account.userId) throw new Error('expected a user wallet');
  const owner = { userId: account.userId };
  await grant(owner, 3);
  await credits.adminGrant({
    owner,
    direction: 'GRANT',
    amount: 5,
    reasonCode: 'PROMO',
    reasonText: 'launch',
    idempotencyKey: 'live-grant',
    actorUserId: 'it',
  });
  credits.useSimulatedCredits(false);
  try {
    expect(await credits.find(owner)).toMatchObject({ balance: 5 });
    expect(await credits.summary(account.id)).toMatchObject({
      available: 5,
      lots: [{ remaining: 5 }],
    });
    const prisma = t.app.get(PrismaService);
    await expect(
      prisma.client.$transaction((tx) => credits.reserve(tx, account.id, 6, 'blocked-demo')),
    ).rejects.toMatchObject({ code: 'CREDITS_INSUFFICIENT' });
    await prisma.client.$transaction((tx) => credits.reserve(tx, account.id, 4, 'live-only'));
    await credits.capture('live-only');
    expect((await credits.get(account.id)).balance).toBe(1);
    expect(
      (await db.creditLot.findUniqueOrThrow({ where: { paymentId: payment.id } })).remaining,
    ).toBe(50);
  } finally {
    credits.useSimulatedCredits(true);
  }
  expect((await credits.get(account.id)).balance).toBe(54);
});
