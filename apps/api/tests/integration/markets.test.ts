// docs/phases/phase-3-intelligence.md M3.7 (ADR 0035): regional markets — the operator enables a
// market and a display rate, moves a shop before it has products; the storefront speaks the
// market's language and currency; payment, buyer try-on, feeds and the rial gateway wait for the
// market's review; search covers one market and understands its language. Real Postgres and
// OpenSearch.
import type { ProductView, PublicShop, SearchResponse } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { MarketsService } from '../../src/modules/markets';
import type { SearchIndexer } from '../../src/modules/search';
import { ShopsService } from '../../src/modules/shops';
import { type TestApp, startApp } from './app';
import { emptySearchIndex } from './search-isolation';

let t: TestApp;
let db: PrismaClient;
let indexer: SearchIndexer;
let seq = 0;
const nextPhone = () => `+98938${String(5_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const code = (res: { body: unknown }) => (res.body as { error: { code: string } }).error.code;
const markets = () => t.app.get(MarketsService);
const stamp = String(Date.now()).slice(-6);

interface Seller {
  token: string;
  userId: string;
  shopId: string;
  slug: string;
}

async function seller(slug: string): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `Butik ${slug}`, slug })
    .expect(201);
  const s = { ...owner, shopId: (res.body as { id: string }).id, slug };
  await http()
    .put(`/v1/shops/${s.shopId}/channels`)
    .set(bearer(s.token))
    .send({ channels: [{ type: 'WHATSAPP', value: '09121234567' }] })
    .expect(200);
  return s;
}

async function publish(s: Seller): Promise<void> {
  await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(s.token)).expect(200);
}

async function product(
  s: Seller,
  p: { title: string; categoryId: string; color: string; price: string },
): Promise<string> {
  const created = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title: p.title, categoryId: p.categoryId, gender: 'FEMALE' })
    .expect(201);
  const id = (created.body as ProductView).id;
  await http()
    .put(`/v1/shops/${s.shopId}/products/${id}/variants`)
    .set(bearer(s.token))
    .send({ variants: [{ colorName: p.color, size: 'M', priceRial: p.price }] })
    .expect(200);
  await db.media.create({
    data: {
      shopId: s.shopId,
      productId: id,
      kind: 'ORIGINAL',
      status: 'PUBLISHED',
      storageKey: `shops/${s.shopId}/media/${id}/original`,
      width: 600,
      height: 800,
      bytes: 1000,
      sha256: id,
    },
  });
  await http()
    .patch(`/v1/shops/${s.shopId}/products/${id}`)
    .set(bearer(s.token))
    .send({ status: 'ACTIVE' })
    .expect(200);
  return id;
}

async function sync(): Promise<void> {
  while ((await indexer.drain()) > 0) {
    // drain the whole outbox
  }
  await indexer.refresh();
}

const search = async (query: Record<string, string>): Promise<SearchResponse> =>
  (await http().get('/v1/public/search').query(query).expect(200)).body as SearchResponse;

let admin: { userId: string };
let tr: Seller;
let iq: Seller;
let ir: Seller;
const P: Record<string, string> = {};

beforeAll(async () => {
  t = await startApp({
    OPENSEARCH_URL: inject('opensearchUrl'),
    OPENSEARCH_INDEX_PREFIX: 'itest-markets',
    PUBLIC_MEDIA_BASE_URL: 'https://media.stylist.test/public-media',
  });
  db = createPrismaClient(inject('databaseUrl'));
  indexer = await emptySearchIndex(t.app, db);
  admin = await t.login(nextPhone());
  tr = await seller(`mkt-tr-${stamp}`);
  iq = await seller(`mkt-iq-${stamp}`);
  ir = await seller(`mkt-ir-${stamp}`);
}, 120_000);

afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

describe('M3.7 markets', () => {
  it('a shop moves only to an enabled market, before it has products, audited', async () => {
    await expect(
      markets().setShopMarket(tr.shopId, 'TR', admin.userId, 'برند ترکیه‌ای'),
    ).rejects.toMatchObject({ code: 'MARKET_NOT_ENABLED' });
    await markets().setEnabled('TR', true, admin.userId, 'بررسی حقوقی ترکیه انجام شد');
    await markets().setEnabled('IQ', true, admin.userId, 'بررسی حقوقی عراق انجام شد');
    await expect(markets().setRate('TRY', '25k', admin.userId, 'نرخ')).rejects.toMatchObject({
      code: 'MARKET_RATE_INVALID',
    });
    await markets().setRate('TRY', '25000', admin.userId, 'نرخ بازار آزاد');

    const moved = await markets().setShopMarket(tr.shopId, 'TR', admin.userId, 'برند ترکیه‌ای');
    expect(moved).toMatchObject({ before: 'IR', after: 'TR' });
    await markets().setShopMarket(iq.shopId, 'IQ', admin.userId, 'برند عراقی');
    const audit = await db.auditLog.findFirst({
      where: { action: 'SHOP_MARKET_CHANGED', targetId: tr.shopId },
    });
    expect(audit?.actorUserId).toBe(admin.userId);
    expect(
      await db.auditLog.count({ where: { action: 'MARKET_RATE_SET', targetId: 'TRY' } }),
    ).toBeGreaterThanOrEqual(1);

    // Its amounts are now kuruş: with a product the market is locked.
    P.dress = await product(tr, {
      title: 'Kırmızı pamuklu elbise',
      categoryId: 'one.dress',
      color: 'Kırmızı',
      price: '149990',
    });
    await expect(
      markets().setShopMarket(tr.shopId, 'IR', admin.userId, 'برگشت'),
    ).rejects.toMatchObject({ code: 'MARKET_LOCKED' });
  });

  it('the storefront speaks the market language and currency, with approximate display rates', async () => {
    await publish(tr);
    const shop = (await http().get(`/v1/public/shops/${tr.slug}`).expect(200)).body as PublicShop;
    expect(shop).toMatchObject({ market: 'TR', locale: 'tr', currency: 'TRY' });
    expect(shop.display.currencies).toEqual(['TRY', 'IRR']);
    expect(shop.display.rates.TRY?.rialPerUnit).toBe('25000');
  });

  it('payment, buyer try-on, feeds and the rial gateway wait for the market review', async () => {
    for (const field of ['checkoutEnabled', 'tryOnEnabled'] as const) {
      const res = await http()
        .patch(`/v1/shops/${tr.shopId}`)
        .set(bearer(tr.token))
        .send({ [field]: true })
        .expect(403);
      expect(code(res)).toBe('MARKET_FEATURE_UNAVAILABLE');
    }
    await expect(
      t.app
        .get(ShopsService)
        .setFeedExport({ shopId: tr.shopId, userId: tr.userId, role: 'OWNER' }, true),
    ).rejects.toMatchObject({ code: 'MARKET_FEATURE_UNAVAILABLE' });
    const pay = await http()
      .post(`/v1/shops/${tr.shopId}/payments`)
      .set(bearer(tr.token))
      .set('Idempotency-Key', `mkt-${stamp}`)
      .send({ packageId: 'starter' })
      .expect(403);
    expect(code(pay)).toBe('MARKET_FEATURE_UNAVAILABLE');
    // The buyer account (Iranian SMS OTP): no wishlist on a shop outside Iran.
    const buyer = await t.login(nextPhone());
    const wish = await http()
      .post('/v1/me/wishlist')
      .set(bearer(buyer.token))
      .send({ shopSlug: tr.slug, productId: P.dress })
      .expect(403);
    expect(code(wish)).toBe('MARKET_FEATURE_UNAVAILABLE');
    // The database refuses it too.
    await expect(
      db.shop.update({ where: { id: tr.shopId }, data: { checkoutEnabled: true } }),
    ).rejects.toThrow(/shops_market_features_check/);
  });

  it('moving a shop with checkout on switches the features off in the same change', async () => {
    await http()
      .patch(`/v1/shops/${ir.shopId}`)
      .set(bearer(ir.token))
      .send({ checkoutEnabled: true, tryOnEnabled: true })
      .expect(200);
    const r = await markets().setShopMarket(ir.shopId, 'TR', admin.userId, 'جابه‌جایی آزمایشی');
    expect(r.switchedOff.sort()).toEqual(['checkoutEnabled', 'tryOnEnabled']);
    await markets().setShopMarket(ir.shopId, 'IR', admin.userId, 'بازگشت');
  });

  it('a CSV is read in the shop currency (lira with kuruş)', async () => {
    const csv = [
      'product_ref,title,category,gender,color,size,price_toman,stock',
      'K1,Keten pantolon,bottom.trousers,FEMALE,Lacivert,M,"1.250,50",3',
    ].join('\n');
    const res = await http()
      .post(`/v1/shops/${tr.shopId}/products/import-csv`)
      .set(bearer(tr.token))
      .attach('file', Buffer.from(csv, 'utf8'), 'products.csv')
      .expect(200);
    const [id] = (res.body as { productIds: string[] }).productIds;
    const v = await db.variant.findFirst({ where: { productId: id ?? 'none' } });
    expect(v?.priceRial).toBe(125_050n);
  });

  it('search covers one market and understands its language', async () => {
    await publish(iq);
    P.abaya = await product(iq, {
      title: 'فستان قطن صيفي',
      categoryId: 'one.dress',
      color: 'أحمر',
      price: '45000',
    });
    await sync();

    const turkish = await search({ q: 'kırmızı elbise', market: 'TR' });
    expect(turkish.items.map((i) => i.productId)).toContain(P.dress);
    expect(turkish.parsed).toMatchObject({ category: 'one.dress', color: 'قرمز' });
    expect(turkish.currency).toBe('TRY');
    expect(turkish.items.find((i) => i.productId === P.dress)?.minPriceRial).toBe('149990');
    // Free Turkish text through the Turkish analyzer.
    expect((await search({ q: 'pamuklu', market: 'TR' })).items.map((i) => i.productId)).toContain(
      P.dress,
    );
    const arabic = await search({ q: 'فستان أحمر', market: 'IQ' });
    expect(arabic.items.map((i) => i.productId)).toContain(P.abaya);
    expect(arabic.items.map((i) => i.productId)).not.toContain(P.dress);
    expect(arabic.currency).toBe('IQD');
    // The Iranian search (the default) never shows another market's products or amounts.
    const iran = await search({ q: 'پیراهن زنانه یک‌تکه قرمز' });
    expect(iran.currency).toBe('IRR');
    expect(iran.items.map((i) => i.productId)).not.toContain(P.dress);
    expect(iran.items.map((i) => i.productId)).not.toContain(P.abaya);
  });
});
