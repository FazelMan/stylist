// docs/phases/phase-1-mvp.md M1.4: public storefront API, shop publishing and image publication
// (Decisions Q72, Q73) against real Postgres, Redis, MinIO and the real Python worker.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type {
  PublicProduct,
  PublicProductCard,
  PublicShop,
  ProductView,
  ShopView,
  SocialKit,
} from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

const JPEG = readFileSync(path.join(__dirname, '../fixtures/garment-600x800.jpg'));

let t: TestApp;
let db: PrismaClient;
let s3: S3Client;
let seq = 0;
const nextPhone = () => `+98937${String(1_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const worker = () => drainWorker(inject('databaseUrl'), inject('s3Endpoint'));

interface Seller {
  token: string;
  shopId: string;
  slug: string;
}

async function newSeller(slug: string, channels = true): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  const s = { token: owner.token, shopId: (res.body as { id: string }).id, slug };
  if (channels) {
    await http()
      .put(`/v1/shops/${s.shopId}/channels`)
      .set(bearer(s.token))
      .send({
        channels: [
          { type: 'WHATSAPP', value: '09121234567' },
          { type: 'TELEGRAM', value: 'shop_channel' },
          { type: 'BALE', value: 'shop_bale', enabled: false },
        ],
      })
      .expect(200);
  }
  return s;
}

async function exists(bucket: string, key: string): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}

async function upload(s: Seller, productId: string): Promise<string> {
  const signed = await http()
    .post(`/v1/shops/${s.shopId}/media/upload-url`)
    .set(bearer(s.token))
    .send({ contentType: 'image/jpeg', bytes: JPEG.length, productId })
    .expect(201);
  const { uploadUrl, headers, mediaId } = signed.body as {
    uploadUrl: string;
    headers: Record<string, string>;
    mediaId: string;
  };
  expect((await fetch(uploadUrl, { method: 'PUT', headers, body: JPEG })).status).toBe(200);
  await http()
    .post(`/v1/shops/${s.shopId}/media/${mediaId}/complete`)
    .set(bearer(s.token))
    .expect(200);
  return mediaId;
}

/** A product with variants and one processed image, in the given status. */
async function product(
  s: Seller,
  title: string,
  categoryId: string,
  variants: { colorName: string; size: string; priceRial: string; isAvailable?: boolean }[],
  status: 'DRAFT' | 'ACTIVE' = 'ACTIVE',
): Promise<{ id: string; mediaId: string }> {
  const created = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title, categoryId, gender: 'FEMALE' })
    .expect(201);
  const id = (created.body as ProductView).id;
  await http()
    .put(`/v1/shops/${s.shopId}/products/${id}/variants`)
    .set(bearer(s.token))
    .send({ variants })
    .expect(200);
  const mediaId = await upload(s, id);
  await worker();
  await http()
    .patch(`/v1/shops/${s.shopId}/media/${mediaId}`)
    .set(bearer(s.token))
    .send({ colorName: variants[0]?.colorName ?? null })
    .expect(200);
  if (status === 'ACTIVE') {
    await http()
      .patch(`/v1/shops/${s.shopId}/products/${id}`)
      .set(bearer(s.token))
      .send({ status: 'ACTIVE' })
      .expect(200);
  }
  return { id, mediaId };
}

const pub = (p: string) => http().get(`/v1/public${p}`);

beforeAll(async () => {
  t = await startApp({
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: inject('s3Endpoint'),
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
    PUBLIC_MEDIA_BASE_URL: 'https://media.stylist.test/public-media',
    ORDER_INTENT_LIMIT_PER_IP: '1000',
  });
  db = createPrismaClient(inject('databaseUrl'));
  s3 = new S3Client({
    endpoint: inject('s3Endpoint'),
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: S3_TEST_USER, secretAccessKey: S3_TEST_PASSWORD },
  });
}, 120_000);

afterAll(async () => {
  s3.destroy();
  await db.$disconnect();
  await t.app.close();
});

describe('publishing a shop (Decision Q72)', () => {
  it('a DRAFT shop is not public; publishing needs an enabled channel and the OWNER', async () => {
    const s = await newSeller('sf-draft', false);
    await pub(`/shops/${s.slug}`).expect(404);
    const noChannel = await http()
      .post(`/v1/shops/${s.shopId}/publish`)
      .set(bearer(s.token))
      .expect(409);
    expect(noChannel.body).toMatchObject({ error: { code: 'SHOP_NO_CHANNEL' } });

    await http()
      .put(`/v1/shops/${s.shopId}/channels`)
      .set(bearer(s.token))
      .send({ channels: [{ type: 'PHONE', value: '09121234567' }] })
      .expect(200);
    const editor = await t.login(nextPhone());
    await db.shopMember.create({
      data: { shopId: s.shopId, userId: editor.userId, role: 'EDITOR' },
    });
    await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(editor.token)).expect(403);

    const published = await http()
      .post(`/v1/shops/${s.shopId}/publish`)
      .set(bearer(s.token))
      .expect(200);
    expect((published.body as ShopView).status).toBe('ACTIVE');
    await pub(`/shops/${s.slug}`).expect(200);
    expect(await db.auditLog.count({ where: { shopId: s.shopId, action: 'SHOP_PUBLISHED' } })).toBe(
      1,
    );

    await http().post(`/v1/shops/${s.shopId}/unpublish`).set(bearer(s.token)).expect(200);
    await pub(`/shops/${s.slug}`).expect(404);
  });

  it('a SUSPENDED shop shows only the inactive notice and cannot be republished by its owner', async () => {
    const s = await newSeller('sf-suspended');
    await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(s.token)).expect(200);
    const p = await product(s, 'مانتو', 'outer.manteau', [
      { colorName: 'مشکی', size: 'M', priceRial: '9000000' },
    ]);
    await db.shop.update({ where: { id: s.shopId }, data: { status: 'SUSPENDED' } });
    const shop = (await pub(`/shops/${s.slug}`).expect(200)).body as PublicShop;
    expect(shop).toMatchObject({ status: 'SUSPENDED', channels: [], categories: [] });
    await pub(`/shops/${s.slug}/products`).expect(404);
    await pub(`/shops/${s.slug}/products/${p.id}`).expect(404);
    const again = await http()
      .post(`/v1/shops/${s.shopId}/publish`)
      .set(bearer(s.token))
      .expect(409);
    expect(again.body).toMatchObject({ error: { code: 'SHOP_SUSPENDED' } });
  });
});

describe('public storefront API', () => {
  let s: Seller;
  let jeans: { id: string; mediaId: string };
  let skirt: { id: string; mediaId: string };
  let coat: { id: string; mediaId: string };
  let draft: { id: string; mediaId: string };

  beforeAll(async () => {
    s = await newSeller('sf-main');
    await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(s.token)).expect(200);
    jeans = await product(s, 'شلوار جین راسته', 'bottom.jeans', [
      { colorName: 'آبی', size: '38', priceRial: '12500000' },
      { colorName: 'آبی', size: '40', priceRial: '13900000' },
      { colorName: 'مشکی', size: '38', priceRial: '12500000', isAvailable: false },
    ]);
    skirt = await product(s, 'دامن پلیسه', 'bottom.skirt', [
      { colorName: 'کرم', size: 'M', priceRial: '6500000' },
    ]);
    coat = await product(s, 'پالتو بلند', 'outer.coat', [
      { colorName: 'مشکی', size: 'L', priceRial: '30000000' },
    ]);
    draft = await product(
      s,
      'پیش‌نویس',
      'bottom.jeans',
      [{ colorName: 'آبی', size: '38', priceRial: '1000000' }],
      'DRAFT',
    );
  }, 180_000);

  it('activation publishes WebP copies to public-media; the original stays private', async () => {
    const row = await db.media.findUniqueOrThrow({ where: { id: jeans.mediaId } });
    expect(row.status).toBe('PUBLISHED');
    const prefix = `shops/${s.shopId}/p/${jeans.mediaId}/`;
    expect(await exists('public-media', `${prefix}w400.webp`)).toBe(true);
    expect(await exists('public-media', `${prefix}w1200.webp`)).toBe(true);
    expect(await exists('public-media', `${prefix}original.jpg`)).toBe(false);
    const draftRow = await db.media.findUniqueOrThrow({ where: { id: draft.mediaId } });
    expect(draftRow.status).toBe('APPROVED');
    expect(await exists('public-media', `shops/${s.shopId}/p/${draft.mediaId}/w400.webp`)).toBe(
      false,
    );
  });

  it('shop: profile, enabled channels and filter facets, cacheable', async () => {
    const res = await pub(`/shops/${s.slug.toUpperCase()}`).expect(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60, stale-while-revalidate=300');
    const shop = res.body as PublicShop;
    expect(shop).toMatchObject({ slug: 'sf-main', status: 'ACTIVE' });
    expect(shop.channels.map((c) => c.type)).toEqual(['WHATSAPP', 'TELEGRAM']);
    expect(shop.channels[0]?.link).toBe('https://wa.me/989121234567');
    expect(shop.categories.map((c) => c.id).sort()).toEqual([
      'bottom.jeans',
      'bottom.skirt',
      'outer.coat',
    ]);
    // The unavailable black jeans and the draft product add nothing.
    expect(shop.colors.sort()).toEqual(['آبی', 'مشکی', 'کرم'].sort());
    expect(shop.sizes).toEqual(['M', 'L', '38', '40']);
    expect(JSON.stringify(shop)).not.toContain(s.shopId);
  });

  const titles = (res: request.Response) =>
    (res.body as { items: PublicProductCard[] }).items.map((i) => i.title);

  it('lists ACTIVE products only, with the lowest available price (Decision Q76)', async () => {
    const res = await pub(`/shops/${s.slug}/products`).expect(200);
    expect(titles(res)).toEqual(['پالتو بلند', 'دامن پلیسه', 'شلوار جین راسته']);
    const card = (res.body as { items: PublicProductCard[] }).items[2];
    expect(card).toMatchObject({ minPriceRial: '12500000', priceVaries: true, colors: ['آبی'] });
    expect(card?.image?.w400).toBe(
      `https://media.stylist.test/public-media/shops/${s.shopId}/p/${jeans.mediaId}/w400.webp`,
    );
    expect(JSON.stringify(res.body)).not.toMatch(/X-Amz|shop-private|پیش‌نویس/);
  });

  it('sorts by price both ways and pages with a stable cursor', async () => {
    expect(titles(await pub(`/shops/${s.slug}/products?sort=price_asc`).expect(200))).toEqual([
      'دامن پلیسه',
      'شلوار جین راسته',
      'پالتو بلند',
    ]);
    expect(titles(await pub(`/shops/${s.slug}/products?sort=price_desc`).expect(200))).toEqual([
      'پالتو بلند',
      'شلوار جین راسته',
      'دامن پلیسه',
    ]);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const q: string = cursor ? `&cursor=${cursor}` : '';
      const page = await pub(`/shops/${s.slug}/products?sort=price_asc&limit=1${q}`).expect(200);
      const body = page.body as { items: PublicProductCard[]; nextCursor: string | null };
      seen.push(...body.items.map((i) => i.title));
      cursor = body.nextCursor;
    } while (cursor);
    expect(seen).toEqual(['دامن پلیسه', 'شلوار جین راسته', 'پالتو بلند']);
    await pub(`/shops/${s.slug}/products?cursor=garbage`).expect(400);
  });

  it('filters by category (with children), available color and size, and price range', async () => {
    expect(titles(await pub(`/shops/${s.slug}/products?category=bottom`))).toEqual([
      'دامن پلیسه',
      'شلوار جین راسته',
    ]);
    const color = encodeURIComponent('مشکی');
    // Black jeans are not available: only the coat is black.
    expect(titles(await pub(`/shops/${s.slug}/products?color=${color}`))).toEqual(['پالتو بلند']);
    expect(titles(await pub(`/shops/${s.slug}/products?size=40`))).toEqual(['شلوار جین راسته']);
    expect(
      titles(
        await pub(`/shops/${s.slug}/products?min=7000000&max=${encodeURIComponent('۲۰۰۰۰۰۰۰')}`),
      ),
    ).toEqual(['شلوار جین راسته']);
  });

  it('product page: public images, variants, category keys and merchant attributes only', async () => {
    await http()
      .put(`/v1/shops/${s.shopId}/products/${jeans.id}/attributes`)
      .set(bearer(s.token))
      .send({ attributes: { fit: 'SLIM' } })
      .expect(200);
    await db.productAttribute.create({
      data: {
        shopId: s.shopId,
        productId: jeans.id,
        key: 'pattern',
        value: 'SOLID',
        source: 'AI_EXTRACTED',
        confidence: 0.95,
      },
    });
    const res = await pub(`/shops/${s.slug}/products/${jeans.id}`).expect(200);
    const p = res.body as PublicProduct;
    expect(p).toMatchObject({
      title: 'شلوار جین راسته',
      categoryName: 'شلوار جین',
      minPriceRial: '12500000',
      maxPriceRial: '13900000',
      showAiBadge: false,
      measurementKeys: ['waist_flat', 'hip_flat', 'inseam', 'leg_opening_flat', 'rise'],
      sizes: ['38', '40'],
    });
    expect(p.images).toHaveLength(1);
    expect(p.images[0]).toMatchObject({ colorName: 'آبی', aiGenerated: false });
    expect(p.variants.find((v) => v.colorName === 'مشکی')?.available).toBe(false);
    // Decision Q77: an AI attribute is not shown, even with high confidence.
    expect(p.attributes).toEqual([{ key: 'fit', value: 'SLIM' }]);
    expect(JSON.stringify(p)).not.toMatch(/X-Amz|shop-private/);
  });

  it('the seller’s AI-badge setting reaches the product page (Decision Q10)', async () => {
    await http()
      .patch(`/v1/shops/${s.shopId}`)
      .set(bearer(s.token))
      .send({ showAiBadgeOnProductPhotos: true })
      .expect(200);
    const p = (await pub(`/shops/${s.slug}/products/${skirt.id}`).expect(200))
      .body as PublicProduct;
    expect(p.showAiBadge).toBe(true);
  });

  it('drafts, archived products and other shops’ products are 404', async () => {
    await pub(`/shops/${s.slug}/products/${draft.id}`).expect(404);
    const other = await newSeller('sf-other');
    await http().post(`/v1/shops/${other.shopId}/publish`).set(bearer(other.token)).expect(200);
    const theirs = await product(other, 'محصول دیگر', 'outer.coat', [
      { colorName: 'سبز', size: 'M', priceRial: '5000000' },
    ]);
    await pub(`/shops/${s.slug}/products/${theirs.id}`).expect(404);
    await pub(`/shops/${other.slug}/products/${jeans.id}`).expect(404);
  });

  it('a new image of an ACTIVE product is published by the worker right away', async () => {
    const mediaId = await upload(s, coat.id);
    await worker();
    const row = await db.media.findUniqueOrThrow({ where: { id: mediaId } });
    expect(row.status).toBe('PUBLISHED');
    expect(await exists('public-media', `shops/${s.shopId}/p/${mediaId}/w1200.webp`)).toBe(true);
    const p = (await pub(`/shops/${s.slug}/products/${coat.id}`).expect(200)).body as PublicProduct;
    expect(p.images.map((i) => i.id)).toEqual([coat.mediaId, mediaId]);
  });

  it('social kit: signed 1:1 and 9:16 crops of each image (task 5)', async () => {
    const res = await http()
      .get(`/v1/shops/${s.shopId}/products/${jeans.id}/social-kit`)
      .set(bearer(s.token))
      .expect(200);
    const kit = res.body as SocialKit;
    expect(kit.images).toHaveLength(1);
    expect(kit.images[0]?.square).toContain(`shops/${s.shopId}/media/${jeans.mediaId}/square.jpg`);
    expect(kit.images[0]?.square).toContain('X-Amz-Expires=600');
    const square = await fetch(kit.images[0]?.square ?? '');
    expect(square.status).toBe(200);
    expect(square.headers.get('content-type')).toBe('image/jpeg');
  });

  it('sitemap lists the ACTIVE products', async () => {
    const res = await pub(`/shops/${s.slug}/sitemap`).expect(200);
    const ids = (res.body as { products: { id: string }[] }).products.map((p) => p.id);
    expect(ids.sort()).toEqual([jeans.id, skirt.id, coat.id].sort());
  });

  describe('order intents (task 2)', () => {
    const send = (body: Record<string, unknown>) =>
      http().post('/v1/public/order-intents').send(body);

    it('records the click without personal data', async () => {
      const variantId = (
        await db.variant.findFirstOrThrow({ where: { productId: jeans.id, size: '40' } })
      ).id;
      const res = await send({
        shopSlug: s.slug,
        productId: jeans.id,
        variantId,
        channel: 'WHATSAPP',
        phone: '09120000000',
      }).expect(201);
      const row = await db.orderIntent.findUniqueOrThrow({
        where: { id: (res.body as { id: string }).id },
      });
      expect(row).toMatchObject({
        shopId: s.shopId,
        productId: jeans.id,
        variantId,
        channel: 'WHATSAPP',
        sessionId: null,
        afterTryOn: false,
      });
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('refuses disabled channels, drafts, other shops’ products and foreign variants', async () => {
      const before = await db.orderIntent.count();
      expect(
        (await send({ shopSlug: s.slug, productId: jeans.id, channel: 'BALE' }).expect(400)).body,
      ).toMatchObject({ error: { code: 'ORDER_CHANNEL_UNAVAILABLE' } });
      await send({ shopSlug: s.slug, productId: draft.id, channel: 'WHATSAPP' }).expect(404);
      const foreignVariant = await db.variant.findFirstOrThrow({ where: { productId: skirt.id } });
      await send({
        shopSlug: s.slug,
        productId: jeans.id,
        variantId: foreignVariant.id,
        channel: 'WHATSAPP',
      }).expect(400);
      const other = await db.product.findFirstOrThrow({ where: { title: 'محصول دیگر' } });
      await send({ shopSlug: s.slug, productId: other.id, channel: 'WHATSAPP' }).expect(404);
      expect(await db.orderIntent.count()).toBe(before);
    });

    // Behind the Next.js /v1 rewrite (and nginx in production) every request reaches the API from
    // the proxy; with TRUST_PROXY_HOPS set, the limit counts each buyer's own address.
    it('the per-IP limit counts each buyer behind the proxy separately (429 RATE_LIMITED)', async () => {
      const proxied = await startApp({ TRUST_PROXY_HOPS: '1', ORDER_INTENT_LIMIT_PER_IP: '2' });
      try {
        await proxied.flushRedis();
        const click = (ip: string) =>
          request(proxied.app.getHttpServer())
            .post('/v1/public/order-intents')
            .set('X-Forwarded-For', ip)
            .send({ shopSlug: s.slug, productId: jeans.id, channel: 'WHATSAPP' });
        await click('203.0.113.10').expect(201);
        await click('203.0.113.10').expect(201);
        expect((await click('203.0.113.10').expect(429)).body).toMatchObject({
          error: { code: 'RATE_LIMITED' },
        });
        await click('203.0.113.11').expect(201);
      } finally {
        await proxied.flushRedis();
        await proxied.app.close();
      }
    });
  });

  it('archiving unpublishes: the public copies are deleted and the page is gone', async () => {
    await http()
      .delete(`/v1/shops/${s.shopId}/products/${skirt.id}`)
      .set(bearer(s.token))
      .expect(200);
    const row = await db.media.findUniqueOrThrow({ where: { id: skirt.mediaId } });
    expect(row.status).toBe('APPROVED');
    expect(await exists('public-media', `shops/${s.shopId}/p/${skirt.mediaId}/w400.webp`)).toBe(
      false,
    );
    expect(await exists('shop-private', `shops/${s.shopId}/media/${skirt.mediaId}/w400.webp`)).toBe(
      true,
    );
    await pub(`/shops/${s.slug}/products/${skirt.id}`).expect(404);
  });

  it('deleting a published image removes its public copy', async () => {
    await http()
      .delete(`/v1/shops/${s.shopId}/media/${coat.mediaId}`)
      .set(bearer(s.token))
      .expect(204);
    expect(await exists('public-media', `shops/${s.shopId}/p/${coat.mediaId}/w400.webp`)).toBe(
      false,
    );
  });
});

describe('«با چی ست کنم؟» (M2.4)', () => {
  it('every outfit holds only available products with available sizes, from this shop', async () => {
    const s = await newSeller('outfits-shop');
    await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(s.token)).expect(200);
    const tee = await product(s, 'تی‌شرت سفید', 'top.tshirt', [
      { colorName: 'سفید', size: 'M', priceRial: '5000000' },
      { colorName: 'قرمز', size: 'M', priceRial: '5000000', isAvailable: false },
    ]);
    const jeans = await product(s, 'جین آبی', 'bottom.jeans', [
      { colorName: 'آبی جین', size: '38', priceRial: '9000000' },
      { colorName: 'آبی جین', size: '40', priceRial: '9000000', isAvailable: false },
    ]);
    const skirt = await product(s, 'دامن مشکی', 'bottom.skirt', [
      { colorName: 'مشکی', size: 'S', priceRial: '7000000' },
    ]);
    const jacket = await product(s, 'کت کرم', 'outer.jacket', [
      { colorName: 'کرم', size: 'M', priceRial: '15000000' },
    ]);
    // Not eligible: nothing available, a draft, and another shop's product.
    const soldOut = await product(s, 'شلوار تمام‌شده', 'bottom.trousers', [
      { colorName: 'مشکی', size: 'M', priceRial: '8000000' },
    ]);
    // Sold out after it went live: stock 0.
    await http()
      .put(`/v1/shops/${s.shopId}/products/${soldOut.id}/variants`)
      .set(bearer(s.token))
      .send({ variants: [{ colorName: 'مشکی', size: 'M', priceRial: '8000000', stock: 0 }] })
      .expect(200);
    const draft = await product(
      s,
      'شلوار پیش‌نویس',
      'bottom.trousers',
      [{ colorName: 'مشکی', size: 'M', priceRial: '8000000' }],
      'DRAFT',
    );
    const archived = await product(s, 'شلوار آرشیوی', 'bottom.trousers', [
      { colorName: 'مشکی', size: 'M', priceRial: '8000000' },
    ]);
    await http()
      .delete(`/v1/shops/${s.shopId}/products/${archived.id}`)
      .set(bearer(s.token))
      .expect((r) => {
        expect(r.status).toBeLessThan(300);
      });
    // A kids piece never joins an adult outfit.
    const kids = await product(s, 'شلوار بچگانه', 'bottom.trousers', [
      { colorName: 'مشکی', size: '6', priceRial: '4000000' },
    ]);
    await db.product.update({ where: { id: kids.id }, data: { ageGroup: 'KIDS' } });
    const other = await newSeller('outfits-other');
    await http().post(`/v1/shops/${other.shopId}/publish`).set(bearer(other.token)).expect(200);
    const foreign = await product(other, 'شلوار دیگری', 'bottom.trousers', [
      { colorName: 'مشکی', size: 'M', priceRial: '8000000' },
    ]);

    const res = await pub(`/shops/${s.slug}/products/${tee.id}/outfits`).expect(200);
    const { outfits } = res.body as {
      outfits: {
        items: { productId: string; color: string; sizes: string[]; image: unknown }[];
        facts: string[];
        totalRial: string;
      }[];
    };
    expect(outfits.length).toBeGreaterThanOrEqual(2);
    expect(outfits.length).toBeLessThanOrEqual(3);
    const allowed = new Set([tee.id, jeans.id, skirt.id, jacket.id]);
    for (const o of outfits) {
      expect(o.items[0]?.productId).toBe(tee.id);
      expect(o.items[0]?.color).toBe('سفید');
      for (const item of o.items) {
        expect(allowed.has(item.productId)).toBe(true);
        expect(item.sizes.length).toBeGreaterThan(0);
        expect(item.image).not.toBeNull();
      }
      expect(BigInt(o.totalRial)).toBeGreaterThan(0n);
    }
    const ids = outfits.flatMap((o) => o.items.map((i) => i.productId));
    for (const bad of [soldOut.id, draft.id, foreign.id, archived.id, kids.id]) {
      expect(ids).not.toContain(bad);
    }
    // ?color= picks the anchor color; an unavailable one falls back to an available color.
    const red = await pub(
      `/shops/${s.slug}/products/${tee.id}/outfits?color=${encodeURIComponent('قرمز')}`,
    ).expect(200);
    for (const o of (red.body as { outfits: { items: { color: string }[] }[] }).outfits) {
      expect(o.items[0]?.color).toBe('سفید');
    }
    // The jeans size 40 is not orderable.
    const jeansItem = outfits.flatMap((o) => o.items).find((i) => i.productId === jeans.id);
    if (jeansItem) expect(jeansItem.sizes).toEqual(['38']);

    // Every available item, checked against the database: an available variant in that color
    // and size really exists.
    for (const item of outfits.flatMap((o) => o.items)) {
      for (const size of item.sizes) {
        const v = await db.variant.findFirst({
          where: { productId: item.productId, colorName: item.color, size, isAvailable: true },
        });
        expect(v).not.toBeNull();
      }
    }

    // A sold-out anchor has no outfits; a draft or unknown product is not found.
    await pub(`/shops/${s.slug}/products/${soldOut.id}/outfits`)
      .expect(200)
      .expect((r) => {
        expect((r.body as { outfits: unknown[] }).outfits).toEqual([]);
      });
    await pub(`/shops/${s.slug}/products/${draft.id}/outfits`).expect(404);
    await pub(`/shops/${s.slug}/products/${foreign.id}/outfits`).expect(404);

    // Feedback: STYLIST with coded reasons, ids only.
    await http()
      .post('/v1/public/outfit-feedback')
      .send({
        shopSlug: s.slug,
        productId: tee.id,
        itemIds: outfits[0]?.items.map((i) => i.productId),
        helpful: false,
        reasons: ['COLORS_CLASH'],
      })
      .expect(204);
    await http()
      .post('/v1/public/outfit-feedback')
      .send({
        shopSlug: s.slug,
        productId: tee.id,
        itemIds: ['a', 'b'],
        helpful: true,
        phone: '0912',
      })
      .expect(400);
    // Ids outside this shop's ACTIVE products are refused (no polluted evaluation data).
    for (const itemIds of [
      [tee.id, foreign.id],
      [tee.id, draft.id],
      [jeans.id, skirt.id], // the anchor itself must be in the outfit
    ]) {
      await http()
        .post('/v1/public/outfit-feedback')
        .send({ shopSlug: s.slug, productId: tee.id, itemIds, helpful: true })
        .expect(404);
    }
    const fb = await db.feedback.findMany({ where: { shopId: s.shopId, target: 'STYLIST' } });
    expect(fb).toHaveLength(1);
    expect(fb[0]).toMatchObject({ reasons: ['COLORS_CLASH'], productId: tee.id });
  }, 240_000);
});
