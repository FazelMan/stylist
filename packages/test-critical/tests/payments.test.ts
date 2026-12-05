// Critical test — docs/05 §2.6 and the phase-1 error table ("پرداخت ناموفق یا بازگشت کاربر"):
// a forged, failed or repeated payment callback never adds credit. FakeGateway (decision Q117).
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { ledgerTotals } from './helpers/credits.js';

let api: TestApi;
let db: PrismaClient;
let owner: { userId: string; token: string };
let shopId: string;

async function startPayment(
  body: Record<string, unknown>,
  path = `/v1/shops/${shopId}/payments`,
  token = owner.token,
): Promise<{ status: number; authority: string; redirectUrl: string }> {
  const res = await fetch(`${api.baseUrl}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { redirectUrl?: string };
  const redirectUrl = json.redirectUrl ?? '';
  const authority = /\/pay\/fake\/([^/?#]+)/.exec(redirectUrl)?.[1] ?? '';
  return { status: res.status, authority, redirectUrl };
}

const callback = (query: string) =>
  fetch(`${api.baseUrl}/v1/payments/callback/fake?${query}`, { redirect: 'manual' });

async function payFake(authority: string, result: 'OK' | 'NOK'): Promise<string> {
  const res = await fetch(`${api.baseUrl}/v1/payments/fake/${authority}/complete`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ result }),
  });
  return ((await res.json()) as { callbackUrl: string }).callbackUrl;
}

async function balance(): Promise<number> {
  return (await db.creditAccount.findFirst({ where: { shopId } }))?.balance ?? 0;
}

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  await db.setting.upsert({
    where: { key: 'credits.packages' },
    create: {
      key: 'credits.packages',
      value: [{ id: 'p50', credits: 50, priceRial: '4900000' }],
    },
    update: { value: [{ id: 'p50', credits: 50, priceRial: '4900000' }] },
  });
  api.settings.invalidate();
  owner = await api.login('+989120000920');
  const res = await fetch(`${api.baseUrl}/v1/shops`, {
    method: 'POST',
    headers: { authorization: `Bearer ${owner.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'pay shop', slug: 'pay-shop' }),
  });
  shopId = ((await res.json()) as { id: string }).id;
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('payment callbacks', () => {
  it('a paid package adds its credits once, even when the callback repeats', async () => {
    const before = await balance();
    const { authority, status } = await startPayment({ packageId: 'p50' });
    expect(status).toBe(201);
    const url = new URL(await payFake(authority, 'OK'));
    const responses = await Promise.all([
      callback(url.search.slice(1)),
      callback(url.search.slice(1)),
    ]);
    for (const r of responses) {
      expect(r.status).toBe(302);
      expect(r.headers.get('location')).toMatch(/\/dashboard\/credits\?payment=/);
    }
    await callback(url.search.slice(1));
    expect(await balance()).toBe(before + 50);
    const payment = await db.payment.findFirstOrThrow({ where: { authority } });
    expect(payment.status).toBe('PAID');
    expect(await db.creditLot.count({ where: { paymentId: payment.id } })).toBe(1);
    expect(await ledgerTotals(db, { shopId })).toMatchObject({ balance: before + 50 });
  });

  it('a forged callback (Status=OK without paying) adds nothing and fails the payment', async () => {
    const before = await balance();
    const { authority } = await startPayment({ packageId: 'p50' });
    const res = await callback(`Authority=${authority}&Status=OK`);
    expect(res.headers.get('location')).toMatch(/status=failed/);
    expect(await balance()).toBe(before);
    expect((await db.payment.findFirstOrThrow({ where: { authority } })).status).toBe('FAILED');
  });

  it('an unknown authority or a canceled payment adds nothing', async () => {
    const before = await balance();
    expect((await callback('Authority=does-not-exist&Status=OK')).status).toBe(302);
    const { authority } = await startPayment({ packageId: 'p50' });
    await callback(new URL(await payFake(authority, 'NOK')).search.slice(1));
    expect(await balance()).toBe(before);
    expect((await db.payment.findFirstOrThrow({ where: { authority } })).status).toBe('FAILED');
  });

  it('a failed payment cannot be turned into a paid one by a later callback', async () => {
    const before = await balance();
    const { authority } = await startPayment({ packageId: 'p50' });
    await callback(`Authority=${authority}&Status=NOK`);
    await payFake(authority, 'OK');
    await callback(`Authority=${authority}&Status=OK`);
    expect(await balance()).toBe(before);
  });

  it('only the shop OWNER can buy (decision Q122); unknown package is refused', async () => {
    const editor = await api.login('+989120000921');
    await db.shopMember.create({ data: { shopId, userId: editor.userId, role: 'EDITOR' } });
    expect((await startPayment({ packageId: 'p50' }, undefined, editor.token)).status).toBe(403);
    expect((await startPayment({ packageId: 'nope' })).status).toBe(400);
  });

  it('a user buys a package for their own wallet', async () => {
    const buyer = await api.login('+989120000922');
    const { authority } = await startPayment({ packageId: 'p50' }, '/v1/me/payments', buyer.token);
    const res = await callback(new URL(await payFake(authority, 'OK')).search.slice(1));
    expect(res.headers.get('location')).toMatch(/\/account\/credits\?payment=/);
    expect(
      (await db.creditAccount.findFirstOrThrow({ where: { userId: buyer.userId } })).balance,
    ).toBe(50);
  });
});
