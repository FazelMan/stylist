// Critical test — M4.5 (ADR 0040), CLAUDE.md rule 3 (tenant isolation): a shop's forecast, size
// curves and sustainability report are built from its own sales, returns and interest only.
// Another shop's products never appear in them, even when that shop sells far more of the same
// category; and no member of one shop reads another shop's supply reports.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let n = 0;
const DAY = 24 * 3600 * 1000;

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

async function shop() {
  const { userId, token } = await api.login(`+98935${String(6_000_000 + ++n).slice(-7)}`);
  const res = await fetch(`${api.baseUrl}/v1/shops`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      name: 'تولیدی آزمون',
      slug: `crit-sup-${String(n)}-${String(Date.now())}`,
    }),
  });
  expect(res.status).toBe(201);
  const { id: shopId } = (await res.json()) as { id: string };
  return { userId, token, shopId };
}

/** `weeks` weeks of delivered sales of one product, with a «too small» return each week. */
async function sales(
  s: { userId: string; shopId: string },
  title: string,
  perWeek: number,
  weeks: number,
) {
  const product = await db.product.create({
    data: { shopId: s.shopId, title, categoryId: 'bottom.trousers', gender: 'FEMALE' },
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
  for (let w = 0; w < weeks; w++) {
    const order = await db.order.create({
      data: {
        shopId: s.shopId,
        userId: s.userId,
        code: `S${String(n)}${String(w).padStart(3, '0')}${String(Date.now()).slice(-7)}`,
        status: 'DELIVERED',
        paymentMethod: 'ARRANGE',
        itemsRial: 18_500_000n * BigInt(perWeek),
        totalRial: 18_500_000n * BigInt(perWeek),
        recipientName: 'آزمون',
        phone: '+989121112233',
        province: 'تهران',
        city: 'تهران',
        address: 'خیابان آزادی',
        postalCode: '1234567890',
        createdAt: new Date(Date.now() - (7 * w + 2) * DAY),
      },
    });
    const item = await db.orderItem.create({
      data: {
        orderId: order.id,
        shopId: s.shopId,
        productId: product.id,
        variantId: variant.id,
        title,
        colorName: 'مشکی',
        size: '38',
        unitPriceRial: 18_500_000n,
        quantity: perWeek,
      },
    });
    await db.returnEvent.create({
      data: {
        shopId: s.shopId,
        productId: product.id,
        orderItemId: item.id,
        size: '38',
        reason: 'SMALL',
        source: 'PANEL',
        quantity: 1,
      },
    });
  }
  return product.id;
}

const get = (token: string, path: string) =>
  fetch(`${api.baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } });

describe('supply reports stay inside their shop (M4.5, rule 3)', () => {
  it("one shop's forecast and size curves never include another shop's products", async () => {
    const a = await shop();
    const b = await shop();
    const mine = await sales(a, 'شلوار پارچه‌ای الف', 2, 6);
    const theirs = await sales(b, 'شلوار جین ب', 9, 12);

    const forecast = await get(a.token, `/v1/shops/${a.shopId}/supply/forecast`);
    expect(forecast.status).toBe(200);
    const f = (await forecast.json()) as { products: { productId: string; history: number[] }[] };
    expect(f.products.map((p) => p.productId)).toEqual([mine]);
    // Shop B's 9 a week did not leak into A's history either.
    expect(Math.max(...(f.products[0]?.history ?? [0]))).toBeLessThanOrEqual(2);

    const curves = await get(a.token, `/v1/shops/${a.shopId}/supply/size-curves?run=100`);
    expect(curves.status).toBe(200);
    const body = JSON.stringify(await curves.json());
    expect(body).not.toContain(theirs);
    expect(body).not.toContain('شلوار جین ب');

    const theirForecast = (await (
      await get(b.token, `/v1/shops/${b.shopId}/supply/forecast`)
    ).json()) as { products: { productId: string }[] };
    expect(theirForecast.products.map((p) => p.productId)).toEqual([theirs]);
  });

  it("no member of one shop reads another shop's supply reports", async () => {
    const a = await shop();
    const b = await shop();
    for (const path of ['forecast', 'size-curves', 'sustainability']) {
      const res = await get(a.token, `/v1/shops/${b.shopId}/supply/${path}`);
      expect([403, 404]).toContain(res.status);
    }
  });
});
