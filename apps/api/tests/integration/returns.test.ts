// docs/phases/phase-3-intelligence.md M3.3 (ADR 0031): returns with a structured reason (only
// with the seller's consent), the Bayesian size model on the product page and in the seller
// report, and the A/B rule for a «کاهش مرجوعی» claim — against real Postgres and Redis.
import type { ProductView, PublicProduct, ReturnsReport } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98937${String(3_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface Seller {
  token: string;
  shopId: string;
  slug: string;
}

async function newSeller(slug: string, patch: Record<string, unknown> = {}): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  const s = { token: owner.token, shopId: (res.body as { id: string }).id, slug };
  await http()
    .put(`/v1/shops/${s.shopId}/channels`)
    .set(bearer(s.token))
    .send({ channels: [{ type: 'WHATSAPP', value: '09121234567' }] })
    .expect(200);
  await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(s.token)).expect(200);
  await http()
    .patch(`/v1/shops/${s.shopId}`)
    .set(bearer(s.token))
    .send({ checkoutEnabled: true, ...patch })
    .expect(200);
  return s;
}

async function trousers(s: Seller, title: string): Promise<{ id: string; variantIds: string[] }> {
  const created = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title, categoryId: 'bottom.trousers', gender: 'FEMALE' })
    .expect(201);
  const id = (created.body as ProductView).id;
  const put = await http()
    .put(`/v1/shops/${s.shopId}/products/${id}/variants`)
    .set(bearer(s.token))
    .send({
      variants: ['36', '38', '40'].map((size) => ({
        colorName: 'مشکی',
        size,
        priceRial: '18500000',
      })),
    })
    .expect(200);
  await db.product.update({ where: { id }, data: { status: 'ACTIVE' } });
  return { id, variantIds: (put.body as ProductView).variants.map((v) => v.id) };
}

const ret = (s: Seller, body: Record<string, unknown>, status = 201) =>
  http().post(`/v1/shops/${s.shopId}/returns`).set(bearer(s.token)).send(body).expect(status);
const report = async (s: Seller) =>
  (await http().get(`/v1/shops/${s.shopId}/returns/report`).set(bearer(s.token)).expect(200))
    .body as ReturnsReport;

beforeAll(async () => {
  t = await startApp({ ORDER_PAYMENTS: 'fake' });
  db = createPrismaClient(inject('databaseUrl'));
}, 120_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('M3.3 returns and the size model', () => {
  it('nothing is recorded without the seller’s consent', async () => {
    const s = await newSeller('ret-noconsent');
    const p = await trousers(s, 'شلوار پارچه‌ای راسته');
    const res = await ret(s, { productId: p.id, size: '38', reason: 'SMALL' }, 409);
    expect((res.body as { error: { code: string } }).error.code).toBe('RETURNS_CONSENT_REQUIRED');
    expect(await db.returnEvent.count({ where: { shopId: s.shopId } })).toBe(0);
  });

  it('returns that say «small» make a size run small: report and product page', async () => {
    const s = await newSeller('ret-small', { returnsConsent: true });
    const p = await trousers(s, 'شلوار جین مام فیت');
    for (let i = 0; i < 5; i++) await ret(s, { productId: p.id, size: '38', reason: 'SMALL' });
    await ret(s, { productId: p.id, size: '38', reason: 'COLOR_DIFFERENT' });
    const bad = await ret(s, { productId: p.id, size: '44', reason: 'SMALL' }, 400);
    expect((bad.body as { error: { code: string } }).error.code).toBe('RETURN_SIZE_UNKNOWN');

    const r = await report(s);
    expect(r.consent).toBe(true);
    expect(r.totals.returnedUnits).toBe(6);
    expect(r.totals.byReason).toEqual([
      { reason: 'SMALL', count: 5 },
      { reason: 'COLOR_DIFFERENT', count: 1 },
    ]);
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toMatchObject({
      productId: p.id,
      title: 'شلوار جین مام فیت',
      runs: 'SMALL',
      returns: 6,
      returnShare: 0.833,
    });
    expect(r.problems[0]?.probability).toBeGreaterThan(0.9);
    expect(r.problems[0]?.sizes).toEqual([{ size: '38', runs: 'SMALL', n: 5 }]);
    // No test, no claim.
    expect(r.adviceAb).toMatchObject({ enabled: false, verdict: 'NO_TEST', claim: null });

    const page = (await http().get(`/v1/public/shops/${s.slug}/products/${p.id}`).expect(200))
      .body as PublicProduct;
    expect(page.fitEvidence).toEqual([
      expect.objectContaining({ size: '38', runs: 'SMALL', n: 5 }),
    ]);
    expect(page.adviceExperiment).toBe(false);
    // Another shop sees nothing of it.
    const other = await newSeller('ret-other', { returnsConsent: true });
    expect((await report(other)).problems).toEqual([]);
  }, 60_000);

  it('A/B: the group is kept only while the test runs; a return copies it; no claim on little data', async () => {
    const s = await newSeller('ret-ab', { returnsConsent: true });
    const p = await trousers(s, 'شلوار کتان دمپا');
    const buyer = await t.login(nextPhone());
    const order = async (arm: 'SHOWN' | 'HIDDEN', lines = 1) =>
      (
        await http()
          .post(`/v1/me/shops/${s.slug}/orders`)
          .set(bearer(buyer.token))
          .set('Idempotency-Key', `ab-${String(++seq)}`)
          .send({
            recipientName: 'مریم احمدی',
            phone: '09121112233',
            province: 'اصفهان',
            city: 'اصفهان',
            address: 'خیابان چهارباغ، کوچه ۵، پلاک ۸',
            postalCode: '8134567890',
            note: null,
            payment: 'ARRANGE',
            adviceArm: arm,
            items: p.variantIds
              .slice(0, lines === 1 ? 2 : lines)
              .slice(lines === 1 ? 1 : 0)
              .map((variantId) => ({ productId: p.id, variantId, quantity: 1 })),
          })
          .expect(201)
      ).body as { order: { id: string } };
    const off = await order('SHOWN');
    expect(
      (await db.order.findUniqueOrThrow({ where: { id: off.order.id } })).adviceArm,
    ).toBeNull();

    await http()
      .patch(`/v1/shops/${s.shopId}`)
      .set(bearer(s.token))
      .send({ adviceExperiment: true })
      .expect(200);
    const page = (await http().get(`/v1/public/shops/${s.slug}/products/${p.id}`).expect(200))
      .body as PublicProduct;
    expect(page.adviceExperiment).toBe(true);
    const on = await order('HIDDEN');
    expect((await db.order.findUniqueOrThrow({ where: { id: on.order.id } })).adviceArm).toBe(
      'HIDDEN',
    );
    const line = await db.orderItem.findFirstOrThrow({ where: { orderId: on.order.id } });
    await ret(s, { orderItemId: line.id, reason: 'LONG' });
    const again = await ret(s, { orderItemId: line.id, reason: 'LONG' }, 409);
    expect((again.body as { error: { code: string } }).error.code).toBe('RETURN_ALREADY_RECORDED');
    expect(
      (await db.returnEvent.findFirstOrThrow({ where: { orderItemId: line.id } })).adviceArm,
    ).toBe('HIDDEN');
    // Another shop's line is not found.
    const other = await newSeller('ret-ab-other', { returnsConsent: true });
    await ret(other, { orderItemId: line.id, reason: 'SMALL' }, 404);

    // Two size returns of one order count as one order with a size return (the unit is the order).
    const two = await order('SHOWN', 2);
    for (const l of await db.orderItem.findMany({ where: { orderId: two.order.id } })) {
      await ret(s, { orderItemId: l.id, reason: 'SMALL' });
    }

    const r = await report(s);
    expect(r.adviceAb.enabled).toBe(true);
    expect(r.adviceAb.arms).toEqual([
      { arm: 'SHOWN', orders: 1, sizeReturns: 1, rate: 1 },
      { arm: 'HIDDEN', orders: 1, sizeReturns: 1, rate: 1 },
    ]);
    expect(r.adviceAb.verdict).toBe('NOT_ENOUGH_DATA');
    expect(r.adviceAb.claim).toBeNull();
    expect(r.totals.soldUnits).toBe(4);
  }, 60_000);
});
