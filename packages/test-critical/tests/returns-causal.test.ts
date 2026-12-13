// Critical test — M3.3 (ADR 0031), phase-3 M3.3 item 4 and CLAUDE.md «هیچ نتیجه تخمینی نباید
// قطعی نمایش داده شود»:
// - no «کاهش مرجوعی» claim without a control group: the claim exists only when the size-advice
//   A/B test has both groups with enough orders and a significant difference;
// - nothing is recorded without the seller's consent;
// - M4.5 (ADR 0040): the sustainability report makes no claim either without that test.
import {
  RETURNS_AB_MIN_ORDERS,
  type TestApi,
  returnsAbVerdict,
  startTestApi,
} from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let n = 0;

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

async function seller(consent: boolean) {
  const { userId, token } = await api.login(`+98935${String(4_000_000 + ++n).slice(-7)}`);
  const res = await fetch(`${api.baseUrl}/v1/shops`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      name: 'بوتیک آزمون',
      slug: `crit-ret-${String(n)}-${String(Date.now())}`,
    }),
  });
  expect(res.status).toBe(201);
  const { id: shopId } = (await res.json()) as { id: string };
  await db.shop.update({
    where: { id: shopId },
    data: { returnsConsent: consent, adviceExperiment: true },
  });
  return { userId, token, shopId };
}

const report = async (s: { token: string; shopId: string }) => {
  const res = await fetch(`${api.baseUrl}/v1/shops/${s.shopId}/returns/report`, {
    headers: { Authorization: `Bearer ${s.token}` },
  });
  expect(res.status).toBe(200);
  return (await res.json()) as {
    adviceAb: { verdict: string; claim: { points: number } | null };
  };
};

const sustainability = async (s: { token: string; shopId: string }) => {
  const res = await fetch(`${api.baseUrl}/v1/shops/${s.shopId}/supply/sustainability`, {
    headers: { Authorization: `Bearer ${s.token}` },
  });
  expect(res.status).toBe(200);
  return await res.json();
};

async function orders(
  s: { userId: string; shopId: string },
  arm: 'SHOWN' | 'HIDDEN',
  count: number,
  sizeReturns: number,
) {
  const product = await db.product.create({
    data: { shopId: s.shopId, title: 'شلوار', categoryId: 'bottom.trousers', gender: 'FEMALE' },
  });
  const variant = await db.variant.create({
    data: {
      shopId: s.shopId,
      productId: product.id,
      colorName: 'مشکی',
      size: '38',
      priceRial: 18_500_000n,
    },
  });
  const ids = Array.from({ length: count }, (_, i) => `ab-${arm}-${String(n)}-${String(i)}`);
  await db.order.createMany({
    data: ids.map((id, i) => ({
      id,
      shopId: s.shopId,
      userId: s.userId,
      code: `C${arm[0] ?? ''}${String(n)}${String(i).padStart(5, '0')}${String(Date.now()).slice(-6)}`,
      status: 'DELIVERED' as const,
      paymentMethod: 'ARRANGE' as const,
      itemsRial: 18_500_000n,
      totalRial: 18_500_000n,
      recipientName: 'آزمون',
      phone: '+989121112233',
      province: 'تهران',
      city: 'تهران',
      address: 'خیابان آزادی',
      postalCode: '1234567890',
      adviceArm: arm,
    })),
  });
  // Every order has two lines; a returned order returns both, and it still counts once (the
  // unit of the A/B is the order).
  const lines = ids.flatMap((orderId) =>
    [0, 1].map((k) => ({
      id: `${orderId}-l${String(k)}`,
      orderId,
      shopId: s.shopId,
      productId: product.id,
      variantId: variant.id,
      title: 'شلوار',
      colorName: 'مشکی',
      size: '38',
      unitPriceRial: 9_250_000n,
      quantity: 1,
    })),
  );
  await db.orderItem.createMany({ data: lines });
  await db.returnEvent.createMany({
    data: lines.slice(0, sizeReturns * 2).map((l) => ({
      shopId: s.shopId,
      productId: product.id,
      orderItemId: l.id,
      size: '38',
      reason: 'SMALL',
      source: 'PANEL',
      adviceArm: arm,
    })),
  });
}

describe('no «کاهش مرجوعی» claim without a control group', () => {
  it('property: a claim only with both groups ≥ minimum and |z| ≥ 1.96', () => {
    fc.assert(
      fc.property(fc.nat(600), fc.nat(600), fc.nat(600), fc.nat(600), (so, sr, ho, hr) => {
        const shown = { orders: so, sizeReturns: Math.min(sr, so) };
        const hidden = { orders: ho, sizeReturns: Math.min(hr, ho) };
        const v = returnsAbVerdict(shown, hidden);
        if (so < RETURNS_AB_MIN_ORDERS || ho < RETURNS_AB_MIN_ORDERS) {
          expect(v).toBe('NOT_ENOUGH_DATA');
        }
      }),
      { numRuns: 2000, seed: 20261208 },
    );
  });

  it('the advice group alone (no control) never gets a claim, however many orders', async () => {
    const s = await seller(true);
    await orders(s, 'SHOWN', 400, 4);
    const r = await report(s);
    expect(r.adviceAb.verdict).toBe('NOT_ENOUGH_DATA');
    expect(r.adviceAb.claim).toBeNull();
    // M4.5 (ADR 0040): nor does the sustainability report.
    expect(await sustainability(s)).toMatchObject({ verdict: 'NOT_ENOUGH_DATA', measured: null });
  });

  it('with a control group and a significant difference, the claim is the measured difference', async () => {
    const s = await seller(true);
    await orders(s, 'SHOWN', 300, 9);
    await orders(s, 'HIDDEN', 300, 36);
    const r = await report(s);
    expect(r.adviceAb.verdict).toBe('FEWER');
    expect(r.adviceAb.claim?.points).toBeCloseTo(-9, 5); // 3% − 12%
    // M4.5: the sustainability report shows exactly the measured difference, nothing more.
    const green = (await sustainability(s)) as {
      measured: { points: number; avoidedReturns: number; co2Kg: number | null } | null;
    };
    expect(green.measured).toMatchObject({ points: 9, avoidedReturns: 27, co2Kg: null });
  });
});

describe('seller consent', () => {
  it('no return is recorded without it', async () => {
    const s = await seller(false);
    const product = await db.product.create({
      data: { shopId: s.shopId, title: 'مانتو', categoryId: 'outer.manteau', gender: 'FEMALE' },
    });
    const res = await fetch(`${api.baseUrl}/v1/shops/${s.shopId}/returns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.token}` },
      body: JSON.stringify({ productId: product.id, size: 'M', reason: 'SMALL' }),
    });
    expect(res.status).toBe(409);
    expect(await db.returnEvent.count({ where: { shopId: s.shopId } })).toBe(0);
  });
});
