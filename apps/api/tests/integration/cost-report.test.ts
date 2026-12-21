// ADR 0080: the SUPER_ADMIN cost report and the price history (dollar rate, credit value, model
// prices). Shops and SUPPORT never see a rial or dollar figure of the platform's own cost.
import type { AdminCostReport, AdminCosts, AdminPricing } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let sup: { userId: string; token: string; cookie: string };
let support: { userId: string; token: string; cookie: string };
let owner: { userId: string; token: string };
let phone = 9_720_000;
const http = () => request(t.app.getHttpServer());
const nextPhone = () => `+98912${(phone += 1)}`;
const as = (who: { token: string; cookie?: string }) => ({
  authorization: `Bearer ${who.token}`,
  ...(who.cookie ? { cookie: who.cookie } : {}),
});

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
  sup = await t.admin(nextPhone(), 'SUPER_ADMIN');
  support = await t.admin(nextPhone(), 'SUPPORT');
  owner = await t.login(nextPhone());
});
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

async function call(shopId: string, delivered: boolean, unit: string, cost: string) {
  const job = await db.job.create({
    data: { shopId, type: 'STUDIO_DRESS', status: 'SUCCEEDED', input: {}, costCredits: 3 },
  });
  await db.generationTrace.create({
    data: {
      shopId,
      jobId: job.id,
      attempt: 1,
      adapter: 'cost-test-apinex',
      providerModel: 'cost-image-model [c2pa:test]',
      routerConfigVersion: 'r1',
      qcConfigVersion: 'qc1',
      workerVersion: 'w',
      structuredInput: {},
      qcResults: [],
      finalVerdict: delivered ? 'PASS' : 'FAIL',
      queueMs: 1,
      runMs: 1,
      providerCost: cost,
      providerCostUnit: unit,
      outputKey: delivered ? `cost-test/${job.id}.webp` : null,
    },
  });
}

describe('cost report (ADR 0080)', () => {
  it('only SUPER_ADMIN reads or prices; SUPPORT and shop users get 403', async () => {
    await http().get('/v1/admin/cost-report').set(as(support)).expect(403);
    await http().get('/v1/admin/pricing').set(as(support)).expect(403);
    await http().get('/v1/admin/cost-report').set(as(owner)).expect(403);
    await http()
      .post('/v1/admin/pricing/credit')
      .set(as(support))
      .send({ rialPerCredit: '1' })
      .expect(403);
    await http().get('/v1/admin/cost-report').expect(401);
  });

  it('prices every image at the model price and the dollar rate; changes are audited', async () => {
    const shop = await db.shop.create({ data: { slug: 'cost-report-shop', name: 'هزینه‌ها' } });
    await call(shop.id, false, 'images', '1');
    await call(shop.id, true, 'images', '1');
    await call(shop.id, true, 'usd', '0.0100');

    const before = (
      await http()
        .get('/v1/admin/cost-report')
        .query({ shopId: shop.id, groupBy: 'MODEL' })
        .set(as(sup))
        .expect(200)
    ).body as AdminCostReport;
    // The images are not priced yet: counted and flagged, never guessed.
    expect(before.total).toMatchObject({ attempts: 3, images: 2, unpriced: 2 });
    // The old per-adapter dollar sum never adds image counts as dollars.
    const old = (await http().get('/v1/admin/costs').set(as(sup)).expect(200)).body as AdminCosts;
    expect(old.byAdapter.find((a) => a.adapter === 'cost-test-apinex')).toMatchObject({
      usd: '0.0100',
      attempts: 3,
    });

    const pricing = (
      await http()
        .post('/v1/admin/pricing/model')
        .set(as(sup))
        .send({
          adapter: 'cost-test-apinex',
          providerModel: 'cost-image-model',
          usdPerImage: '0.03',
        })
        .expect(200)
    ).body as AdminPricing;
    expect(pricing.models).toContainEqual(
      expect.objectContaining({
        adapter: 'cost-test-apinex',
        providerModel: 'cost-image-model',
        usdPerImage: '0.0300',
        attempts: 3,
      }),
    );
    await http()
      .post('/v1/admin/pricing/usd-rate')
      .set(as(sup))
      .send({ rialPerUsd: '1315000' })
      .expect(200);
    await http()
      .post('/v1/admin/pricing/credit')
      .set(as(sup))
      .send({ rialPerCredit: '25000' })
      .expect(200);
    await http()
      .post('/v1/admin/pricing/credit')
      .set(as(sup))
      .send({ rialPerCredit: '2.5' })
      .expect(400);

    const report = (
      await http()
        .get('/v1/admin/cost-report')
        .query({ shopId: shop.id, groupBy: 'SHOP' })
        .set(as(sup))
        .expect(200)
    ).body as AdminCostReport;
    // 2 x $0.03 + $0.01 = $0.07 at 1,315,000 rial = 92,050 rial.
    expect(report.total).toMatchObject({
      usd: '0.0700',
      costRial: '92050',
      unpriced: 0,
      costPerImageRial: '46025',
    });
    expect(report.rows[0]).toMatchObject({ key: shop.id, label: 'هزینه‌ها' });
    expect(report.rate).toMatchObject({ rialPerUsd: '1315000', source: 'MANUAL' });
    expect(report.rialPerCredit).toBe('25000');

    const audit = await db.auditLog.findMany({
      where: { actorUserId: sup.userId, action: 'COST_PRICING_CHANGED' },
    });
    expect(audit.map((a) => a.targetType).sort()).toEqual(['CreditPrice', 'ModelPrice', 'UsdRate']);
  });

  it('price history is append-only and the range is bounded', async () => {
    const row = await db.creditPrice.findFirstOrThrow();
    await expect(
      db.creditPrice.update({ where: { id: row.id }, data: { rialPerCredit: 1n } }),
    ).rejects.toThrow();
    await expect(db.usdRate.deleteMany({})).rejects.toThrow();
    await http()
      .get('/v1/admin/cost-report')
      .query({ from: '2020-01-01T00:00:00Z' })
      .set(as(sup))
      .expect(400);
    await http().get('/v1/admin/cost-report').query({ groupBy: 'PROFIT' }).set(as(sup)).expect(400);
  });
});
