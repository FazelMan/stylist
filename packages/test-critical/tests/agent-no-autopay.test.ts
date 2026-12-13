// Critical test — M4.4 (ADR 0039): the shopping agent never pays and never buys unasked.
// - a plan places no order and opens no payment;
// - a shop's order is placed only with the buyer's explicit `confirm: true` and the exact total
//   they saw; a stale total places nothing;
// - the placed order waits for the buyer's own payment (PENDING_PAYMENT, no paidAt): no agent
//   endpoint pays or marks paid;
// - one order per shop per plan, even under concurrent confirmations;
// - a plan is its buyer's own.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
const shop = { id: '', slug: 'crit-agent' };
const line = { shopSlug: 'crit-agent', productId: '', variantId: '', quantity: 1 };
const address = {
  recipientName: 'آزمون',
  phone: '09120001122',
  province: 'تهران',
  city: 'تهران',
  address: 'نشانی کامل آزمون، پلاک ۱',
  postalCode: '1111111111',
};

async function call(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}

beforeAll(async () => {
  api = await startTestApi({
    databaseUrl: inject('databaseUrl'),
    redisUrl: inject('redisUrl'),
    env: { ORDER_PAYMENTS: 'fake' },
  });
  db = createPrismaClient(inject('databaseUrl'));
  const s = await db.shop.create({
    data: { slug: shop.slug, name: 'crit', status: 'ACTIVE', checkoutEnabled: true },
  });
  shop.id = s.id;
  await db.category.upsert({
    where: { id: 'crit.agent.top' },
    create: {
      id: 'crit.agent.top',
      nameFa: 'تاپ',
      garmentKind: 'TOP',
      consumerTryOnAllowed: true,
      measurementKeys: [],
    },
    update: {},
  });
  const p = await db.product.create({
    data: {
      shopId: s.id,
      title: 'محصول',
      categoryId: 'crit.agent.top',
      gender: 'UNISEX',
      status: 'ACTIVE',
    },
  });
  const v = await db.variant.create({
    data: { shopId: s.id, productId: p.id, colorName: 'مشکی', size: 'M', priceRial: 2_000_000n },
  });
  line.productId = p.id;
  line.variantId = v.id;
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

const orders = (userId: string) => db.order.findMany({ where: { userId } });

describe('agentic shopping never pays and never buys unasked', () => {
  it('a plan places nothing; only an explicit confirmation of the exact total does', async () => {
    const buyer = await api.login('+989350020001');
    const plan = await call(buyer.token, 'POST', '/v1/me/agent/plans', { lines: [line] });
    expect(plan.status).toBe(201);
    const planId = plan.json?.id as string;
    expect(await orders(buyer.userId)).toHaveLength(0);

    const confirm = (body: Record<string, unknown>) =>
      call(buyer.token, 'POST', `/v1/me/agent/plans/${planId}/confirm`, {
        ...address,
        shopSlug: shop.slug,
        ...body,
      });
    for (const body of [
      { expectedTotalRial: '2000000' },
      { expectedTotalRial: '2000000', confirm: false },
      { expectedTotalRial: '2000000', confirm: 'yes' },
      { expectedTotalRial: '1999999', confirm: true },
      { expectedTotalRial: '2000001', confirm: true },
    ]) {
      const res = await confirm(body);
      expect({ body, refused: res.status === 400 || res.status === 409 }).toEqual({
        body,
        refused: true,
      });
    }
    expect(await orders(buyer.userId)).toHaveLength(0);

    const ok = await confirm({ expectedTotalRial: '2000000', confirm: true });
    expect(ok.status).toBe(201);
    const placed = await orders(buyer.userId);
    expect(placed).toHaveLength(1);
    expect(placed[0]).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentMethod: 'ONLINE',
      paidAt: null,
    });
  });

  it('one order per shop per plan, even concurrently', async () => {
    const buyer = await api.login('+989350020002');
    const plan = await call(buyer.token, 'POST', '/v1/me/agent/plans', { lines: [line] });
    const planId = plan.json?.id as string;
    const results = await Promise.all(
      [0, 1, 2, 3].map(() =>
        call(buyer.token, 'POST', `/v1/me/agent/plans/${planId}/confirm`, {
          ...address,
          shopSlug: shop.slug,
          expectedTotalRial: '2000000',
          confirm: true,
        }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await orders(buyer.userId)).toHaveLength(1);
  });

  it('a shop without online checkout is never bought by the agent', async () => {
    const buyer = await api.login('+989350020005');
    await db.shop.update({ where: { id: shop.id }, data: { checkoutEnabled: false } });
    try {
      const plan = await call(buyer.token, 'POST', '/v1/me/agent/plans', { lines: [line] });
      const planId = plan.json?.id as string;
      const res = await call(buyer.token, 'POST', `/v1/me/agent/plans/${planId}/confirm`, {
        ...address,
        shopSlug: shop.slug,
        expectedTotalRial: '2000000',
        confirm: true,
      });
      expect(res.status).toBe(409);
      expect(await orders(buyer.userId)).toHaveLength(0);
    } finally {
      await db.shop.update({ where: { id: shop.id }, data: { checkoutEnabled: true } });
    }
  });

  it('a plan is its buyer own', async () => {
    const owner = await api.login('+989350020003');
    const stranger = await api.login('+989350020004');
    const plan = await call(owner.token, 'POST', '/v1/me/agent/plans', { lines: [line] });
    const planId = plan.json?.id as string;
    expect((await call(stranger.token, 'GET', `/v1/me/agent/plans/${planId}`)).status).toBe(404);
    const res = await call(stranger.token, 'POST', `/v1/me/agent/plans/${planId}/confirm`, {
      ...address,
      shopSlug: shop.slug,
      expectedTotalRial: '2000000',
      confirm: true,
    });
    expect(res.status).toBe(404);
    expect(await orders(stranger.userId)).toHaveLength(0);
    expect(await orders(owner.userId)).toHaveLength(0);
  });
});
