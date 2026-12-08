// docs/phases/phase-4-long-term.md M4.2 (ADR 0037): the buyer's digital closet — delivered
// purchases are recorded automatically and once; a product link of a platform storefront and a
// visual-search photo add items; the closet is the caller's own; the stylist gets the owned slots;
// a trip is planned from it; the operator can stop the feature and measure it. Real Postgres.
import type { CapsuleResponse, ClosetItem, ClosetResponse, ProductView } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { ClosetService } from '../../src/modules/closet';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98939${String(6_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const code = (res: { body: unknown }) => (res.body as { error: { code: string } }).error.code;
const stamp = String(Date.now()).slice(-6);

let shop = { token: '', shopId: '', slug: `closet-${stamp}` };
const P: Record<string, string> = {};

async function product(title: string, categoryId: string, color: string): Promise<string> {
  const created = await http()
    .post(`/v1/shops/${shop.shopId}/products`)
    .set(bearer(shop.token))
    .send({ title, categoryId, gender: 'FEMALE' })
    .expect(201);
  const id = (created.body as ProductView).id;
  await http()
    .put(`/v1/shops/${shop.shopId}/products/${id}/variants`)
    .set(bearer(shop.token))
    .send({ variants: [{ colorName: color, size: 'M', priceRial: '18900000' }] })
    .expect(200);
  await db.media.create({
    data: {
      shopId: shop.shopId,
      productId: id,
      kind: 'ORIGINAL',
      status: 'PUBLISHED',
      storageKey: `shops/${shop.shopId}/media/${id}/original`,
      width: 600,
      height: 800,
      bytes: 1000,
      sha256: id,
    },
  });
  await http()
    .patch(`/v1/shops/${shop.shopId}/products/${id}`)
    .set(bearer(shop.token))
    .send({ status: 'ACTIVE' })
    .expect(200);
  return id;
}

/** A delivered order of the buyer (the checkout flow itself is covered by storefront-v2). */
async function delivered(userId: string, productId: string, status = 'DELIVERED') {
  const v = await db.variant.findFirstOrThrow({ where: { shopId: shop.shopId, productId } });
  const p = await db.product.findFirstOrThrow({ where: { id: productId } });
  const order = await db.order.create({
    data: {
      shopId: shop.shopId,
      userId,
      code: `CL${stamp}${String(++seq).padStart(2, '0')}`.slice(0, 12),
      status: status as 'DELIVERED',
      paymentMethod: 'ARRANGE',
      itemsRial: v.priceRial,
      totalRial: v.priceRial,
      recipientName: 'سارا محمدی',
      phone: '+989121112233',
      province: 'تهران',
      city: 'تهران',
      address: 'خیابان ولیعصر، کوچه نهم، پلاک ۱۲',
      postalCode: '1415913111',
    },
  });
  await db.orderItem.create({
    data: {
      orderId: order.id,
      shopId: shop.shopId,
      productId,
      variantId: v.id,
      title: p.title,
      colorName: v.colorName,
      size: v.size,
      unitPriceRial: v.priceRial,
      quantity: 1,
    },
  });
  return order;
}

const list = async (token: string) =>
  (await http().get('/v1/me/closet').set(bearer(token)).expect(200)).body as ClosetResponse;

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: 'پوشاک هالیدی', slug: shop.slug })
    .expect(201);
  shop = { ...shop, token: owner.token, shopId: (res.body as { id: string }).id };
  await http()
    .put(`/v1/shops/${shop.shopId}/channels`)
    .set(bearer(shop.token))
    .send({ channels: [{ type: 'WHATSAPP', value: '09121234567' }] })
    .expect(200);
  P.shirt = await product('پیراهن کتان سفید', 'top.shirt', 'سفید');
  P.jeans = await product('شلوار جین راسته', 'bottom.jeans', 'آبی');
  P.manteau = await product('مانتو کتان بلند', 'outer.manteau', 'مشکی');
  await http().post(`/v1/shops/${shop.shopId}/publish`).set(bearer(shop.token)).expect(200);
}, 120_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('M4.2 digital closet', () => {
  it('records delivered purchases automatically, once, and never undelivered ones', async () => {
    const buyer = await t.login(nextPhone());
    await delivered(buyer.userId, P.shirt ?? '');
    await delivered(buyer.userId, P.jeans ?? '', 'SHIPPED');
    const first = await list(buyer.token);
    expect(first.items.map((i) => [i.source, i.categoryId, i.slot, i.colorName])).toEqual([
      ['PURCHASE', 'top.shirt', 'TOP', 'سفید'],
    ]);
    expect(first.items[0]?.image?.w400).toMatch(/\.webp$|w400/);
    expect(first.ownedSlots).toEqual(['TOP']);
    // Opening it again records nothing twice.
    expect((await list(buyer.token)).items).toHaveLength(1);
  });

  it('adds a product by its storefront link; any other link is refused without reading it', async () => {
    const buyer = await t.login(nextPhone());
    const added = await http()
      .post('/v1/me/closet/link')
      .set(bearer(buyer.token))
      .send({ url: `https://stylist.test/s/${shop.slug}/p/${P.jeans ?? ''}` })
      .expect(201);
    expect((added.body as ClosetItem).slot).toBe('BOTTOM');
    const bad = await http()
      .post('/v1/me/closet/link')
      .set(bearer(buyer.token))
      .send({ url: 'https://www.digikala.com/product/dkp-123/' })
      .expect(400);
    expect(code(bad)).toBe('CLOSET_LINK_INVALID');
    const missing = await http()
      .post('/v1/me/closet/link')
      .set(bearer(buyer.token))
      .send({ url: `https://stylist.test/s/${shop.slug}/p/cnotaproduct00000` })
      .expect(400);
    expect(code(missing)).toBe('CLOSET_LINK_INVALID');
  });

  it('adds an item from a visual search: its category and the chosen colour, no photo', async () => {
    const buyer = await t.login(nextPhone());
    const vs = await db.visualSearch.create({
      data: {
        status: 'DONE',
        imageKey: null,
        garments: [{ box: [0, 0, 1, 1], category: 'outer.manteau', confidence: 0.9, vector: [1] }],
        model: 'fake-embedder-1',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const res = await http()
      .post('/v1/me/closet/photo')
      .set(bearer(buyer.token))
      .send({ visualSearchId: vs.id, garment: 0, colorName: 'کرم' })
      .expect(201);
    const item = res.body as ClosetItem;
    expect([item.source, item.slot, item.colorName, item.image]).toEqual([
      'PHOTO',
      'OUTER',
      'کرم',
      null,
    ]);
    const row = await db.closetItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(JSON.stringify(row)).not.toMatch(/visual\/|imageKey|https?:/);
  });

  it('is the caller own closet; another buyer can neither see nor delete it', async () => {
    const a = await t.login(nextPhone());
    const b = await t.login(nextPhone());
    const added = await http()
      .post('/v1/me/closet/link')
      .set(bearer(a.token))
      .send({ url: `/s/${shop.slug}/p/${P.shirt ?? ''}` })
      .expect(201);
    const id = (added.body as ClosetItem).id;
    expect((await list(b.token)).items).toEqual([]);
    const del = await http().delete(`/v1/me/closet/${id}`).set(bearer(b.token)).expect(404);
    expect(code(del)).toBe('CLOSET_ITEM_NOT_FOUND');
    await http().delete(`/v1/me/closet/${id}`).set(bearer(a.token)).expect(204);
    expect((await list(a.token)).items).toEqual([]);
    await http().get('/v1/me/closet').expect(401);
  });

  it('plans a cold trip and names the missing outer layer for the stylist', async () => {
    const buyer = await t.login(nextPhone());
    for (const id of [P.shirt, P.jeans]) {
      await http()
        .post('/v1/me/closet/link')
        .set(bearer(buyer.token))
        .send({ url: `/s/${shop.slug}/p/${id ?? ''}` })
        .expect(201);
    }
    const cold = (
      await http()
        .post('/v1/me/closet/capsule')
        .set(bearer(buyer.token))
        .send({ days: 3, climate: 'COLD', occasion: 'TRAVEL' })
        .expect(200)
    ).body as CapsuleResponse;
    expect(cold.missing).toEqual(['OUTER']);
    expect(cold.days).toHaveLength(3);
    expect(cold.pack).toHaveLength(2);
  });

  it('the operator stops the feature and measures the monthly return of closet users', async () => {
    const op = await t.login(nextPhone());
    const closet = t.app.get(ClosetService);
    await closet.setEnabled(false, op.userId, 'معیار ادامه برقرار نبود');
    const buyer = await t.login(nextPhone());
    const res = await http().get('/v1/me/closet').set(bearer(buyer.token)).expect(404);
    expect(code(res)).toBe('CLOSET_DISABLED');
    expect(
      await db.auditLog.count({
        where: { action: 'SETTINGS_CHANGED', targetId: 'closet.enabled', actorUserId: op.userId },
      }),
    ).toBe(1);
    await closet.setEnabled(true, op.userId, 'آزمون');
    // A visit this month (each refresh is a new auth session row): one buyer with a closet item,
    // one without.
    const withCloset = await t.login(nextPhone());
    await http()
      .post('/v1/me/closet/link')
      .set(bearer(withCloset.token))
      .send({ url: `/s/${shop.slug}/p/${P.shirt ?? ''}` })
      .expect(201);
    const without = await t.login(nextPhone());
    for (const u of [withCloset, without]) {
      await db.authSession.create({
        data: {
          userId: u.userId,
          familyId: `fam-${u.userId}`,
          tokenHash: `closet-test-${u.userId}`,
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });
    }
    const now = new Date();
    const month = `${String(now.getUTCFullYear())}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const m = await closet.metric(month);
    expect(m.closetUsers).toBeGreaterThan(0);
    expect(m.otherUsers).toBeGreaterThan(0);
    // Nobody can have come back next month yet.
    expect(m.closetReturned + m.otherReturned).toBe(0);
    expect(m.verdict).toBe('TOO_FEW');
  });
});
