// Critical test — M2.8 (ADR 0027), CLAUDE.md rule 3: the seller dashboard of shop A never counts
// shop B's views, order clicks or try-ons, and another shop's member cannot open it.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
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

async function owner(slug: string) {
  const { userId, token } = await api.login(`+98935${String(8_100_000 + ++n).slice(-7)}`);
  const shop = await db.shop.create({
    data: { slug: `${slug}-${String(Date.now())}`, name: slug },
  });
  await db.shopMember.create({ data: { shopId: shop.id, userId, role: 'OWNER' } });
  const product = await db.product.create({
    data: {
      shopId: shop.id,
      title: 'پیراهن',
      categoryId: 'top.shirt',
      gender: 'FEMALE',
      status: 'ACTIVE',
    },
  });
  return { shopId: shop.id, token, productId: product.id };
}

const insights = (shopId: string, token: string) =>
  fetch(`${api.baseUrl}/v1/shops/${shopId}/insights?days=7`, {
    headers: { Authorization: `Bearer ${token}` },
  });

describe('seller insights are per shop', () => {
  it("B's activity never appears in A's dashboard", async () => {
    const a = await owner('crit-ins-a');
    const b = await owner('crit-ins-b');
    for (let i = 0; i < 5; i++) {
      await db.analyticsEvent.create({
        data: {
          shopId: b.shopId,
          name: 'storefront.product_view',
          props: { productId: b.productId },
        },
      });
      await db.orderIntent.create({
        data: { shopId: b.shopId, productId: b.productId, channel: 'WHATSAPP', afterTryOn: true },
      });
    }
    await db.job.create({
      data: {
        shopId: b.shopId,
        type: 'CONSUMER_TRYON',
        status: 'SUCCEEDED',
        input: {},
        costCredits: 2,
        outputKeys: [],
        deliveredAt: new Date(),
      },
    });
    const res = await insights(a.shopId, a.token);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      views: { shop: number; product: number };
      orderClicks: { total: number };
      tryons: { started: number; delivered: number };
    };
    expect(body.views).toEqual({ shop: 0, product: 0 });
    expect(body.orderClicks.total).toBe(0);
    expect(body.tryons).toEqual({ started: 0, delivered: 0 });
    expect((await insights(a.shopId, b.token)).status).toBe(404);
  });

  it("a zero-result search of B's category is shown to B only (search_logs has no shop)", async () => {
    const cat = { id: 'crit.ins.only-b', nameFa: 'شلوارکتستی', parentId: null };
    await db.category.upsert({
      where: { id: cat.id },
      update: {},
      create: { ...cat, garmentKind: 'OUTERWEAR', consumerTryOnAllowed: true, measurementKeys: [] },
    });
    const a = await owner('crit-ins-za');
    const b = await owner('crit-ins-zb');
    await db.product.update({ where: { id: b.productId }, data: { categoryId: cat.id } });
    for (let i = 0; i < 3; i++) {
      await db.searchLog.create({
        data: {
          query: cat.nameFa,
          filters: { category: cat.id },
          resultCount: 0,
          tookMs: 5,
        },
      });
    }
    const zero = async (shopId: string, token: string) =>
      (
        (await (await insights(shopId, token)).json()) as {
          zeroResultSearches: { query: string }[];
        }
      ).zeroResultSearches.map((z) => z.query);
    expect(await zero(a.shopId, a.token)).not.toContain(cat.nameFa);
    expect(await zero(b.shopId, b.token)).toContain(cat.nameFa);
  });

  it("B's search referral fees never appear in A's dashboard (M2.9)", async () => {
    const a = await owner('crit-ins-ra');
    const b = await owner('crit-ins-rb');
    const log = await db.searchLog.create({
      data: { query: 'پیراهن', filters: {}, resultCount: 4, tookMs: 5 },
    });
    const intent = await db.orderIntent.create({
      data: { shopId: b.shopId, productId: b.productId, channel: 'WHATSAPP', searchLogId: log.id },
    });
    await db.searchReferralCharge.create({
      data: {
        shopId: b.shopId,
        orderIntentId: intent.id,
        productId: b.productId,
        searchLogId: log.id,
        model: 'CPC',
        amountRial: 70_000n,
      },
    });
    const body = async (shopId: string, token: string) =>
      (await (await insights(shopId, token)).json()) as {
        orderClicks: { fromSearch: number };
        searchReferrals: { charges: number; totalRial: string };
      };
    const ofA = await body(a.shopId, a.token);
    expect(ofA.orderClicks.fromSearch).toBe(0);
    expect(ofA.searchReferrals).toMatchObject({ charges: 0, totalRial: '0' });
    const ofB = await body(b.shopId, b.token);
    expect(ofB.orderClicks.fromSearch).toBe(1);
    expect(ofB.searchReferrals).toMatchObject({ charges: 1, totalRial: '70000' });
  });
});
