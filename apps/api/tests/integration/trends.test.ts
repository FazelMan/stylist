// docs/phases/phase-3-intelligence.md M3.6 (ADR 0034): the trend index from public searches,
// try-ons and order clicks — aggregated, anonymous, above the thresholds only — the operator's
// draft and publish of a seasonal report, the public report, and the paid dashboard. Real Postgres.
import type { TrendDashboard, TrendReport } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { SettingsService } from '../../src/infra/settings.service';
import { TRENDS_CONFIG_KEY, TrendsService } from '../../src/modules/trends';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98938${String(4_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const code = (res: { body: unknown }) => (res.body as { error: { code: string } }).error.code;
const trends = () => t.app.get(TrendsService);

// A past winter day (۲۶ دی ۱۴۰۳), used by no other test: season 1403-4.
const DAY = '2025-01-15';
const AT = new Date('2025-01-15T09:00:00+03:30');
const SEASON = '1403-4';
const SEEN = 'it.trend.manteau'; // clicks from 3 shops: shown
const ONE_SHOP_PAIR = 'it.trend.scarf'; // many clicks from only 2 shops: never shown
const CONFIG = {
  minEvents: 10,
  minShops: 3,
  maxShopShare: 0.5,
  weights: { SEARCH: 0.4, TRYON: 0.3, CLICK: 0.3 },
  dashboardPlans: ['PRO'],
  dashboardShopIds: [],
};

let owner: { token: string; userId: string; shopId: string };
const shops: string[] = [];

async function seedShop(i: number): Promise<{ shopId: string; seen: string; pair: string }> {
  const shop = await db.shop.create({
    data: { slug: `it-trend-${String(i)}-${String(Date.now())}`, name: `بوتیک ${String(i)}` },
  });
  const make = async (categoryId: string, colorName: string) => {
    const p = await db.product.create({
      data: {
        shopId: shop.id,
        title: 'مانتو کتان',
        categoryId,
        gender: 'FEMALE',
        status: 'ACTIVE',
      },
    });
    const v = await db.variant.create({
      data: { productId: p.id, shopId: shop.id, colorName, size: 'M', priceRial: 25_000_000n },
    });
    return { productId: p.id, variantId: v.id };
  };
  const seen = await make(SEEN, 'سرمه ای');
  const pair = await make(ONE_SHOP_PAIR, 'رنگ مخصوص بوتیک');
  const clicks = (target: { productId: string; variantId: string }, n: number) =>
    db.orderIntent.createMany({
      data: Array.from({ length: n }, () => ({
        shopId: shop.id,
        productId: target.productId,
        variantId: target.variantId,
        channel: 'WHATSAPP' as const,
        createdAt: AT,
      })),
    });
  await clicks(seen, 5);
  if (i < 2) await clicks(pair, 40);
  // Only delivered try-ons count: a failed one is not a signal.
  await db.job.create({
    data: {
      shopId: shop.id,
      type: 'CONSUMER_TRYON',
      status: 'FAILED',
      input: { refs: [], structured: { category: SEEN } },
      costCredits: 0,
      createdAt: AT,
    },
  });
  await db.job.createMany({
    data: Array.from({ length: 4 }, () => ({
      shopId: shop.id,
      type: 'CONSUMER_TRYON' as const,
      status: 'SUCCEEDED' as const,
      input: { refs: [], structured: { category: SEEN } },
      costCredits: 0,
      createdAt: AT,
    })),
  });
  return { shopId: shop.id, seen: seen.productId, pair: pair.productId };
}

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
  for (const id of [SEEN, ONE_SHOP_PAIR]) {
    await db.category.upsert({
      where: { id },
      update: {},
      create: {
        id,
        nameFa: id === SEEN ? 'مانتو (آزمون روند)' : 'شال (آزمون روند)',
        garmentKind: 'TOP',
        consumerTryOnAllowed: true,
        measurementKeys: ['length'],
      },
    });
  }
  await t.app.get(SettingsService).set(TRENDS_CONFIG_KEY, CONFIG);
  for (let i = 0; i < 3; i += 1) shops.push((await seedShop(i)).shopId);
  await db.searchLog.createMany({
    data: [
      // Distinct query texts count; the same text repeated counts once.
      ...Array.from({ length: 30 }, () => ({
        at: AT,
        query: 'مانتو سرمه ای مدل 0',
        filters: { text: 'مانتو', category: SEEN, color: 'سرمه‌ای' },
        resultCount: 3,
        tookMs: 20,
      })),
      ...Array.from({ length: 12 }, (_, i) => ({
        at: AT,
        query: `مانتو سرمه ای مدل ${String(i)}`,
        filters: { text: 'مانتو', category: SEEN, color: 'سرمه‌ای' },
        resultCount: 3,
        tookMs: 20,
      })),
      // Below minEvents: never shown.
      ...Array.from({ length: 3 }, () => ({
        at: AT,
        query: `شال ${String(Math.random())}`,
        filters: { text: 'شال', category: ONE_SHOP_PAIR },
        resultCount: 1,
        tookMs: 20,
      })),
    ],
  });
  const login = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(login.token))
    .send({ name: 'برند تولیدی', slug: `it-trend-brand-${String(Date.now())}` })
    .expect(201);
  owner = { ...login, shopId: (res.body as { id: string }).id };
}, 120_000);

afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

describe('M3.6 trend index', () => {
  it('aggregates one day into counts and distinct shops only', async () => {
    await trends().aggregate(DAY);
    await trends().aggregate(DAY); // idempotent: the day is replaced, not added to
    const rows = await db.trendDaily.findMany({ where: { day: new Date(`${DAY}T00:00:00Z`) } });
    const find = (signal: string, dimension: string, key: string) =>
      rows.find((r) => r.signal === signal && r.dimension === dimension && r.key === key);
    expect(find('CLICK', 'CATEGORY', SEEN)).toMatchObject({ count: 15, shops: 3, top: 5 });
    expect(find('CLICK', 'COLOR', 'سرمه‌ای')).toMatchObject({ count: 15, shops: 3 });
    expect(find('CLICK', 'CATEGORY', ONE_SHOP_PAIR)).toMatchObject({ count: 80, shops: 2 });
    expect(find('TRYON', 'CATEGORY', SEEN)).toMatchObject({ count: 12, shops: 3, top: 4 });
    expect(find('SEARCH', 'CATEGORY', SEEN)).toMatchObject({ count: 12, shops: null, top: null });
    expect(find('SEARCH', 'COLOR', 'سرمه‌ای')).toMatchObject({ count: 12, shops: null });
    // A seller's free-text color never becomes a key.
    expect(rows.some((r) => r.key.includes('مخصوص'))).toBe(false);
  });

  it('the operator drafts and publishes a season; the public sees only what passed', async () => {
    await http().get(`/v1/public/trends/reports/${SEASON}`).expect(404);
    const draft = await trends().draft(SEASON, owner.userId);
    expect(draft.status).toBe('DRAFT');
    // Still not public.
    await http().get(`/v1/public/trends/reports/${SEASON}`).expect(404);
    await trends().publish(SEASON, owner.userId, 'بازبینی شد');

    const report = (await http().get(`/v1/public/trends/reports/${SEASON}`).expect(200))
      .body as TrendReport;
    expect(report).toMatchObject({ season: SEASON, status: 'PUBLISHED', from: '2024-12-21' });
    const keys = report.rows.map((r) => `${r.dimension}:${r.key}`);
    expect(keys).toContain(`CATEGORY:${SEEN}`);
    expect(keys).toContain('COLOR:سرمه‌ای');
    expect(keys).not.toContain(`CATEGORY:${ONE_SHOP_PAIR}`);
    expect(report.rows.find((r) => r.key === SEEN)?.label).toBe('مانتو (آزمون روند)');
    const json = JSON.stringify(report);
    for (const id of shops) expect(json).not.toContain(id);
    expect(json).not.toContain('مانتو سرمه ای'); // no query text

    const list = (await http().get('/v1/public/trends/reports').expect(200)).body as {
      items: { season: string }[];
    };
    expect(list.items.map((i) => i.season)).toContain(SEASON);
    // A published report never changes.
    await expect(trends().draft(SEASON, owner.userId)).rejects.toMatchObject({
      code: 'TRENDS_REPORT_PUBLISHED',
    });
    // Not even a direct write changes or removes it (database trigger).
    await expect(
      db.trendReport.update({ where: { season: SEASON }, data: { payload: {} } }),
    ).rejects.toThrow(/published/);
    await expect(db.trendReport.delete({ where: { season: SEASON } })).rejects.toThrow(/published/);
    const audit = await db.auditLog.findFirst({
      where: { action: 'TREND_REPORT_PUBLISHED', targetId: SEASON },
    });
    expect(audit?.actorUserId).toBe(owner.userId);
  });

  it('the dashboard is paid: refused without a plan or contract, then the same thresholds', async () => {
    const path = `/v1/shops/${owner.shopId}/trends`;
    const range = { from: '2025-01-01', to: '2025-01-31' };
    const refused = await http().get(path).query(range).set(bearer(owner.token)).expect(403);
    expect(code(refused)).toBe('TRENDS_PLAN_REQUIRED');

    await trends().grantDashboard(owner.shopId, true, owner.userId, 'قرارداد تولیدکننده');
    const tooLong = await http()
      .get(path)
      .query({ from: '2024-01-01', to: '2025-06-01' })
      .set(bearer(owner.token))
      .expect(400);
    expect(code(tooLong)).toBe('TRENDS_RANGE');
    const dash = (await http().get(path).query(range).set(bearer(owner.token)).expect(200))
      .body as TrendDashboard;
    expect(dash.rows.map((r) => r.key)).toContain(SEEN);
    expect(dash.rows.map((r) => r.key)).not.toContain(ONE_SHOP_PAIR);
    expect(dash.weeks[0]).toBe('2025-01-01');
    const series = dash.series.find((s) => s.key === SEEN);
    expect(series?.points.filter((p) => p !== null)).toHaveLength(1);
    expect(JSON.stringify(dash)).not.toContain(shops[0] ?? 'x');

    await trends().grantDashboard(owner.shopId, false, owner.userId, 'پایان قرارداد');
    await http().get(path).query(range).set(bearer(owner.token)).expect(403);
  });
});
