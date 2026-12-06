// M1.11 part 2: abuse reports (Q146), costs, review metrics and settings in the central console.
import type { AdminCosts, AdminReport, AdminSettings, QcMetrics } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let sup: { userId: string; token: string; cookie: string };
let support: { userId: string; token: string; cookie: string };
let phone = 9_710_000;
const http = () => request(t.app.getHttpServer());
const nextPhone = () => `+98912${(phone += 1)}`;
const as = (who: { token: string; cookie: string }) => ({
  authorization: `Bearer ${who.token}`,
  cookie: who.cookie,
});

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
  sup = await t.admin(nextPhone(), 'SUPER_ADMIN');
  support = await t.admin(nextPhone(), 'SUPPORT');
});
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

describe('abuse reports (Q146)', () => {
  it('a public report of a live shop is stored without contact data; suspend resolves it', async () => {
    const shop = await db.shop.create({
      data: { slug: 'ops-report-shop', name: 'فروشگاه گزارش', status: 'ACTIVE' },
    });
    const created = await http()
      .post('/v1/reports')
      .send({
        shopSlug: 'ops-report-shop',
        targetType: 'SHOP',
        targetId: 'ops-report-shop',
        reason: 'COUNTERFEIT',
        details: 'جنس تقلبی؛ با ۰۹۱۲۳۴۵۶۷۸۹ تماس بگیرید',
      })
      .expect(201);
    const id = (created.body as { id: string }).id;
    const row = await db.abuseReport.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ shopId: shop.id, targetId: shop.id, status: 'OPEN' });
    expect(row.details).not.toMatch(/[0-9۰-۹]{7,}/);

    await http()
      .post('/v1/reports')
      .send({
        shopSlug: 'ops-report-shop',
        targetType: 'PRODUCT',
        targetId: 'nope',
        reason: 'OTHER',
      })
      .expect(400);

    const list = (
      await http().get('/v1/admin/reports').query({ status: 'OPEN' }).set(as(support)).expect(200)
    ).body as { items: AdminReport[] };
    expect(list.items.find((r) => r.id === id)).toMatchObject({ shopName: 'فروشگاه گزارش' });

    await http()
      .post(`/v1/admin/reports/${id}/resolve`)
      .set(as(support))
      .send({ action: 'SUSPEND_SHOP', note: 'جنس تقلبی' })
      .expect(403);
    const resolved = (
      await http()
        .post(`/v1/admin/reports/${id}/resolve`)
        .set(as(sup))
        .send({ action: 'SUSPEND_SHOP', note: 'جنس تقلبی' })
        .expect(200)
    ).body as AdminReport;
    expect(resolved).toMatchObject({
      status: 'RESOLVED',
      action: 'SHOP_SUSPENDED',
      resolvedById: sup.userId,
    });
    expect((await db.shop.findUniqueOrThrow({ where: { id: shop.id } })).status).toBe('SUSPENDED');
    await http()
      .post(`/v1/admin/reports/${id}/resolve`)
      .set(as(sup))
      .send({ action: 'DISMISS', note: 'دوباره' })
      .expect(409);
  });
});

describe('costs and QC metrics', () => {
  it('sums provider cost per adapter and compares QC with human labels', async () => {
    const shop = await db.shop.create({ data: { slug: 'ops-cost-shop', name: 'هزینه' } });
    const trace = async (verdict: string, cost: string, publishable: boolean) => {
      const job = await db.job.create({
        data: {
          shopId: shop.id,
          type: 'STUDIO_DRESS',
          status: 'SUCCEEDED',
          input: {},
          costCredits: 7,
        },
      });
      await db.generationTrace.create({
        data: {
          shopId: shop.id,
          jobId: job.id,
          attempt: 1,
          adapter: 'ops-test-adapter',
          providerModel: 'm',
          routerConfigVersion: 'r1',
          qcConfigVersion: 'qc-ops',
          workerVersion: 'w',
          structuredInput: {},
          qcResults: [],
          finalVerdict: verdict,
          queueMs: 1,
          runMs: 1,
          providerCost: cost,
          providerCostUnit: 'USD',
        },
      });
      await db.evalLabel.create({
        data: {
          shopId: shop.id,
          jobId: job.id,
          reviewerId: sup.userId,
          answers: {
            colorOk: true,
            shapeOk: true,
            lengthOk: true,
            detailsOk: true,
            faceOk: true,
            publishable,
          },
        },
      });
    };
    await trace('PASS', '0.0400', true);
    await trace('PASS', '0.0400', false);
    await trace('FAIL', '0.0200', true);

    const costs = (await http().get('/v1/admin/costs').set(as(support)).expect(200))
      .body as AdminCosts;
    expect(costs.byAdapter.find((a) => a.adapter === 'ops-test-adapter')).toMatchObject({
      usd: '0.1000',
      attempts: 3,
      passed: 2,
      usdPerPassed: '0.0500',
    });

    const metrics = (await http().get('/v1/admin/review/metrics').set(as(support)).expect(200))
      .body as QcMetrics;
    expect(metrics.rows.find((r) => r.qcConfigVersion === 'qc-ops')).toMatchObject({
      labeled: 3,
      truePositive: 1,
      falsePositive: 1,
      falseNegative: 1,
      precision: 0.5,
      recall: 0.5,
    });
    await http()
      .get('/v1/admin/costs')
      .query({ from: '2020-01-01T00:00:00Z' })
      .set(as(support))
      .expect(400);
  });
});

describe('settings', () => {
  it('stores feature flags and provider switches; SUPPORT only reads', async () => {
    await http()
      .put('/v1/admin/settings/providers')
      .set(as(support))
      .send({ apinex: { enabled: false } })
      .expect(403);
    await http()
      .put('/v1/admin/settings/providers')
      .set(as(sup))
      .send({ apinex: { enabled: false }, openrouter: { allows_personal_images: false } })
      .expect(200);
    await http()
      .put('/v1/admin/settings/providers')
      .set(as(sup))
      .send({ other: { enabled: false } })
      .expect(400);
    await http()
      .put('/v1/admin/settings/features')
      .set(as(sup))
      .send({ tryon: false, photoshoot: true, woo: true, storefrontReports: true })
      .expect(200);
    const s = (await http().get('/v1/admin/settings').set(as(support)).expect(200))
      .body as AdminSettings;
    expect(s.providers).toEqual({
      apinex: { enabled: false },
      openrouter: { allows_personal_images: false },
    });
    expect(s.features.tryon).toBe(false);
    const stored = await db.setting.findUniqueOrThrow({ where: { key: 'ai.providers.overrides' } });
    expect(stored.value).toEqual(s.providers);
    await http().put('/v1/admin/settings/providers').set(as(sup)).send({}).expect(200);
  });
});
