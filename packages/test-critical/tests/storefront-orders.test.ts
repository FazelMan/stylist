// Critical test — phase-2 M2.6 (ADR 0025): storefront orders and the buyer account against the
// real database. One Idempotency-Key places one order (CLAUDE.md coding rules); a buyer reaches
// only their own orders; an order is paid only by the facilitator's verify, never by a forged
// callback; the size profile reaches the server only with explicit consent (owner decision).
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let shop: { id: string; slug: string };
let product: { id: string; variantId: string };

async function call(
  method: string,
  path: string,
  token: string | null,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; json: unknown; location: string | null }> {
  const h: Record<string, string> = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await res.text();
  return {
    status: res.status,
    json: text && text.startsWith('{') ? (JSON.parse(text) as unknown) : null,
    location: res.headers.get('location'),
  };
}

const order = (payment: 'ARRANGE' | 'ONLINE', quantity = 1) => ({
  recipientName: 'گیرنده آزمون',
  phone: '09120001122',
  province: 'تهران',
  city: 'تهران',
  address: 'نشانی کامل آزمون، پلاک ۱',
  postalCode: '1111111111',
  payment,
  items: [{ productId: product.id, variantId: product.variantId, quantity }],
});

beforeAll(async () => {
  api = await startTestApi({
    databaseUrl: inject('databaseUrl'),
    redisUrl: inject('redisUrl'),
    env: { ORDER_PAYMENTS: 'fake' },
  });
  db = createPrismaClient(inject('databaseUrl'));
  const s = await db.shop.create({
    data: { slug: 'crit-orders', name: 'crit', status: 'ACTIVE', checkoutEnabled: true },
  });
  shop = { id: s.id, slug: s.slug };
  await db.category.upsert({
    where: { id: 'crit.orders.top' },
    create: {
      id: 'crit.orders.top',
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
      categoryId: 'crit.orders.top',
      gender: 'UNISEX',
      status: 'ACTIVE',
    },
  });
  const v = await db.variant.create({
    data: { shopId: s.id, productId: p.id, colorName: 'مشکی', size: 'M', priceRial: 1_000_000n },
  });
  product = { id: p.id, variantId: v.id };
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('storefront orders (M2.6)', () => {
  it('one Idempotency-Key places one order, even concurrently; another body is a conflict', async () => {
    const buyer = await api.login('+989350010001');
    const path = `/v1/me/shops/${shop.slug}/orders`;
    const key = { 'idempotency-key': 'crit-order-1' };
    const results = await Promise.all(
      [0, 1, 2].map(() => call('POST', path, buyer.token, order('ARRANGE'), key)),
    );
    const ok = results.filter((r) => r.status === 201);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    // A concurrent repeat is either the same order or a conflict, never a second order.
    for (const r of results) expect([201, 409]).toContain(r.status);
    const ids = new Set(ok.map((r) => (r.json as { order: { id: string } }).order.id));
    expect(ids.size).toBe(1);
    expect(await db.order.count({ where: { shopId: shop.id, userId: buyer.userId } })).toBe(1);

    const replay = await call('POST', path, buyer.token, order('ARRANGE'), key);
    expect(replay.status).toBe(201);
    const other = await call('POST', path, buyer.token, order('ARRANGE', 2), key);
    expect(other).toMatchObject({ status: 409, json: { error: { code: 'IDEMPOTENCY_CONFLICT' } } });
    expect(await db.order.count({ where: { shopId: shop.id, userId: buyer.userId } })).toBe(1);
  });

  it('a buyer reaches only their own orders', async () => {
    const owner = await api.login('+989350010002');
    const stranger = await api.login('+989350010003');
    const placed = await call(
      'POST',
      `/v1/me/shops/${shop.slug}/orders`,
      owner.token,
      order('ARRANGE'),
    );
    expect(placed.status).toBe(201);
    const id = (placed.json as { order: { id: string } }).order.id;
    for (const [method, path, body] of [
      ['GET', `/v1/me/orders/${id}`, undefined],
      ['POST', `/v1/me/orders/${id}/cancel`, {}],
      ['POST', `/v1/me/orders/${id}/pay`, {}],
      ['POST', `/v1/me/orders/${id}/rating`, { stars: 1 }],
    ] as const) {
      const r = await call(method, path, stranger.token, body);
      expect({ path, status: r.status }).toEqual({ path, status: 404 });
    }
    const list = await call('GET', '/v1/me/orders', stranger.token);
    expect((list.json as { items: unknown[] }).items).toEqual([]);
    expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe('PLACED');
  });

  it('an order is paid only by the facilitator’s verify, never by a forged callback', async () => {
    const buyer = await api.login('+989350010004');
    const placed = await call(
      'POST',
      `/v1/me/shops/${shop.slug}/orders`,
      buyer.token,
      order('ONLINE'),
    );
    expect(placed.status).toBe(201);
    const { order: o, payUrl } = placed.json as { order: { id: string }; payUrl: string };
    const authority = new URL(payUrl).pathname.split('/').pop() ?? '';
    const forged = await call(
      'GET',
      `/v1/public/orders/payments/callback?Authority=${authority}&Status=OK`,
      null,
    );
    expect(forged.status).toBe(302);
    expect(forged.location).toContain('payment=failed');
    const row = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(row).toMatchObject({ status: 'PENDING_PAYMENT', paidAt: null, settlement: 'NONE' });
    // An unknown authority changes nothing either.
    const unknown = await call(
      'GET',
      '/v1/public/orders/payments/callback?Authority=F0000&Status=OK',
      null,
    );
    expect(unknown.status).toBe(302);
  });
});

describe('size profile on the server only with consent (M2.6)', () => {
  it('is never stored without consent: true, and DELETE removes it', async () => {
    const buyer = await api.login('+989350010005');
    const profile = { heightCm: 170, chestCm: 92 };
    for (const body of [{ profile }, { consent: false, profile }, { consent: 'yes', profile }]) {
      const r = await call('PUT', '/v1/me/size-profile', buyer.token, body);
      expect(r.status).toBe(400);
    }
    expect(await db.buyerSizeProfile.count({ where: { userId: buyer.userId } })).toBe(0);
    const saved = await call('PUT', '/v1/me/size-profile', buyer.token, { consent: true, profile });
    expect(saved.status).toBe(200);
    const row = await db.buyerSizeProfile.findUniqueOrThrow({ where: { userId: buyer.userId } });
    expect(row.consentAt).toBeInstanceOf(Date);
    expect((await call('DELETE', '/v1/me/size-profile', buyer.token)).status).toBe(204);
    expect(await db.buyerSizeProfile.count({ where: { userId: buyer.userId } })).toBe(0);
  });
});
