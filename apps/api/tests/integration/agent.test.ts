// docs/phases/phase-4-long-term.md M4.4 (ADR 0039): agentic shopping — the agent quotes a look
// from several shops, places a shop's order only on the buyer's confirmation of that shop's exact
// total, never pays (the buyer pays on the facilitator's page), never buys twice from one shop,
// and one page tracks every shop's order. Real Postgres, fake facilitator.
import type { AgentPlanView, OrderView, ProductView } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { AgentService } from '../../src/modules/agent';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98939${String(8_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const code = (res: { body: unknown }) => (res.body as { error: { code: string } }).error.code;
const stamp = String(Date.now()).slice(-6);

interface Seller {
  token: string;
  shopId: string;
  slug: string;
}

async function newSeller(name: string, slug: string, checkout = true): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name, slug })
    .expect(201);
  const s = { token: owner.token, shopId: (res.body as { id: string }).id, slug };
  await http()
    .put(`/v1/shops/${s.shopId}/channels`)
    .set(bearer(s.token))
    .send({ channels: [{ type: 'WHATSAPP', value: '09121234567' }] })
    .expect(200);
  await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(s.token)).expect(200);
  if (checkout) {
    await http()
      .patch(`/v1/shops/${s.shopId}`)
      .set(bearer(s.token))
      .send({ checkoutEnabled: true })
      .expect(200);
  }
  return s;
}

async function product(s: Seller, title: string, categoryId: string, priceRial: string) {
  const created = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title, categoryId, gender: 'FEMALE' })
    .expect(201);
  const id = (created.body as ProductView).id;
  const put = await http()
    .put(`/v1/shops/${s.shopId}/products/${id}/variants`)
    .set(bearer(s.token))
    .send({ variants: [{ colorName: 'مشکی', size: 'M', priceRial }] })
    .expect(200);
  await db.product.update({ where: { id }, data: { status: 'ACTIVE' } });
  const variantId = (put.body as ProductView).variants[0]?.id ?? '';
  return { shopSlug: s.slug, productId: id, variantId, quantity: 1 };
}

const address = {
  recipientName: 'سارا رضایی',
  phone: '09121112233',
  province: 'تهران',
  city: 'تهران',
  address: 'خیابان آزادی، کوچه یکم، پلاک ۱۲',
  postalCode: '1234567890',
};

let manteau: Seller;
let shoes: Seller;
let arrangeOnly: Seller;
const L: Record<string, Awaited<ReturnType<typeof product>>> = {};

beforeAll(async () => {
  t = await startApp({ ORDER_PAYMENTS: 'fake', ORDER_FEE_BPS: '150' });
  db = createPrismaClient(inject('databaseUrl'));
  manteau = await newSeller('مزون رز', `ag-rose-${stamp}`);
  shoes = await newSeller('کفش پارسا', `ag-parsa-${stamp}`);
  arrangeOnly = await newSeller('شال سارینا', `ag-sarina-${stamp}`, false);
  L.manteau = await product(manteau, 'مانتو کتان بلند', 'outer.manteau', '28900000');
  L.trousers = await product(manteau, 'شلوار پارچه‌ای راسته', 'bottom.trousers', '16500000');
  L.shoes = await product(shoes, 'کفش چرم تخت', 'acc.shoes', '21000000');
  L.scarf = await product(arrangeOnly, 'شال نخی', 'acc.scarf', '4500000');
}, 120_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

const plan = async (token: string, lines: unknown[]) =>
  (await http().post('/v1/me/agent/plans').set(bearer(token)).send({ lines }).expect(201))
    .body as AgentPlanView;

describe('M4.4 agentic shopping', () => {
  it('quotes one group per shop and places nothing', async () => {
    const buyer = await t.login(nextPhone());
    const p = await plan(buyer.token, [L.manteau, L.trousers, L.shoes, L.scarf]);
    expect(p.groups.map((g) => [g.shop.slug, g.totalRial, g.blocked])).toEqual([
      [manteau.slug, '45400000', null],
      [shoes.slug, '21000000', null],
      [arrangeOnly.slug, '4500000', 'CHECKOUT_DISABLED'],
    ]);
    expect(p.openRial).toBe('66400000');
    expect(await db.order.count({ where: { userId: buyer.userId } })).toBe(0);
  });

  it('places a shop order only on its exact confirmed total; never pays', async () => {
    const buyer = await t.login(nextPhone());
    const p = await plan(buyer.token, [L.manteau, L.trousers, L.shoes]);
    const url = `/v1/me/agent/plans/${p.id}/confirm`;
    // No explicit confirmation: refused.
    await http()
      .post(url)
      .set(bearer(buyer.token))
      .send({ ...address, shopSlug: manteau.slug, expectedTotalRial: '45400000' })
      .expect(400);
    // The seller raised a price after the quote: the buyer must see it again.
    await db.variant.update({
      where: { id: L.trousers?.variantId },
      data: { priceRial: 17500000n },
    });
    const stale = await http()
      .post(url)
      .set(bearer(buyer.token))
      .send({ ...address, shopSlug: manteau.slug, expectedTotalRial: '45400000', confirm: true })
      .expect(409);
    expect(stale.body).toMatchObject({
      error: { code: 'AGENT_TOTAL_CHANGED', details: { totalRial: '46400000' } },
    });
    expect(await db.order.count({ where: { userId: buyer.userId } })).toBe(0);

    const ok = await http()
      .post(url)
      .set(bearer(buyer.token))
      .send({ ...address, shopSlug: manteau.slug, expectedTotalRial: '46400000', confirm: true })
      .expect(201);
    const { order, payUrl } = ok.body as { order: OrderView; payUrl: string };
    expect(order).toMatchObject({ status: 'PENDING_PAYMENT', paymentMethod: 'ONLINE' });
    expect(payUrl).toContain('/pay/fake/');
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).paidAt).toBeNull();

    // Once per shop.
    const again = await http()
      .post(url)
      .set(bearer(buyer.token))
      .send({ ...address, shopSlug: manteau.slug, expectedTotalRial: '46400000', confirm: true })
      .expect(409);
    expect(code(again)).toBe('AGENT_ALREADY_CONFIRMED');

    // The buyer pays at the facilitator; the tracking page shows every shop.
    const authority = new URL(payUrl).pathname.split('/').pop() ?? '';
    const done = await http()
      .post(`/v1/payments/fake/${authority}/complete`)
      .send({ result: 'OK' })
      .expect(200);
    const back = new URL((done.body as { callbackUrl: string }).callbackUrl);
    await http().get(`${back.pathname}${back.search}`).expect(302);
    const tracked = (
      await http().get(`/v1/me/agent/plans/${p.id}`).set(bearer(buyer.token)).expect(200)
    ).body as AgentPlanView;
    expect(tracked.groups.map((g) => [g.shop.slug, g.order?.status ?? null])).toEqual([
      [manteau.slug, 'PLACED'],
      [shoes.slug, null],
    ]);
    expect(tracked.openRial).toBe('21000000');
    await db.variant.update({
      where: { id: L.trousers?.variantId },
      data: { priceRial: 16500000n },
    });
  });

  it('refuses a blocked shop, an expired plan and another buyer', async () => {
    const buyer = await t.login(nextPhone());
    const p = await plan(buyer.token, [L.shoes, L.scarf]);
    const url = `/v1/me/agent/plans/${p.id}/confirm`;
    const blocked = await http()
      .post(url)
      .set(bearer(buyer.token))
      .send({ ...address, shopSlug: arrangeOnly.slug, expectedTotalRial: '4500000', confirm: true })
      .expect(409);
    expect(code(blocked)).toBe('AGENT_SHOP_BLOCKED');

    const stranger = await t.login(nextPhone());
    await http().get(`/v1/me/agent/plans/${p.id}`).set(bearer(stranger.token)).expect(404);
    await http()
      .post(url)
      .set(bearer(stranger.token))
      .send({ ...address, shopSlug: shoes.slug, expectedTotalRial: '21000000', confirm: true })
      .expect(404);

    await db.agentPlan.update({
      where: { id: p.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const late = await http()
      .post(url)
      .set(bearer(buyer.token))
      .send({ ...address, shopSlug: shoes.slug, expectedTotalRial: '21000000', confirm: true })
      .expect(409);
    expect(code(late)).toBe('AGENT_PLAN_EXPIRED');
    expect(
      await db.order.count({ where: { userId: { in: [buyer.userId, stranger.userId] } } }),
    ).toBe(0);
  });

  it('two concurrent confirmations of one shop make one order', async () => {
    const buyer = await t.login(nextPhone());
    const p = await plan(buyer.token, [L.shoes]);
    const send = () =>
      http()
        .post(`/v1/me/agent/plans/${p.id}/confirm`)
        .set(bearer(buyer.token))
        .send({ ...address, shopSlug: shoes.slug, expectedTotalRial: '21000000', confirm: true });
    const results = await Promise.all([send(), send(), send()]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await db.order.count({ where: { userId: buyer.userId } })).toBe(1);

    // A double tap with one Idempotency-Key replays the same order.
    const other = await plan(buyer.token, [L.manteau]);
    const tap = () =>
      http()
        .post(`/v1/me/agent/plans/${other.id}/confirm`)
        .set(bearer(buyer.token))
        .set('Idempotency-Key', `agent-${stamp}`)
        .send({ ...address, shopSlug: manteau.slug, expectedTotalRial: '28900000', confirm: true });
    const first = await tap().expect(201);
    const replay = await tap().expect(201);
    expect((replay.body as { order: OrderView }).order.id).toBe(
      (first.body as { order: OrderView }).order.id,
    );
    expect(await db.order.count({ where: { userId: buyer.userId } })).toBe(2);
  });

  it('lists the buyer plans and can be switched off', async () => {
    const buyer = await t.login(nextPhone());
    await plan(buyer.token, [L.shoes]);
    const list = await http().get('/v1/me/agent/plans').set(bearer(buyer.token)).expect(200);
    expect((list.body as { items: AgentPlanView[] }).items).toHaveLength(1);
    const op = await t.login(nextPhone());
    const agent = t.app.get(AgentService);
    await agent.setEnabled(false, op.userId, 'معیار ادامه برقرار نبود');
    const off = await http()
      .post('/v1/me/agent/plans')
      .set(bearer(buyer.token))
      .send({ lines: [L.shoes] })
      .expect(404);
    expect(code(off)).toBe('AGENT_DISABLED');
    // Tracking of existing plans stays open.
    await http().get('/v1/me/agent/plans').set(bearer(buyer.token)).expect(200);
    await agent.setEnabled(true, op.userId, 'آزمون');
    // The month's metric counts this file's multi-shop plans.
    const month = new Date().toISOString().slice(0, 7);
    const m = await agent.metric(month);
    expect(m.multiShopPlans).toBeGreaterThanOrEqual(2);
    expect(m.verdict).toBe('TOO_FEW');
  });
});
