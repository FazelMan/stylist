// docs/phases/phase-2-discovery.md M2.8 (ADR 0027): the seller's dashboard against real
// Postgres. Fixture rows for two shops (views, order clicks, try-ons, products, searches); the
// numbers of one shop never include the other's, and a single zero-result search is not shown.
import type { Insights } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98936${String(7_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const HOUR = 3_600_000;

async function newSeller(slug: string) {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  return { token: owner.token, shopId: (res.body as { id: string }).id };
}

async function product(
  shopId: string,
  title: string,
  opts: { measured?: boolean; ab?: boolean } = {},
) {
  const p = await db.product.create({
    data: { shopId, title, categoryId: 'top.shirt', gender: 'FEMALE', status: 'ACTIVE' },
  });
  if (opts.measured) {
    await db.garmentMeasurement.create({
      data: {
        shopId,
        productId: p.id,
        size: 'M',
        key: 'length',
        valueCm: 70,
        source: 'MERCHANT_MEASURED',
        confidence: 1,
      },
    });
  }
  if (opts.ab) {
    for (const ai of [false, true]) {
      await db.media.create({
        data: {
          shopId,
          productId: p.id,
          kind: ai ? 'GENERATED' : 'ORIGINAL',
          status: 'PUBLISHED',
          storageKey: `fixture/${p.id}/${String(ai)}`,
          width: 1200,
          height: 1600,
          bytes: 1000,
          sha256: `${p.id}${String(ai)}`,
          aiGenerated: ai,
        },
      });
    }
  }
  return p.id;
}

const event = (shopId: string, name: string, props: object, ago = HOUR) =>
  db.analyticsEvent.create({
    data: {
      shopId,
      name,
      props,
      sessionId: 'fixture-session-0001',
      createdAt: new Date(Date.now() - ago),
    },
  });

const intent = (
  shopId: string,
  productId: string,
  channel: 'WHATSAPP' | 'TELEGRAM',
  extra: object = {},
) => db.orderIntent.create({ data: { shopId, productId, channel, ...extra } });

const tryon = (shopId: string, delivered: boolean) =>
  db.job.create({
    data: {
      shopId,
      type: 'CONSUMER_TRYON',
      status: delivered ? 'SUCCEEDED' : 'FAILED',
      input: {},
      costCredits: 2,
      outputKeys: [],
      deliveredAt: delivered ? new Date(Date.now() - HOUR) : null,
    },
  });

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('M2.8 seller insights', () => {
  it("counts the shop's own views, try-ons, order clicks, gaps and searches only", async () => {
    const a = await newSeller('ins-shop-a');
    const b = await newSeller('ins-shop-b');
    const p1 = await product(a.shopId, 'پیراهن کتان راه‌راه', { measured: true, ab: true });
    const p2 = await product(a.shopId, 'شومیز حریر');
    const pb = await product(b.shopId, 'پیراهن دیگری');

    await event(a.shopId, 'storefront.shop_view', {});
    await event(a.shopId, 'storefront.product_view', { productId: p1, arm: 'AI_FIRST' });
    await event(a.shopId, 'storefront.product_view', { productId: p1, arm: 'ORIGINAL_FIRST' });
    await event(a.shopId, 'storefront.product_view', { productId: p2 });
    await event(a.shopId, 'storefront.product_view', { productId: p2 }, 40 * 86_400_000); // outside 30 days
    await event(b.shopId, 'storefront.product_view', { productId: pb });
    await event(b.shopId, 'storefront.shop_view', {});

    await intent(a.shopId, p1, 'WHATSAPP', { afterTryOn: true, imageArm: 'AI_FIRST' });
    await intent(a.shopId, p1, 'WHATSAPP');
    await intent(a.shopId, p2, 'TELEGRAM');
    await intent(b.shopId, pb, 'TELEGRAM', { afterTryOn: true });

    await tryon(a.shopId, true);
    await tryon(a.shopId, true);
    await tryon(a.shopId, false);
    await tryon(b.shopId, true);

    for (const q of [
      'شومیز ساتن آبی',
      'شومیز ساتن آبی',
      'پیراهن لینن سبز',
      'پیراهن لینن سبز',
      'پیراهن لینن سبز',
    ]) {
      await db.searchLog.create({ data: { query: q, filters: {}, resultCount: 0, tookMs: 3 } });
    }
    // One person's single search is never shown; a search with results is not a gap.
    await db.searchLog.create({
      data: { query: 'پیراهن تک', filters: {}, resultCount: 0, tookMs: 3 },
    });
    await db.searchLog.create({
      data: { query: 'پیراهن مردانه', filters: {}, resultCount: 4, tookMs: 3 },
    });
    await db.searchLog.create({
      data: { query: 'پیراهن مردانه', filters: {}, resultCount: 4, tookMs: 3 },
    });
    await db.searchLog.create({
      data: { query: 'هر چیزی', filters: { category: 'top.shirt' }, resultCount: 0, tookMs: 3 },
    });
    // Answered with the closest products only: still no product with these words.
    await db.searchLog.create({
      data: {
        query: 'هر چیزی',
        filters: { category: 'top.shirt', closest: true },
        resultCount: 5,
        tookMs: 3,
      },
    });

    const res = await http()
      .get(`/v1/shops/${a.shopId}/insights?days=30`)
      .set(bearer(a.token))
      .expect(200);
    const r = res.body as Insights;
    expect(r.days).toBe(30);
    expect(r.views).toEqual({ shop: 1, product: 3 });
    expect(r.tryons).toEqual({ started: 3, delivered: 2 });
    expect(r.orderClicks.total).toBe(3);
    expect(r.orderClicks.byChannel).toEqual([
      { channel: 'WHATSAPP', count: 2 },
      { channel: 'TELEGRAM', count: 1 },
    ]);
    expect(r.tryonToOrder).toEqual({ tryons: 2, orders: 1, rate: 0.5 });
    expect(r.daily).toHaveLength(30);
    expect(r.daily.reduce((s, d) => s + d.views, 0)).toBe(4);
    expect(r.daily.reduce((s, d) => s + d.orderClicks, 0)).toBe(3);
    expect(r.missingMeasurements.count).toBe(1);
    expect(r.missingMeasurements.items.map((i) => i.id)).toEqual([p2]);
    const queries = r.zeroResultSearches.map((z) => z.query);
    expect(queries).toContain('پیراهن لینن سبز');
    expect(queries).toContain('هر چیزی');
    expect(queries).not.toContain('پیراهن تک');
    expect(queries).not.toContain('پیراهن مردانه');
    expect(r.zeroResultSearches.find((z) => z.query === 'پیراهن لینن سبز')?.count).toBe(3);
    expect(r.imageAb).toMatchObject({
      enabled: false,
      eligibleProducts: 1,
      verdict: 'NOT_ENOUGH_DATA',
    });
    expect(r.imageAb.arms).toEqual([
      { arm: 'ORIGINAL_FIRST', views: 1, orderClicks: 0, rate: 0 },
      { arm: 'AI_FIRST', views: 1, orderClicks: 1, rate: 1 },
    ]);

    const rb = (
      await http().get(`/v1/shops/${b.shopId}/insights?days=7`).set(bearer(b.token)).expect(200)
    ).body as Insights;
    expect(rb.views).toEqual({ shop: 1, product: 1 });
    expect(rb.orderClicks.total).toBe(1);
    expect(rb.tryons.delivered).toBe(1);

    // Another shop's member gets nothing; a bad period is refused.
    await http().get(`/v1/shops/${a.shopId}/insights`).set(bearer(b.token)).expect(404);
    await http().get(`/v1/shops/${a.shopId}/insights?days=12`).set(bearer(a.token)).expect(400);
  });

  it('the A/B switch is a shop setting and the order click keeps its group', async () => {
    const s = await newSeller('ins-ab');
    const shop = await http()
      .patch(`/v1/shops/${s.shopId}`)
      .set(bearer(s.token))
      .send({ imageAbTest: true })
      .expect(200);
    expect((shop.body as { imageAbTest: boolean }).imageAbTest).toBe(true);
    const r = (
      await http().get(`/v1/shops/${s.shopId}/insights?days=7`).set(bearer(s.token)).expect(200)
    ).body as Insights;
    expect(r.imageAb.enabled).toBe(true);
  });
});
