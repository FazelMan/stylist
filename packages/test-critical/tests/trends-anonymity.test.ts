// Critical test — M3.6 (ADR 0034): the trend index is «فقط داده تجمیعی و ناشناس».
// - a key with events from fewer than minShops shops is never shown, however many events it has;
// - a key with fewer than minEvents events is never shown;
// - a key one shop holds more than maxShopShare of is never shown, however many shops it has;
// - only delivered try-ons count, and try-ons obey the same shop thresholds;
// - a report or dashboard never carries a shop id, a product id, a seller's free-text color or a
//   query text;
// - the dashboard is refused to a shop without a dashboard plan or contract.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
const DAY = '2024-06-10'; // ۲۱ خرداد ۱۴۰۳, season 1403-1; no other test writes it
const AT = new Date('2024-06-10T12:00:00+03:30');
const VISIBLE = 'crit.trend.dress';
const DOMINATED = 'crit.trend.dominated'; // 3 shops, but one holds 100 of 102 clicks
const TRYON_PAIR = 'crit.trend.tryonpair'; // 40 delivered try-ons from only 2 shops
const ids: string[] = [];

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  await db.setting.upsert({
    where: { key: 'trends.config' },
    update: {
      value: {
        minEvents: 10,
        minShops: 3,
        maxShopShare: 0.5,
        weights: { SEARCH: 0.4, TRYON: 0.3, CLICK: 0.3 },
        dashboardPlans: ['PRO'],
        dashboardShopIds: [],
      },
    },
    create: {
      key: 'trends.config',
      value: {
        minEvents: 10,
        minShops: 3,
        maxShopShare: 0.5,
        weights: { SEARCH: 0.4, TRYON: 0.3, CLICK: 0.3 },
        dashboardPlans: ['PRO'],
        dashboardShopIds: [],
      },
    },
  });
  // Seven categories: one seen in 3 shops, six seen in 1 or 2 shops with 10 to 400 clicks each.
  const small = Array.from({ length: 6 }, (_, i) => ({
    id: `crit.trend.small${String(i)}`,
    shops: (i % 2) + 1,
    clicks: [10, 50, 400, 25, 99, 300][i] ?? 10,
  }));
  const cats = [{ id: VISIBLE, shops: 3, clicks: 4 }, ...small];
  for (const c of [...cats, { id: DOMINATED }, { id: TRYON_PAIR }]) {
    await db.category.upsert({
      where: { id: c.id },
      update: {},
      create: {
        id: c.id,
        nameFa: c.id,
        garmentKind: 'TOP',
        consumerTryOnAllowed: true,
        measurementKeys: [],
      },
    });
  }
  const shops = await Promise.all(
    [0, 1, 2].map((i) =>
      db.shop.create({
        data: { slug: `crit-trend-${String(i)}-${String(Date.now())}`, name: 'روند' },
      }),
    ),
  );
  ids.push(...shops.map((s) => s.id));
  for (const c of cats) {
    for (const shop of shops.slice(0, c.shops)) {
      const p = await db.product.create({
        data: {
          shopId: shop.id,
          title: 'پیراهن',
          categoryId: c.id,
          gender: 'FEMALE',
          status: 'ACTIVE',
        },
      });
      ids.push(p.id);
      const v = await db.variant.create({
        data: {
          productId: p.id,
          shopId: shop.id,
          colorName: 'سبز یشمی خانم رضایی',
          size: 'M',
          priceRial: 9_000_000n,
        },
      });
      await db.orderIntent.createMany({
        data: Array.from({ length: c.clicks }, () => ({
          shopId: shop.id,
          productId: p.id,
          variantId: v.id,
          channel: 'TELEGRAM' as const,
          createdAt: AT,
        })),
      });
    }
  }
  // One shop holds almost all of a category seen in three shops.
  for (const [i, shop] of shops.entries()) {
    const p = await db.product.create({
      data: {
        shopId: shop.id,
        title: 'کت',
        categoryId: DOMINATED,
        gender: 'MALE',
        status: 'ACTIVE',
      },
    });
    ids.push(p.id);
    await db.orderIntent.createMany({
      data: Array.from({ length: i === 0 ? 100 : 1 }, () => ({
        shopId: shop.id,
        productId: p.id,
        channel: 'TELEGRAM' as const,
        createdAt: AT,
      })),
    });
  }
  // Try-ons: 20 delivered in each of two shops (hidden), and failed ones in the third (not counted).
  for (const [i, shop] of shops.entries()) {
    await db.job.createMany({
      data: Array.from({ length: 20 }, () => ({
        shopId: shop.id,
        type: 'CONSUMER_TRYON' as const,
        status: i < 2 ? ('SUCCEEDED' as const) : ('FAILED' as const),
        input: { refs: [], structured: { category: TRYON_PAIR } },
        costCredits: 0,
        createdAt: AT,
      })),
    });
  }
  await db.searchLog.createMany({
    data: Array.from({ length: 9 }, () => ({
      at: AT,
      query: 'پیراهن سبز برای عروسی خواهرم',
      filters: { text: 'پیراهن', category: 'crit.trend.small0', color: 'سبز' },
      resultCount: 2,
      tookMs: 10,
    })),
  });
  await api.trends.aggregate(DAY);
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('trend index anonymity', () => {
  it('shows only keys from ≥ minShops shops and ≥ minEvents events', async () => {
    const report = await api.trends.buildReport('1403-1');
    const keys = report.rows.map((r) => r.key);
    expect(keys).toContain(VISIBLE);
    // 1 or 2 shops: hidden whatever the count; 9 searches < 10: hidden too.
    expect(keys.filter((k) => k.startsWith('crit.trend.small'))).toEqual([]);
    // Three shops, but one holds 100 of 102 events: hidden.
    expect(keys).not.toContain(DOMINATED);
    // Two shops of delivered try-ons: hidden; the failed ones of a third shop do not count.
    expect(keys).not.toContain(TRYON_PAIR);
    const tryon = await db.trendDaily.findFirst({
      where: { day: new Date(`${DAY}T00:00:00Z`), signal: 'TRYON', key: TRYON_PAIR },
    });
    expect(tryon).toMatchObject({ count: 40, shops: 2 });
    // Colors are stored only under canonical names (the free text «سبز یشمی خانم رضایی» counts as
    // «سبز»); and «سبز» itself is hidden: the first shop holds most of its clicks.
    const colors = await db.trendDaily.findMany({
      where: { day: new Date(`${DAY}T00:00:00Z`), dimension: 'COLOR', signal: 'CLICK' },
    });
    const green = colors.find((c) => c.key === 'سبز');
    expect(green?.shops).toBe(3);
    expect((green?.top ?? 0) * 2).toBeGreaterThan(green?.count ?? 0);
    expect(colors.some((c) => c.key.includes('رضایی'))).toBe(false);
    expect(report.rows.filter((r) => r.dimension === 'COLOR')).toEqual([]);
  });

  it('carries no shop or product id, no free-text color and no query text', async () => {
    const json = JSON.stringify(await api.trends.buildReport('1403-1'));
    for (const id of ids) expect(json).not.toContain(id);
    expect(json).not.toContain('رضایی');
    expect(json).not.toContain('عروسی');
    const stored = await db.trendDaily.findMany({ where: { day: new Date(`${DAY}T00:00:00Z`) } });
    const columns = Object.keys(stored[0] ?? {}).sort();
    expect(columns).toEqual(['count', 'day', 'dimension', 'key', 'shops', 'signal', 'top']);
    for (const id of ids) expect(JSON.stringify(stored)).not.toContain(id);
  });

  it('the dashboard is refused without a dashboard plan or contract', async () => {
    const owner = await api.login('+989350001122');
    const created = await fetch(`${api.baseUrl}/v1/shops`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ name: 'برند', slug: `crit-trend-brand-${String(Date.now())}` }),
    });
    const { id } = (await created.json()) as { id: string };
    const res = await fetch(`${api.baseUrl}/v1/shops/${id}/trends?from=2024-06-01&to=2024-06-30`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'TRENDS_PLAN_REQUIRED',
    );
  });
});
