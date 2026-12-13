// docs/phases/phase-4-long-term.md M4.5 (ADR 0040): a shop's demand forecast (a range and a
// confidence, the method chosen by its own backtest), its size curve corrected by fit returns, and
// the sustainability report that claims nothing without the A/B test. Real Postgres.
import type {
  ForecastReport,
  ProductView,
  SizeCurveReport,
  SustainabilityReport,
} from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98939${String(9_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const stamp = String(Date.now()).slice(-6);
const DAY = 24 * 3600 * 1000;

let shop = { token: '', shopId: '', userId: '' };
let productId = '';
const variant: Record<string, string> = {};

/** One delivered platform order of `units` of a size, `daysAgo` days ago. */
async function sold(size: string, units: number, daysAgo: number) {
  const at = new Date(Date.now() - daysAgo * DAY);
  const order = await db.order.create({
    data: {
      shopId: shop.shopId,
      userId: shop.userId,
      code: `SP${stamp}${String(++seq).padStart(4, '0')}`.slice(0, 12),
      status: 'DELIVERED',
      paymentMethod: 'ARRANGE',
      itemsRial: 18_900_000n * BigInt(units),
      totalRial: 18_900_000n * BigInt(units),
      recipientName: 'مریم احمدی',
      phone: '+989121112233',
      province: 'اصفهان',
      city: 'اصفهان',
      address: 'خیابان چهارباغ، کوچه ششم، پلاک ۸',
      postalCode: '8134567890',
      createdAt: at,
    },
  });
  const item = await db.orderItem.create({
    data: {
      orderId: order.id,
      shopId: shop.shopId,
      productId,
      variantId: variant[size] ?? '',
      title: 'مانتو کتان بلند',
      colorName: 'مشکی',
      size,
      unitPriceRial: 18_900_000n,
      quantity: units,
    },
  });
  return item.id;
}

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: 'تولیدی پوشاک نگین', slug: `supply-${stamp}` })
    .expect(201);
  shop = { token: owner.token, shopId: (res.body as { id: string }).id, userId: owner.userId };
  const created = await http()
    .post(`/v1/shops/${shop.shopId}/products`)
    .set(bearer(shop.token))
    .send({ title: 'مانتو کتان بلند', categoryId: 'outer.manteau', gender: 'FEMALE' })
    .expect(201);
  productId = (created.body as ProductView).id;
  const put = await http()
    .put(`/v1/shops/${shop.shopId}/products/${productId}/variants`)
    .set(bearer(shop.token))
    .send({
      variants: ['S', 'M', 'L'].map((size) => ({ colorName: 'مشکی', size, priceRial: '18900000' })),
    })
    .expect(200);
  for (const v of (put.body as ProductView).variants) variant[v.size] = v.id;

  // 12 weeks of steady sales (S 1, M 3, L 2 a week) and steady storefront interest.
  for (let w = 0; w < 12; w++) {
    const days = 7 * w + 3;
    await sold('S', 1, days);
    const m = await sold('M', 3, days);
    await sold('L', 2, days);
    // Every other week one M came back «too small».
    if (w % 2 === 0) {
      await db.returnEvent.create({
        data: {
          shopId: shop.shopId,
          productId,
          size: 'M',
          reason: 'SMALL',
          quantity: 1,
          source: 'PANEL',
          orderItemId: m,
          createdAt: new Date(Date.now() - (days - 1) * DAY),
        },
      });
    }
    await db.analyticsEvent.createMany({
      data: Array.from({ length: 60 }, () => ({
        name: 'storefront.product_view',
        shopId: shop.shopId,
        props: { productId },
        createdAt: new Date(Date.now() - days * DAY),
      })),
    });
  }
}, 240_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

const get = async <T>(path: string) =>
  (await http().get(`/v1/shops/${shop.shopId}/supply/${path}`).set(bearer(shop.token)).expect(200))
    .body as T;

describe('M4.5 supply intelligence', () => {
  it('forecasts a range with a confidence, the method chosen by the shop backtest', async () => {
    const f = await get<ForecastReport>('forecast');
    expect(f).toMatchObject({ historyWeeks: 12, horizonWeeks: 4 });
    expect(f.backtest.wape).not.toBeNull();
    expect(['MODEL', 'NAIVE']).toContain(f.backtest.method);
    const p = f.products.find((x) => x.productId === productId);
    expect(p?.history.reduce((a, b) => a + b, 0)).toBe(72);
    // About 6 units a week, less the returns: the range holds 4 weeks of it.
    expect(p?.range[0]).toBeLessThanOrEqual(22);
    expect(p?.range[1]).toBeGreaterThanOrEqual(20);
    expect(p?.confidence).not.toBe('LOW');
  });

  it('moves «too small» returns of M to L in the size curve, and splits a run exactly', async () => {
    const c = await get<SizeCurveReport>('size-curves?run=120');
    const manteau = c.categories.find((x) => x.categoryId === 'outer.manteau');
    expect(manteau).toMatchObject({ soldUnits: 72, fitReturns: 6 });
    const by = Object.fromEntries((manteau?.sizes ?? []).map((s) => [s.size, s]));
    expect(by.M?.share).toBeLessThan(by.M?.soldShare ?? 0);
    expect(by.L?.share).toBeGreaterThan(by.L?.soldShare ?? 1);
    expect((manteau?.sizes ?? []).reduce((a, s) => a + s.units, 0)).toBe(120);
  });

  it('rates the curve by sold units and refuses a run outside 10 to 100,000', async () => {
    const c = await get<SizeCurveReport>('size-curves');
    // 72 sold: between 30 and 90, so MEDIUM; the default run is 100.
    const manteau = c.categories.find((x) => x.categoryId === 'outer.manteau');
    expect(manteau?.confidence).toBe('MEDIUM');
    expect((manteau?.sizes ?? []).reduce((a, s) => a + s.units, 0)).toBe(100);
    for (const run of ['5', '200000', 'many']) {
      await http()
        .get(`/v1/shops/${shop.shopId}/supply/size-curves?run=${run}`)
        .set(bearer(shop.token))
        .expect(400);
    }
  });

  it('claims no reduction without the A/B test', async () => {
    const s = await get<SustainabilityReport>('sustainability');
    expect(s).toMatchObject({ verdict: 'NO_TEST', measured: null });
  });

  it('another shop cannot read it', async () => {
    const other = await t.login(nextPhone());
    const res = await http()
      .get(`/v1/shops/${shop.shopId}/supply/forecast`)
      .set(bearer(other.token));
    expect([403, 404]).toContain(res.status);
  });
});
