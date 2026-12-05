// docs/phases/phase-1-mvp.md M1.3: catalog API against real Postgres, Redis, MinIO and the real
// Python worker.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { MediaView, ProductListItem, ProductView } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

const JPEG = readFileSync(path.join(__dirname, '../fixtures/garment-600x800.jpg'));
const CORRUPT = readFileSync(path.join(__dirname, '../fixtures/corrupt.jpg'));

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98936${String(1_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const worker = () => drainWorker(inject('databaseUrl'), inject('s3Endpoint'));

interface Seller {
  token: string;
  shopId: string;
}

async function newSeller(slug: string): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  return { token: owner.token, shopId: (res.body as { id: string }).id };
}

const productsPath = (s: Seller) => `/v1/shops/${s.shopId}/products`;

async function createProduct(s: Seller, body: Record<string, unknown> = {}): Promise<ProductView> {
  const res = await http()
    .post(productsPath(s))
    .set(bearer(s.token))
    .send({ title: 'شلوار جین راسته', categoryId: 'bottom.jeans', gender: 'FEMALE', ...body })
    .expect(201);
  return res.body as ProductView;
}

const variant = (colorName: string, size: string, priceRial = '12500000', extra = {}) => ({
  colorName,
  size,
  priceRial,
  ...extra,
});

async function putVariants(s: Seller, productId: string, variants: unknown[], status = 200) {
  const res = await http()
    .put(`${productsPath(s)}/${productId}/variants`)
    .set(bearer(s.token))
    .send({ variants })
    .expect(status);
  return res.body as ProductView;
}

/** Signed upload as the browser does it, then confirmation. */
async function upload(
  s: Seller,
  productId: string | null,
  file: Buffer,
  contentType = 'image/jpeg',
): Promise<string> {
  const signed = await http()
    .post(`/v1/shops/${s.shopId}/media/upload-url`)
    .set(bearer(s.token))
    .send({ contentType, bytes: file.length, productId })
    .expect(201);
  const { uploadUrl, headers, mediaId } = signed.body as {
    uploadUrl: string;
    headers: Record<string, string>;
    mediaId: string;
  };
  const put = await fetch(uploadUrl, { method: 'PUT', headers, body: file });
  expect(put.status).toBe(200);
  await http()
    .post(`/v1/shops/${s.shopId}/media/${mediaId}/complete`)
    .set(bearer(s.token))
    .expect(200);
  return mediaId;
}

async function getMedia(s: Seller, mediaId: string): Promise<MediaView> {
  const res = await http().get(`/v1/shops/${s.shopId}/media/${mediaId}`).set(bearer(s.token));
  return res.body as MediaView;
}

beforeAll(async () => {
  t = await startApp({
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: inject('s3Endpoint'),
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
  });
  db = createPrismaClient(inject('databaseUrl'));
});

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('categories', () => {
  it('GET /v1/categories is public and returns the seeded tree (Q70)', async () => {
    const res = await http().get('/v1/categories').expect(200);
    const list = (
      res.body as { categories: { id: string; isLeaf: boolean; parentId: string | null }[] }
    ).categories;
    expect(list.find((c) => c.id === 'bottom')).toMatchObject({ isLeaf: false, parentId: null });
    expect(list.find((c) => c.id === 'bottom.jeans')).toMatchObject({
      isLeaf: true,
      parentId: 'bottom',
      measurementKeys: ['waist_flat', 'hip_flat', 'inseam', 'leg_opening_flat', 'rise'],
    });
  });
});

describe('products', () => {
  let s: Seller;
  beforeAll(async () => {
    s = await newSeller('cat-products');
  });

  it('creates a DRAFT product and refuses an unknown category', async () => {
    const p = await createProduct(s, { modelHeightCm: 170, modelWearsSize: 'm' });
    expect(p).toMatchObject({
      status: 'DRAFT',
      ageGroup: 'ADULT',
      modelWearsSize: 'M',
      variants: [],
      // title and an exact (leaf) category
      health: { score: 20 },
    });
    const bad = await http()
      .post(productsPath(s))
      .set(bearer(s.token))
      .send({ title: 'x محصول', categoryId: 'no.such', gender: 'FEMALE' })
      .expect(400);
    expect(bad.body).toMatchObject({ error: { code: 'CATEGORY_NOT_FOUND' } });
  });

  it('variants: 3 colors × 4 sizes, price as rial string; re-PUT keeps ids, removal deletes', async () => {
    const p = await createProduct(s);
    const matrix = ['مشکی', 'آبی', 'کرم'].flatMap((c) =>
      ['36', '38', '40', '42'].map((size) => variant(c, size)),
    );
    const v1 = await putVariants(s, p.id, matrix);
    expect(v1.variants).toHaveLength(12);
    expect(v1.variants[0]).toMatchObject({ priceRial: '12500000', sizeSystem: 'EU', stock: null });
    const ids = new Map(v1.variants.map((v) => [`${v.colorName}/${v.size}`, v.id]));

    const changed = matrix
      .filter((v) => v.colorName !== 'کرم')
      .map((v) => (v.size === '42' ? { ...v, priceRial: '13000000', stock: 2 } : v));
    const v2 = await putVariants(s, p.id, changed);
    expect(v2.variants).toHaveLength(8);
    for (const v of v2.variants) expect(v.id).toBe(ids.get(`${v.colorName}/${v.size}`));
    expect(v2.variants.find((v) => v.size === '42')).toMatchObject({
      priceRial: '13000000',
      stock: 2,
    });
    expect(await db.variant.count({ where: { productId: p.id } })).toBe(8);

    const dup = await http()
      .put(`${productsPath(s)}/${p.id}/variants`)
      .set(bearer(s.token))
      .send({ variants: [variant('مشکی', 'M'), variant('مشکی', 'm')] })
      .expect(400);
    expect(dup.body).toMatchObject({ error: { code: 'VARIANT_DUPLICATE' } });
  });

  it('a removed variant that has an order intent is deactivated, not deleted (Q68)', async () => {
    const p = await createProduct(s);
    const v = await putVariants(s, p.id, [variant('مشکی', 'M'), variant('مشکی', 'L')]);
    const used = v.variants.find((x) => x.size === 'L');
    if (!used) throw new Error('variant missing');
    await db.orderIntent.create({
      data: { shopId: s.shopId, productId: p.id, variantId: used.id, channel: 'WHATSAPP' },
    });
    const after = await putVariants(s, p.id, [variant('مشکی', 'M')]);
    expect(after.variants.map((x) => [x.size, x.isAvailable])).toEqual([
      ['M', true],
      ['L', false],
    ]);
  });

  it('measurements: range, category key and size are checked; MEASURED survives an unchanged re-save', async () => {
    const p = await createProduct(s);
    await putVariants(s, p.id, [variant('آبی', '38'), variant('آبی', '40')]);
    const url = `${productsPath(s)}/${p.id}/measurements`;
    const full = (waist38: number) =>
      ['38', '40'].flatMap((size) =>
        ['waist_flat', 'hip_flat', 'inseam', 'leg_opening_flat', 'rise'].map((key) => ({
          size,
          key,
          valueCm: key === 'waist_flat' && size === '38' ? waist38 : size === '38' ? 30 : 32,
        })),
      );

    const out = await http()
      .put(url)
      .set(bearer(s.token))
      .send({ values: [{ size: '38', key: 'waist_flat', valueCm: 300 }] })
      .expect(400);
    expect(out.body).toMatchObject({ error: { code: 'MEASUREMENT_OUT_OF_RANGE' } });
    await http()
      .put(url)
      .set(bearer(s.token))
      .send({ values: [{ size: '38', key: 'length', valueCm: 70 }] })
      .expect(400)
      .expect((r) => {
        expect(r.body).toMatchObject({ error: { code: 'MEASUREMENT_KEY_INVALID' } });
      });
    await http()
      .put(url)
      .set(bearer(s.token))
      .send({ values: [{ size: '44', key: 'rise', valueCm: 30 }] })
      .expect(400)
      .expect((r) => {
        expect(r.body).toMatchObject({ error: { code: 'MEASUREMENT_SIZE_UNKNOWN' } });
      });

    const measured = (
      await http()
        .put(url)
        .set(bearer(s.token))
        .send({ measured: true, values: full(33) })
        .expect(200)
    ).body as ProductView;
    expect(measured.measurements).toHaveLength(10);
    expect(measured.measurements.every((m) => m.source === 'MERCHANT_MEASURED')).toBe(true);
    expect(measured.sizeVerified).toBe(true);
    expect(measured.health.items.find((i) => i.item === 'measurements')?.done).toBe(true);
    // 38 waist 33 > 40 waist 32: a warning only.
    expect(measured.measurementWarnings).toEqual([
      { key: 'waist_flat', smallerSize: '38', largerSize: '40' },
    ]);

    const resaved = (
      await http()
        .put(url)
        .set(bearer(s.token))
        .send({ measured: false, values: full(31) })
        .expect(200)
    ).body as ProductView;
    const bySource = (size: string, key: string) =>
      resaved.measurements.find((m) => m.size === size && m.key === key)?.source;
    expect(bySource('38', 'waist_flat')).toBe('MERCHANT_DECLARED');
    expect(bySource('38', 'rise')).toBe('MERCHANT_MEASURED');
    expect(resaved.measurementWarnings).toEqual([]);

    const cleared = (
      await http()
        .put(url)
        .set(bearer(s.token))
        .send({ values: full(31).filter((m) => m.size === '38') })
        .expect(200)
    ).body as ProductView;
    expect(cleared.measurements).toHaveLength(5);
  });

  it('changing the category hides incompatible measurements without deleting them', async () => {
    const p = await createProduct(s);
    await putVariants(s, p.id, [variant('آبی', 'M')]);
    await http()
      .put(`${productsPath(s)}/${p.id}/measurements`)
      .set(bearer(s.token))
      .send({ values: [{ size: 'M', key: 'waist_flat', valueCm: 36 }] })
      .expect(200);
    const tee = (
      await http()
        .patch(`${productsPath(s)}/${p.id}`)
        .set(bearer(s.token))
        .send({ categoryId: 'top.tshirt' })
        .expect(200)
    ).body as ProductView;
    expect(tee.measurements).toEqual([]);
    expect(tee.hiddenMeasurementKeys).toEqual(['waist_flat']);
    expect(await db.garmentMeasurement.count({ where: { productId: p.id } })).toBe(1);
    const back = (
      await http()
        .patch(`${productsPath(s)}/${p.id}`)
        .set(bearer(s.token))
        .send({ categoryId: 'bottom.jeans' })
        .expect(200)
    ).body as ProductView;
    expect(back.measurements).toHaveLength(1);
    expect(back.hiddenMeasurementKeys).toEqual([]);
  });

  it('attributes are stored as MERCHANT_DECLARED with confidence 1; null removes', async () => {
    const p = await createProduct(s);
    const url = `${productsPath(s)}/${p.id}/attributes`;
    const a = (
      await http()
        .put(url)
        .set(bearer(s.token))
        .send({
          attributes: {
            fit: 'SLIM',
            leg_shape: 'STRAIGHT',
            pattern: 'SOLID',
            material: [
              { name: 'پنبه', pct: 98 },
              { name: 'الاستین', pct: 2 },
            ],
          },
        })
        .expect(200)
    ).body as ProductView;
    expect(a.attributes).toHaveLength(4);
    expect(a.attributes.every((x) => x.source === 'MERCHANT_DECLARED' && x.confidence === 1)).toBe(
      true,
    );
    expect(a.health.items.find((i) => i.item === 'mainAttributes')?.done).toBe(true);
    const b = (
      await http()
        .put(url)
        .set(bearer(s.token))
        .send({ attributes: { pattern: null } })
        .expect(200)
    ).body as ProductView;
    expect(b.attributes.map((x) => x.key).sort()).toEqual(['fit', 'leg_shape', 'material']);
    await http()
      .put(url)
      .set(bearer(s.token))
      .send({ attributes: { fit: 'TIGHT' } })
      .expect(400);
  });

  it('ACTIVE needs an available variant and an approved image (M1.3 rule)', async () => {
    const p = await createProduct(s);
    const activate = () =>
      http()
        .patch(`${productsPath(s)}/${p.id}`)
        .set(bearer(s.token))
        .send({ status: 'ACTIVE' });
    expect((await activate().expect(409)).body).toMatchObject({
      error: { code: 'PRODUCT_NOT_READY' },
    });
    await putVariants(s, p.id, [variant('آبی', 'M')]);
    await activate().expect(409);
    const mediaId = await upload(s, p.id, JPEG);
    await worker();
    expect((await getMedia(s, mediaId)).status).toBe('APPROVED');
    const active = (await activate().expect(200)).body as ProductView;
    expect(active.status).toBe('ACTIVE');
    // An ACTIVE product cannot lose its last available variant or its last image.
    await putVariants(s, p.id, [variant('آبی', 'M', '12500000', { isAvailable: false })], 409);
    await http().delete(`/v1/shops/${s.shopId}/media/${mediaId}`).set(bearer(s.token)).expect(409);
    // DELETE archives (soft delete).
    const archived = (
      await http()
        .delete(`${productsPath(s)}/${p.id}`)
        .set(bearer(s.token))
        .expect(200)
    ).body as ProductView;
    expect(archived.status).toBe('ARCHIVED');
  });

  it('idempotent create with Idempotency-Key', async () => {
    const send = () =>
      http()
        .post(productsPath(s))
        .set({ ...bearer(s.token), 'Idempotency-Key': 'create-once-1' })
        .send({ title: 'یک بار', categoryId: 'top.tshirt', gender: 'UNISEX' });
    const a = await send().expect(201);
    const b = await send().expect(201);
    expect((b.body as ProductView).id).toBe((a.body as ProductView).id);
  });
});

describe('media upload and processing (task 4)', () => {
  let s: Seller;
  let product: ProductView;
  beforeAll(async () => {
    s = await newSeller('cat-media');
    product = await createProduct(s);
    await putVariants(s, product.id, [variant('آبی', 'M'), variant('مشکی', 'M')]);
  });

  it('upload → worker → APPROVED with 10-minute signed WebP URLs; EXIF-free original stored', async () => {
    const mediaId = await upload(s, product.id, JPEG);
    const pending = await getMedia(s, mediaId);
    expect(pending).toMatchObject({ status: 'PENDING', processing: true, urls: null });
    await worker();
    const done = await getMedia(s, mediaId);
    expect(done).toMatchObject({ status: 'APPROVED', width: 600, height: 800, errorCode: null });
    if (!done.urls) throw new Error('no urls');
    expect(done.urls.w400).toContain('X-Amz-Expires=600');
    const thumb = await fetch(done.urls.w400);
    expect(thumb.status).toBe(200);
    expect(
      Buffer.from(await thumb.arrayBuffer())
        .subarray(8, 12)
        .toString('latin1'),
    ).toBe('WEBP');
    const row = await db.media.findUniqueOrThrow({ where: { id: mediaId } });
    expect(row.storageKey).toBe(`shops/${s.shopId}/media/${mediaId}/original.jpg`);
    expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
    const job = await db.job.findFirstOrThrow({ where: { id: row.jobId ?? '' } });
    expect(job).toMatchObject({ type: 'MEDIA_PROCESS', status: 'SUCCEEDED', costCredits: 0 });
  });

  it('a corrupt image is rejected with a Persian-mapped code', async () => {
    const mediaId = await upload(s, product.id, CORRUPT);
    await worker();
    expect(await getMedia(s, mediaId)).toMatchObject({
      status: 'REJECTED',
      errorCode: 'IMAGE_CORRUPT',
      urls: null,
    });
  });

  it('refuses unsupported types and oversize declarations; the signed PUT enforces size and type', async () => {
    const base = `/v1/shops/${s.shopId}/media/upload-url`;
    await http()
      .post(base)
      .set(bearer(s.token))
      .send({ contentType: 'image/heic', bytes: 100 })
      .expect(400)
      .expect((r) => {
        expect(r.body).toMatchObject({ error: { code: 'MEDIA_TYPE_UNSUPPORTED' } });
      });
    await http()
      .post(base)
      .set(bearer(s.token))
      .send({ contentType: 'image/png', bytes: 16 * 1024 * 1024 })
      .expect(413);
    const signed = (
      await http()
        .post(base)
        .set(bearer(s.token))
        .send({ contentType: 'image/jpeg', bytes: JPEG.length, productId: product.id })
        .expect(201)
    ).body as { uploadUrl: string; mediaId: string };
    const bigger = await fetch(signed.uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': 'image/jpeg' },
      body: Buffer.concat([JPEG, Buffer.alloc(10)]),
    });
    expect(bigger.status).toBe(403);
    const otherType = await fetch(signed.uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': 'image/png' },
      body: JPEG,
    });
    expect(otherType.status).toBe(403);
    await http()
      .post(`/v1/shops/${s.shopId}/media/${signed.mediaId}/complete`)
      .set(bearer(s.token))
      .expect(409)
      .expect((r) => {
        expect(r.body).toMatchObject({ error: { code: 'MEDIA_NOT_UPLOADED' } });
      });
  });

  it('10 concurrent uploads, 2 workers in parallel: every image processed exactly once', async () => {
    const ids = await Promise.all(Array.from({ length: 10 }, () => upload(s, product.id, JPEG)));
    await Promise.all([worker(), worker()]);
    for (const id of ids) expect((await getMedia(s, id)).status).toBe('APPROVED');
    const jobs = await db.job.findMany({ where: { shopId: s.shopId, type: 'MEDIA_PROCESS' } });
    const mine = jobs.filter((j) => ids.includes((j.input as { mediaId: string }).mediaId));
    expect(mine).toHaveLength(10);
    expect(mine.every((j) => j.attempts === 1 && j.status === 'SUCCEEDED')).toBe(true);
    // Repeated confirmation does not queue a second job.
    const [first] = ids;
    await http()
      .post(`/v1/shops/${s.shopId}/media/${String(first)}/complete`)
      .set(bearer(s.token))
      .expect(200);
    expect(
      await db.job.count({ where: { shopId: s.shopId, input: { equals: { mediaId: first } } } }),
    ).toBe(1);
  });

  it('order, color (must be a variant color) and product assignment; health counts colors', async () => {
    const view = (
      await http()
        .get(`${productsPath(s)}/${product.id}`)
        .set(bearer(s.token))
    ).body as ProductView;
    const approved = view.media.filter((m) => m.status === 'APPROVED');
    expect(approved.length).toBeGreaterThanOrEqual(2);
    const [a, b] = approved;
    if (!a || !b) throw new Error('media missing');
    const patch = (id: string, body: object) =>
      http().patch(`/v1/shops/${s.shopId}/media/${id}`).set(bearer(s.token)).send(body);
    await patch(a.id, { colorName: 'قرمز' })
      .expect(400)
      .expect((r) => {
        expect(r.body).toMatchObject({ error: { code: 'MEDIA_COLOR_UNKNOWN' } });
      });
    expect((await patch(a.id, { colorName: 'آبی', position: 99 }).expect(200)).body).toMatchObject({
      colorName: 'آبی',
      position: 99,
    });
    // Moving to another product drops a color that product does not have.
    const other = await createProduct(s);
    expect((await patch(a.id, { productId: other.id }).expect(200)).body).toMatchObject({
      productId: other.id,
      colorName: null,
    });
    await patch(b.id, { productId: 'nope' }).expect(404);
  });

  it('delete removes the row and the stored files', async () => {
    const mediaId = await upload(s, product.id, JPEG);
    await worker();
    await http().delete(`/v1/shops/${s.shopId}/media/${mediaId}`).set(bearer(s.token)).expect(204);
    expect(await db.media.count({ where: { id: mediaId } })).toBe(0);
    await http().get(`/v1/shops/${s.shopId}/media/${mediaId}`).set(bearer(s.token)).expect(404);
  });
});

describe('product list (task 6)', () => {
  let s: Seller;
  beforeAll(async () => {
    s = await newSeller('cat-list');
    for (const [title, categoryId] of [
      ['پیراهن مردانه', 'top.shirt'],
      ['تیشرت سفید', 'top.tshirt'],
      ['شلوار پارچه‌ای', 'bottom.trousers'],
      ['جین مام', 'bottom.jeans'],
      ['دامن پلیسه', 'bottom.skirt'],
    ] as const) {
      await createProduct(s, { title, categoryId });
    }
  });

  const list = async (query: Record<string, string>) =>
    (await http().get(productsPath(s)).query(query).set(bearer(s.token)).expect(200)).body as {
      items: ProductListItem[];
      nextCursor: string | null;
    };

  it('search, category (a parent includes its children), sort and cursor pages', async () => {
    expect((await list({ q: 'جین' })).items.map((i) => i.title)).toEqual(['جین مام']);
    expect((await list({ categoryId: 'bottom', sort: 'title' })).items.map((i) => i.title)).toEqual(
      ['جین مام', 'دامن پلیسه', 'شلوار پارچه‌ای'],
    );
    const newest = await list({ sort: 'newest' });
    expect(newest.items[0]?.title).toBe('دامن پلیسه');
    const page1 = await list({ sort: 'oldest', limit: '2' });
    expect(page1.items.map((i) => i.title)).toEqual(['پیراهن مردانه', 'تیشرت سفید']);
    const page2 = await list({ sort: 'oldest', limit: '2', cursor: page1.nextCursor ?? '' });
    expect(page2.items.map((i) => i.title)).toEqual(['شلوار پارچه‌ای', 'جین مام']);
    const page3 = await list({ sort: 'oldest', limit: '2', cursor: page2.nextCursor ?? '' });
    expect(page3).toMatchObject({ items: [{ title: 'دامن پلیسه' }], nextCursor: null });
  });

  it('status filter; archived products are hidden by default', async () => {
    const [first] = (await list({})).items;
    if (!first) throw new Error('empty');
    await http()
      .delete(`${productsPath(s)}/${first.id}`)
      .set(bearer(s.token))
      .expect(200);
    expect((await list({})).items.map((i) => i.id)).not.toContain(first.id);
    expect((await list({ status: 'ARCHIVED' })).items.map((i) => i.id)).toEqual([first.id]);
    expect((await list({ status: 'DRAFT' })).items).toHaveLength(4);
  });
});

describe('roles (Q71)', () => {
  it('a VIEWER reads but cannot write', async () => {
    const owner = await newSeller('cat-roles');
    const viewerPhone = nextPhone();
    await http()
      .post(`/v1/shops/${owner.shopId}/members`)
      .set(bearer(owner.token))
      .send({ phone: `0${viewerPhone.slice(3)}`, role: 'VIEWER' })
      .expect(201);
    const viewer = await t.login(viewerPhone);
    const p = await createProduct(owner);
    await http()
      .get(`${productsPath(owner)}/${p.id}`)
      .set(bearer(viewer.token))
      .expect(200);
    await http()
      .patch(`${productsPath(owner)}/${p.id}`)
      .set(bearer(viewer.token))
      .send({ title: 'تغییر' })
      .expect(403);
  });
});

describe('CSV import (task 7)', () => {
  it('1000 rows in under 60 seconds with a per-row error report (acceptance)', async () => {
    const s = await newSeller('cat-csv');
    const header =
      'product_ref,title,category,gender,color,size,price_toman,stock,m_waist_flat,m_hip_flat';
    const rows = [header];
    for (let i = 0; i < 1000; i++) {
      const p = Math.floor(i / 4);
      const size = String(36 + (i % 4) * 2);
      // Product 7 gets a bad price on one row: its 4 rows are rejected, the rest import.
      const price = p === 7 && i % 4 === 1 ? 'گران' : '1250000';
      rows.push(
        `P${String(p)},محصول ${String(p)},bottom.jeans,FEMALE,آبی,${size},${price},3,${String(34 + (i % 4))},${String(46 + (i % 4))}`,
      );
    }
    const started = Date.now();
    const res = await http()
      .post(`${productsPath(s)}/import-csv`)
      .set(bearer(s.token))
      .attach('file', Buffer.from(`\uFEFF${rows.join('\r\n')}`, 'utf8'), 'products.csv')
      .expect(200);
    const elapsed = Date.now() - started;
    expect(elapsed, `import took ${String(elapsed)} ms`).toBeLessThan(60_000);
    expect(res.body).toMatchObject({
      rowCount: 1000,
      productsCreated: 249,
      productsRejected: 1,
      rowsImported: 996,
    });
    const errors = (res.body as { errors: { row: number; code: string; message: string }[] })
      .errors;
    expect(errors.map((e) => [e.row, e.code])).toEqual([
      [30, 'CSV_PRODUCT_REJECTED'],
      [31, 'CSV_PRICE_INVALID'],
      [32, 'CSV_PRODUCT_REJECTED'],
      [33, 'CSV_PRODUCT_REJECTED'],
    ]);
    expect(errors[1]?.message).toMatch(/تومان/);
    expect(await db.variant.count({ where: { shopId: s.shopId } })).toBe(996);
    expect(
      await db.garmentMeasurement.count({
        where: { shopId: s.shopId, source: 'MERCHANT_DECLARED' },
      }),
    ).toBe(996 * 2);
  });

  it('a non-UTF-8 file is refused', async () => {
    const s = await newSeller('cat-csv-bad');
    await http()
      .post(`${productsPath(s)}/import-csv`)
      .set(bearer(s.token))
      .attach('file', Buffer.from([0x74, 0xff, 0xfe, 0x00]), 'x.csv')
      .expect(400)
      .expect((r) => {
        expect(r.body).toMatchObject({ error: { code: 'CSV_INVALID' } });
      });
  });
});
