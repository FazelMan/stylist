// docs/phases/phase-2-discovery.md M2.6 (ADR 0025): orders with the payment facilitator (fake),
// buyer account (wishlist, try-on history, size profile by consent), directory and ratings,
// subdomains and custom domains — against real Postgres and Redis.
import type { OrderView, ProductView, PublicShop } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { FakeSmsProvider } from '../../src/modules/auth/sms/fake-sms.provider';
import { DnsTxtResolver } from '../../src/modules/shops';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98936${String(2_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface Seller {
  token: string;
  userId: string;
  phone: string;
  shopId: string;
  slug: string;
}

async function newSeller(slug: string, checkout = true): Promise<Seller> {
  const phone = nextPhone();
  const owner = await t.login(phone);
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  const s = { ...owner, phone, shopId: (res.body as { id: string }).id, slug };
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

/** An ACTIVE product (the status is set directly: no image processing is needed here). */
async function product(
  s: Seller,
  title: string,
  variants: { colorName: string; size: string; priceRial: string; stock?: number }[],
): Promise<{ id: string; variantIds: string[] }> {
  const created = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title, categoryId: 'top.tshirt', gender: 'FEMALE' })
    .expect(201);
  const id = (created.body as ProductView).id;
  const put = await http()
    .put(`/v1/shops/${s.shopId}/products/${id}/variants`)
    .set(bearer(s.token))
    .send({ variants })
    .expect(200);
  await db.product.update({ where: { id }, data: { status: 'ACTIVE' } });
  return { id, variantIds: (put.body as ProductView).variants.map((v) => v.id) };
}

const address = {
  recipientName: 'سارا رضایی',
  phone: '09121112233',
  province: 'تهران',
  city: 'تهران',
  address: 'خیابان آزادی، کوچه یکم، پلاک ۱۲',
  postalCode: '1234567890',
};

beforeAll(async () => {
  t = await startApp({
    ORDER_PAYMENTS: 'fake',
    ORDER_FEE_BPS: '150',
    STOREFRONT_ROOT_DOMAIN: 'stylist.test',
  });
  db = createPrismaClient(inject('databaseUrl'));
}, 120_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('orders (M2.6)', () => {
  it('refuses a shop that has not switched checkout on', async () => {
    const s = await newSeller('v2-nocheckout', false);
    const p = await product(s, 'تی‌شرت', [{ colorName: 'سفید', size: 'M', priceRial: '5000000' }]);
    const buyer = await t.login(nextPhone());
    const shop = await http().get(`/v1/public/shops/${s.slug}`).expect(200);
    expect((shop.body as PublicShop).checkout).toEqual({ enabled: false, onlinePayment: false });
    const res = await http()
      .post(`/v1/me/shops/${s.slug}/orders`)
      .set(bearer(buyer.token))
      .send({
        ...address,
        payment: 'ARRANGE',
        items: [{ productId: p.id, variantId: p.variantIds[0], quantity: 1 }],
      })
      .expect(409);
    expect(res.body).toMatchObject({ error: { code: 'ORDER_CHECKOUT_DISABLED' } });
  });

  it('needs a login', async () => {
    await http().post('/v1/me/shops/any/orders').send({}).expect(401);
  });

  it('places an «arrange» order at server prices and notifies the owners without buyer data', async () => {
    const s = await newSeller('v2-arrange');
    const p = await product(s, 'تی‌شرت سفید', [
      { colorName: 'سفید', size: 'M', priceRial: '5000000' },
      { colorName: 'سفید', size: 'L', priceRial: '5500000' },
    ]);
    const shop = await http().get(`/v1/public/shops/${s.slug}`).expect(200);
    expect((shop.body as PublicShop).checkout).toEqual({ enabled: true, onlinePayment: true });
    const buyer = await t.login(nextPhone());
    const sms = t.app.get(FakeSmsProvider);
    const res = await http()
      .post(`/v1/me/shops/${s.slug}/orders`)
      .set(bearer(buyer.token))
      .set('Idempotency-Key', 'order-1')
      .send({
        ...address,
        note: 'لطفاً عصر تماس بگیرید',
        payment: 'ARRANGE',
        items: [
          { productId: p.id, variantId: p.variantIds[0], quantity: 2 },
          { productId: p.id, variantId: p.variantIds[1], quantity: 1 },
          { productId: p.id, variantId: p.variantIds[0], quantity: 1 },
        ],
      })
      .expect(201);
    const { order, payUrl } = res.body as { order: OrderView; payUrl: string | null };
    expect(payUrl).toBeNull();
    expect(order).toMatchObject({
      status: 'PLACED',
      paymentMethod: 'ARRANGE',
      itemsRial: '20500000',
      totalRial: '20500000',
      shop: { slug: s.slug },
      recipient: { phone: '+989121112233' },
      actions: { pay: false, cancel: true, rate: false, next: [] },
    });
    expect(order.items.map((i) => [i.size, i.quantity])).toEqual([
      ['M', 3],
      ['L', 1],
    ]);
    const row = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row).toMatchObject({ feeRial: 0n, sellerNetRial: 20_500_000n, settlement: 'NONE' });

    // The same key replays the same order.
    const again = await http()
      .post(`/v1/me/shops/${s.slug}/orders`)
      .set(bearer(buyer.token))
      .set('Idempotency-Key', 'order-1')
      .send({
        ...address,
        note: 'لطفاً عصر تماس بگیرید',
        payment: 'ARRANGE',
        items: [
          { productId: p.id, variantId: p.variantIds[0], quantity: 2 },
          { productId: p.id, variantId: p.variantIds[1], quantity: 1 },
          { productId: p.id, variantId: p.variantIds[0], quantity: 1 },
        ],
      })
      .expect(201);
    expect((again.body as { order: OrderView }).order.id).toBe(order.id);
    expect(await db.order.count({ where: { shopId: s.shopId } })).toBe(1);

    const notes = await db.notification.findMany({
      where: { userId: s.userId, kind: 'ORDER_PLACED' },
    });
    expect(notes).toHaveLength(1);
    const text = JSON.stringify(notes) + JSON.stringify(sms.messagesFor(s.phone));
    expect(text).toContain(order.code);
    for (const secret of ['سارا', '09121112233', '+989121112233', '1234567890', 'آزادی']) {
      expect(text).not.toContain(secret);
    }
  });

  it('refuses an unavailable variant, too large a quantity and another shop’s variant', async () => {
    const s = await newSeller('v2-stock');
    const p = await product(s, 'شلوار', [
      { colorName: 'مشکی', size: 'M', priceRial: '8000000', stock: 1 },
    ]);
    const other = await newSeller('v2-stock-other');
    const q = await product(other, 'دامن', [{ colorName: 'آبی', size: 'S', priceRial: '3000000' }]);
    const buyer = await t.login(nextPhone());
    const send = (items: unknown) =>
      http()
        .post(`/v1/me/shops/${s.slug}/orders`)
        .set(bearer(buyer.token))
        .send({ ...address, payment: 'ARRANGE', items });
    const tooMany = await send([
      { productId: p.id, variantId: p.variantIds[0], quantity: 2 },
    ]).expect(409);
    expect(tooMany.body).toMatchObject({ error: { code: 'ORDER_ITEM_UNAVAILABLE' } });
    await send([{ productId: q.id, variantId: q.variantIds[0], quantity: 1 }]).expect(404);
    await db.product.update({ where: { id: p.id }, data: { status: 'ARCHIVED' } });
    await send([{ productId: p.id, variantId: p.variantIds[0], quantity: 1 }]).expect(404);
    expect(await db.order.count({ where: { shopId: s.shopId } })).toBe(0);
  });

  it('pays online through the facilitator; a forged OK callback does not pay', async () => {
    const s = await newSeller('v2-online');
    const p = await product(s, 'مانتو', [{ colorName: 'کرم', size: 'M', priceRial: '20000000' }]);
    const buyer = await t.login(nextPhone());
    const res = await http()
      .post(`/v1/me/shops/${s.slug}/orders`)
      .set(bearer(buyer.token))
      .send({
        ...address,
        payment: 'ONLINE',
        items: [{ productId: p.id, variantId: p.variantIds[0], quantity: 1 }],
      })
      .expect(201);
    const { order, payUrl } = res.body as { order: OrderView; payUrl: string };
    expect(order.status).toBe('PENDING_PAYMENT');
    const authority = new URL(payUrl).pathname.split('/').pop() ?? '';
    // Not announced, and not in the seller's list, before it is paid.
    expect(await db.notification.count({ where: { userId: s.userId, kind: 'ORDER_PLACED' } })).toBe(
      0,
    );
    const list = await http().get(`/v1/shops/${s.shopId}/orders`).set(bearer(s.token)).expect(200);
    expect((list.body as { items: unknown[] }).items).toHaveLength(0);
    const asked = await http()
      .get(`/v1/shops/${s.shopId}/orders`)
      .query({ status: 'PENDING_PAYMENT' })
      .set(bearer(s.token))
      .expect(200);
    expect((asked.body as { items: unknown[] }).items).toHaveLength(0);
    await http().get(`/v1/shops/${s.shopId}/orders/${order.id}`).set(bearer(s.token)).expect(404);

    // Forged: Status=OK without paying at the facilitator.
    const forged = await http()
      .get('/v1/public/orders/payments/callback')
      .query({ Authority: authority, Status: 'OK' })
      .expect(302);
    expect(forged.headers.location).toContain('payment=failed');
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
      'PENDING_PAYMENT',
    );

    const done = await http()
      .post(`/v1/payments/fake/${authority}/complete`)
      .send({ result: 'OK' })
      .expect(200);
    const back = new URL((done.body as { callbackUrl: string }).callbackUrl);
    const cb = await http().get(`${back.pathname}${back.search}`).expect(302);
    expect(cb.headers.location).toContain(`/account/orders/${order.id}?payment=ok`);
    const row = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row).toMatchObject({
      status: 'PLACED',
      feeRial: 300_000n,
      sellerNetRial: 19_700_000n,
      settlement: 'PENDING',
    });
    expect(row.paidAt).not.toBeNull();
    // A replayed callback changes nothing and notifies once.
    await http().get(`${back.pathname}${back.search}`).expect(302);
    expect(await db.notification.count({ where: { userId: s.userId, kind: 'ORDER_PLACED' } })).toBe(
      1,
    );
    // Canceling a paid order owes the buyer a refund.
    await http()
      .post(`/v1/shops/${s.shopId}/orders/${order.id}/status`)
      .set(bearer(s.token))
      .send({ status: 'CANCELED' })
      .expect(200);
    expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      status: 'CANCELED',
      settlement: 'REFUND_DUE',
    });
  });

  it('caps the quantity of a variant after merging repeated lines', async () => {
    const s = await newSeller('v2-merge');
    const p = await product(s, 'شال', [{ colorName: 'آبی', size: 'F', priceRial: '1000000' }]);
    const buyer = await t.login(nextPhone());
    const line = { productId: p.id, variantId: p.variantIds[0], quantity: 3 };
    const res = await http()
      .post(`/v1/me/shops/${s.slug}/orders`)
      .set(bearer(buyer.token))
      .send({ ...address, payment: 'ARRANGE', items: [line, line] })
      .expect(400);
    expect(res.body).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    expect(await db.order.count({ where: { shopId: s.shopId } })).toBe(0);
  });

  it('moves forward only, by an EDITOR of the shop; the buyer sees it and rates it once', async () => {
    const s = await newSeller('v2-status');
    const p = await product(s, 'کت', [{ colorName: 'مشکی', size: 'L', priceRial: '30000000' }]);
    const buyer = await t.login(nextPhone());
    const res = await http()
      .post(`/v1/me/shops/${s.slug}/orders`)
      .set(bearer(buyer.token))
      .send({
        ...address,
        payment: 'ARRANGE',
        items: [{ productId: p.id, variantId: p.variantIds[0], quantity: 1 }],
      })
      .expect(201);
    const id = (res.body as { order: OrderView }).order.id;
    const move = (status: string) =>
      http()
        .post(`/v1/shops/${s.shopId}/orders/${id}/status`)
        .set(bearer(s.token))
        .send({ status });

    // Other buyers and other shops see nothing.
    const stranger = await t.login(nextPhone());
    await http().get(`/v1/me/orders/${id}`).set(bearer(stranger.token)).expect(404);
    const other = await newSeller('v2-status-other');
    await http().get(`/v1/shops/${other.shopId}/orders/${id}`).set(bearer(other.token)).expect(404);

    await move('DELIVERED').expect(409);
    const confirmed = await move('CONFIRMED').expect(200);
    expect((confirmed.body as OrderView).actions.next).toEqual(['SHIPPED', 'CANCELED']);
    // The buyer can no longer cancel a confirmed order.
    await http().post(`/v1/me/orders/${id}/cancel`).set(bearer(buyer.token)).send({}).expect(409);
    await http()
      .post(`/v1/me/orders/${id}/rating`)
      .set(bearer(buyer.token))
      .send({ stars: 5 })
      .expect(409);
    await move('SHIPPED').expect(200);
    await move('CANCELED').expect(409);
    await move('DELIVERED').expect(200);
    expect(
      await db.notification.count({ where: { userId: buyer.userId, kind: 'ORDER_STATUS' } }),
    ).toBe(3);

    const mine = await http().get(`/v1/me/orders/${id}`).set(bearer(buyer.token)).expect(200);
    expect((mine.body as OrderView).actions).toMatchObject({ rate: true, cancel: false });
    const rated = await http()
      .post(`/v1/me/orders/${id}/rating`)
      .set(bearer(buyer.token))
      .send({ stars: 4 })
      .expect(200);
    expect((rated.body as OrderView).rating).toBe(4);
    await http()
      .post(`/v1/me/orders/${id}/rating`)
      .set(bearer(buyer.token))
      .send({ stars: 1 })
      .expect(409);

    const list = await http().get('/v1/me/orders').set(bearer(buyer.token)).expect(200);
    expect((list.body as { items: { id: string }[] }).items.map((o) => o.id)).toEqual([id]);
  });

  it('lets the buyer cancel a placed order and keeps ordered variants', async () => {
    const s = await newSeller('v2-cancel');
    const p = await product(s, 'بلوز', [{ colorName: 'سبز', size: 'S', priceRial: '4000000' }]);
    const buyer = await t.login(nextPhone());
    const res = await http()
      .post(`/v1/me/shops/${s.slug}/orders`)
      .set(bearer(buyer.token))
      .send({
        ...address,
        payment: 'ARRANGE',
        items: [{ productId: p.id, variantId: p.variantIds[0], quantity: 1 }],
      })
      .expect(201);
    const id = (res.body as { order: OrderView }).order.id;
    const canceled = await http()
      .post(`/v1/me/orders/${id}/cancel`)
      .set(bearer(buyer.token))
      .send({})
      .expect(200);
    expect((canceled.body as OrderView).status).toBe('CANCELED');
    expect(
      await db.notification.count({ where: { userId: s.userId, kind: 'ORDER_CANCELED' } }),
    ).toBe(1);
    // Replacing the variants keeps the ordered one (deactivated, Decision Q68).
    await http()
      .put(`/v1/shops/${s.shopId}/products/${p.id}/variants`)
      .set(bearer(s.token))
      .send({ variants: [{ colorName: 'قرمز', size: 'S', priceRial: '4000000' }] })
      .expect(200);
    const kept = await db.variant.findUniqueOrThrow({ where: { id: p.variantIds[0] } });
    expect(kept.isAvailable).toBe(false);
  });
});

describe('buyer account (M2.6)', () => {
  it('keeps a wishlist across shops and drops unknown products', async () => {
    const s = await newSeller('v2-wish');
    const p = await product(s, 'پیراهن', [{ colorName: 'سفید', size: 'M', priceRial: '6000000' }]);
    const buyer = await t.login(nextPhone());
    const add = () =>
      http()
        .post('/v1/me/wishlist')
        .set(bearer(buyer.token))
        .send({ shopSlug: s.slug, productId: p.id });
    await add().expect(204);
    await add().expect(204);
    await http()
      .post('/v1/me/wishlist')
      .set(bearer(buyer.token))
      .send({ shopSlug: s.slug, productId: 'nope' })
      .expect(404);
    const ids = await http().get('/v1/me/wishlist/ids').set(bearer(buyer.token)).expect(200);
    expect(ids.body).toEqual({ productIds: [p.id] });
    const list = await http().get('/v1/me/wishlist').set(bearer(buyer.token)).expect(200);
    expect(list.body).toMatchObject({
      items: [
        {
          productId: p.id,
          title: 'پیراهن',
          minPriceRial: '6000000',
          available: true,
          shop: { slug: s.slug },
        },
      ],
    });
    await db.product.update({ where: { id: p.id }, data: { status: 'ARCHIVED' } });
    const after = await http().get('/v1/me/wishlist').set(bearer(buyer.token)).expect(200);
    expect(after.body).toMatchObject({ items: [{ productId: p.id, available: false }] });
    await http().delete(`/v1/me/wishlist/${p.id}`).set(bearer(buyer.token)).expect(204);
    expect(await db.wishlistItem.count({ where: { userId: buyer.userId } })).toBe(0);
  });

  it('saves the size profile only with consent: true and deletes it whole', async () => {
    const buyer = await t.login(nextPhone());
    const profile = { gender: 'FEMALE', heightCm: 165, waistCm: 70 };
    await http().put('/v1/me/size-profile').set(bearer(buyer.token)).send({ profile }).expect(400);
    await http()
      .put('/v1/me/size-profile')
      .set(bearer(buyer.token))
      .send({ consent: false, profile })
      .expect(400);
    expect(await db.buyerSizeProfile.count({ where: { userId: buyer.userId } })).toBe(0);
    const saved = await http()
      .put('/v1/me/size-profile')
      .set(bearer(buyer.token))
      .send({ consent: true, profile })
      .expect(200);
    expect(saved.body).toMatchObject({ profile });
    const other = await t.login(nextPhone());
    const theirs = await http().get('/v1/me/size-profile').set(bearer(other.token)).expect(200);
    expect(theirs.body).toEqual({ profile: null, consentAt: null });
    await http().delete('/v1/me/size-profile').set(bearer(buyer.token)).expect(204);
    expect(await db.buyerSizeProfile.count({ where: { userId: buyer.userId } })).toBe(0);
  });

  it('links a try-on session only on request and forgets it', async () => {
    const buyer = await t.login(nextPhone());
    const agent = request.agent(t.app.getHttpServer());
    const s = await newSeller('v2-tryon');
    await http()
      .patch(`/v1/shops/${s.shopId}`)
      .set(bearer(s.token))
      .send({ tryOnEnabled: true })
      .expect(200);
    await agent.post('/v1/public/tryon/session').send({ shopSlug: s.slug }).expect(200);
    const before = await http().get('/v1/me/tryon-history').set(bearer(buyer.token)).expect(200);
    expect(before.body).toEqual({ items: [], linkedSessions: 0 });
    const claim = await agent
      .post('/v1/me/tryon-history/claim')
      .set(bearer(buyer.token))
      .send({})
      .expect(200);
    expect(claim.body).toEqual({ linked: true });
    // Another account cannot take a linked session.
    const thief = await t.login(nextPhone());
    const stolen = await agent
      .post('/v1/me/tryon-history/claim')
      .set(bearer(thief.token))
      .send({})
      .expect(200);
    expect(stolen.body).toEqual({ linked: false });
    const after = await http().get('/v1/me/tryon-history').set(bearer(buyer.token)).expect(200);
    expect(after.body).toMatchObject({ linkedSessions: 1 });
    await http().delete('/v1/me/tryon-history').set(bearer(buyer.token)).expect(204);
    expect(await db.shopperSession.count({ where: { userId: buyer.userId } })).toBe(0);
  });
});

describe('directory and profile (M2.6)', () => {
  it('lists ACTIVE shops and shows an average only from three ratings', async () => {
    const s = await newSeller('v2-dir');
    const p = await product(s, 'شال', [{ colorName: 'زرد', size: 'FREE', priceRial: '2000000' }]);
    const draft = await t.login(nextPhone());
    await http()
      .post('/v1/shops')
      .set(bearer(draft.token))
      .send({ name: 'پیش‌نویس', slug: 'v2-dir-draft' })
      .expect(201);

    const rateOnce = async (stars: number) => {
      const buyer = await t.login(nextPhone());
      const res = await http()
        .post(`/v1/me/shops/${s.slug}/orders`)
        .set(bearer(buyer.token))
        .send({
          ...address,
          payment: 'ARRANGE',
          items: [{ productId: p.id, variantId: p.variantIds[0], quantity: 1 }],
        })
        .expect(201);
      const id = (res.body as { order: OrderView }).order.id;
      for (const st of ['CONFIRMED', 'SHIPPED', 'DELIVERED']) {
        await http()
          .post(`/v1/shops/${s.shopId}/orders/${id}/status`)
          .set(bearer(s.token))
          .send({ status: st })
          .expect(200);
      }
      await http()
        .post(`/v1/me/orders/${id}/rating`)
        .set(bearer(buyer.token))
        .send({ stars })
        .expect(200);
    };
    await rateOnce(5);
    await rateOnce(4);
    let profile = await http().get(`/v1/public/shops/${s.slug}/profile`).expect(200);
    expect(profile.body).toMatchObject({
      productCount: 1,
      rating: { count: 2, average: null },
      checkoutEnabled: true,
    });
    await rateOnce(3);
    profile = await http().get(`/v1/public/shops/${s.slug}/profile`).expect(200);
    expect(profile.body).toMatchObject({ rating: { count: 3, average: 4 } });

    const slugs: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await http()
        .get('/v1/public/shops')
        .query(cursor ? { cursor } : {})
        .expect(200);
      const body = page.body as { items: { slug: string }[]; nextCursor: string | null };
      slugs.push(...body.items.map((i) => i.slug));
      cursor = body.nextCursor;
    } while (cursor);
    expect(slugs).toContain(s.slug);
    expect(slugs).not.toContain('v2-dir-draft');
    await http().get('/v1/public/shops/v2-dir-draft/profile').expect(404);
  });
});

describe('domains (M2.6)', () => {
  it('maps subdomains of visible shops and verified custom domains only', async () => {
    const s = await newSeller('v2-domain');
    const resolve = (domain: string) => http().get('/v1/public/domains').query({ domain });
    expect((await resolve('v2-domain.stylist.test').expect(200)).body).toEqual({
      slug: 'v2-domain',
    });
    await resolve('www.stylist.test').expect(404);
    await resolve('nobody-here.stylist.test').expect(404);

    const editor = await t.login(nextPhone());
    await http()
      .post(`/v1/shops/${s.shopId}/members`)
      .set(bearer(s.token))
      .send({
        phone: (await db.user.findUniqueOrThrow({ where: { id: editor.userId } })).phone,
        role: 'EDITOR',
      })
      .expect(201);
    await http()
      .put(`/v1/shops/${s.shopId}/domain`)
      .set(bearer(editor.token))
      .send({ hostname: 'x.example.com' })
      .expect(403);
    await http()
      .put(`/v1/shops/${s.shopId}/domain`)
      .set(bearer(s.token))
      .send({ hostname: 'shop.stylist.test' })
      .expect(400);

    const put = await http()
      .put(`/v1/shops/${s.shopId}/domain`)
      .set(bearer(s.token))
      .send({ hostname: 'HTTPS://Shop.Example.com/' })
      .expect(200);
    const view = put.body as {
      domain: {
        hostname: string;
        txtName: string;
        txtValue: string;
        cnameTarget: string;
        verified: boolean;
      };
    };
    expect(view.domain).toMatchObject({
      hostname: 'shop.example.com',
      verified: false,
      txtName: '_stylist.shop.example.com',
      cnameTarget: 'v2-domain.stylist.test',
    });
    await resolve('shop.example.com').expect(404);

    const dns = t.app.get(DnsTxtResolver);
    const spy = vi.spyOn(dns, 'resolve').mockResolvedValueOnce(['something-else']);
    await http()
      .post(`/v1/shops/${s.shopId}/domain/verify`)
      .set(bearer(s.token))
      .send({})
      .expect(409);
    spy.mockResolvedValueOnce([view.domain.txtValue]);
    const ok = await http()
      .post(`/v1/shops/${s.shopId}/domain/verify`)
      .set(bearer(s.token))
      .send({})
      .expect(200);
    expect(ok.body).toMatchObject({ domain: { verified: true } });
    expect(spy).toHaveBeenCalledWith('_stylist.shop.example.com');
    expect((await resolve('shop.example.com').expect(200)).body).toEqual({ slug: 'v2-domain' });

    // The same hostname cannot be claimed by another shop.
    const other = await newSeller('v2-domain-other');
    await http()
      .put(`/v1/shops/${other.shopId}/domain`)
      .set(bearer(other.token))
      .send({ hostname: 'shop.example.com' })
      .expect(409);

    await http().delete(`/v1/shops/${s.shopId}/domain`).set(bearer(s.token)).expect(204);
    await resolve('shop.example.com').expect(404);
    spy.mockRestore();
  });
});
