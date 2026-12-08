// docs/phases/phase-2-discovery.md M2.9 (ADR 0028) against real Postgres: an order click that
// came from a real public search is recorded as such and, under the CPC model, charged once per
// search and product; a forged or old search id is an ordinary click; the seller sees both in the
// dashboard.
import type { Insights } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  db = createPrismaClient(inject('databaseUrl'));
  // Set before the app first reads it (the settings cache lives 60 s).
  await db.setting.upsert({
    where: { key: 'referral.pricing' },
    update: {},
    create: {
      key: 'referral.pricing',
      value: {
        model: 'CPC',
        cpcRial: '50000',
        commissionBps: 0,
        dailyCapRial: '0',
        windowHours: 24,
      },
    },
  });
  t = await startApp();
}, 120_000);

afterAll(async () => {
  await db.setting.deleteMany({ where: { key: 'referral.pricing' } });
  await db.$disconnect();
  await t.app.close();
});

describe('M2.9 order clicks from public search', () => {
  it('counts and charges a confirmed search once; ignores a forged or old one', async () => {
    const owner = await t.login('+989367770001');
    const slug = 'referral-shop';
    const shopId = (
      (
        await http()
          .post('/v1/shops')
          .set(bearer(owner.token))
          .send({ name: 'فروشگاه ارجاع', slug })
          .expect(201)
      ).body as { id: string }
    ).id;
    const base = `/v1/shops/${shopId}`;
    await http()
      .put(`${base}/channels`)
      .set(bearer(owner.token))
      .send({ channels: [{ type: 'WHATSAPP', value: '09121234567' }] })
      .expect(200);
    await http().post(`${base}/publish`).set(bearer(owner.token)).expect(200);
    const product = await db.product.create({
      data: {
        shopId,
        title: 'مانتو کتان',
        categoryId: 'top.shirt',
        gender: 'FEMALE',
        status: 'ACTIVE',
      },
    });
    await db.variant.create({
      data: { shopId, productId: product.id, colorName: 'کرم', size: 'M', priceRial: 18_500_000n },
    });
    const search = await db.searchLog.create({
      data: { query: 'مانتو کتان', filters: {}, resultCount: 12, tookMs: 20 },
    });
    const old = await db.searchLog.create({
      data: {
        query: 'مانتو',
        filters: {},
        resultCount: 3,
        tookMs: 20,
        at: new Date(Date.now() - 48 * 3_600_000),
      },
    });
    const click = (searchLogId: string | null) =>
      http()
        .post('/v1/public/order-intents')
        .send({ shopSlug: slug, productId: product.id, channel: 'WHATSAPP', searchLogId })
        .expect(201);

    await click(search.id.toString());
    await click(search.id.toString()); // the same search again: counted, not charged twice
    await click(old.id.toString()); // outside the 24-hour window
    await click('999999999999'); // no such search
    await click(null);

    const intents = await db.orderIntent.findMany({
      where: { shopId },
      select: { searchLogId: true },
      orderBy: { createdAt: 'asc' },
    });
    expect(intents.map((i) => i.searchLogId)).toEqual([search.id, search.id, null, null, null]);
    const charges = await db.searchReferralCharge.findMany({ where: { shopId } });
    expect(charges).toHaveLength(1);
    expect(charges[0]).toMatchObject({ model: 'CPC', amountRial: 50_000n, searchLogId: search.id });

    // Two clicks of a new search at the same moment: both succeed, one fee.
    const burst = await db.searchLog.create({
      data: { query: 'مانتو کتان کرم', filters: {}, resultCount: 4, tookMs: 20 },
    });
    await Promise.all([click(burst.id.toString()), click(burst.id.toString())]);
    expect(await db.searchReferralCharge.count({ where: { shopId, searchLogId: burst.id } })).toBe(
      1,
    );

    const body = (await http().get(`${base}/insights?days=7`).set(bearer(owner.token)).expect(200))
      .body as Insights;
    expect(body.orderClicks).toMatchObject({ total: 7, fromSearch: 4 });
    expect(body.searchReferrals).toEqual({ model: 'CPC', charges: 2, totalRial: '100000' });
  });
});
