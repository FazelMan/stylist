// docs/phases/phase-2-discovery.md M2.2: visual search against real Postgres, Redis, MinIO,
// OpenSearch 3.10 (Lucene k-NN) and the real Python worker with the FakeEmbedder (no model
// files, no network). Upload → garments → k-NN with filters; «شبیه این» and «همین را ارزان‌تر»;
// the buyer photo is deleted right after processing and expired rows go with their photo.
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type {
  ProductView,
  SimilarResponse,
  VisualResults,
  VisualSearch,
  VisualUploadResponse,
} from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { SearchIndexer } from '../../src/modules/search';
import { garmentImage } from '../helpers/png';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';
import { emptySearchIndex } from './search-isolation';

const SHOPPER_BUCKET = 'shopper-private';
const RED = garmentImage([200, 30, 40]);
const BLUE = garmentImage([20, 60, 210], 'long');

let t: TestApp;
let db: PrismaClient;
let s3: S3Client;
let indexer: SearchIndexer;
let seq = 0;
const nextPhone = () => `+98937${String(4_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const worker = () => drainWorker(inject('databaseUrl'), inject('s3Endpoint'));

async function exists(key: string): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: SHOPPER_BUCKET, Key: key }));
    return true;
  } catch {
    return false;
  }
}

async function sync(): Promise<void> {
  while ((await indexer.drain()) > 0) {
    // drain the outbox
  }
  await indexer.refresh();
}

interface Seller {
  token: string;
  shopId: string;
}

async function seller(slug: string): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  const s = { token: owner.token, shopId: (res.body as { id: string }).id };
  await http()
    .put(`/v1/shops/${s.shopId}/channels`)
    .set(bearer(s.token))
    .send({ channels: [{ type: 'WHATSAPP', value: '09121234567' }] })
    .expect(200);
  await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(s.token)).expect(200);
  return s;
}

/** An ACTIVE product whose image went through the real upload and worker pipeline. */
async function product(
  s: Seller,
  p: { title: string; categoryId: string; priceRial: string; image: Buffer },
): Promise<string> {
  const res = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title: p.title, categoryId: p.categoryId, gender: 'FEMALE' })
    .expect(201);
  const id = (res.body as ProductView).id;
  await http()
    .put(`/v1/shops/${s.shopId}/products/${id}/variants`)
    .set(bearer(s.token))
    .send({ variants: [{ colorName: 'قرمز', size: 'M', priceRial: p.priceRial }] })
    .expect(200);
  const signed = await http()
    .post(`/v1/shops/${s.shopId}/media/upload-url`)
    .set(bearer(s.token))
    .send({ contentType: 'image/png', bytes: p.image.length, productId: id })
    .expect(201);
  const { uploadUrl, headers, mediaId } = signed.body as {
    uploadUrl: string;
    headers: Record<string, string>;
    mediaId: string;
  };
  expect((await fetch(uploadUrl, { method: 'PUT', headers, body: p.image })).status).toBe(200);
  await http()
    .post(`/v1/shops/${s.shopId}/media/${mediaId}/complete`)
    .set(bearer(s.token))
    .expect(200);
  await worker();
  await http()
    .patch(`/v1/shops/${s.shopId}/products/${id}`)
    .set(bearer(s.token))
    .send({ status: 'ACTIVE' })
    .expect(200);
  return id;
}

async function photoSearch(image: Buffer): Promise<{ id: string; key: string }> {
  const up = await http()
    .post('/v1/public/visual-search')
    .send({ contentType: 'image/png', bytes: image.length })
    .expect(201);
  const u = up.body as VisualUploadResponse;
  expect(
    (await fetch(u.uploadUrl, { method: 'PUT', headers: u.headers, body: image })).status,
  ).toBe(200);
  const row = await db.visualSearch.findUniqueOrThrow({ where: { id: u.id } });
  return { id: u.id, key: row.imageKey ?? '' };
}

// The index is shared with the other integration files (try-on leaves red products too), so
// only this file's products count; their order among themselves is what is checked.
const ids = (items: { productId: string }[]) =>
  items.map((i) => i.productId).filter((id) => [A, B, C, D].includes(id));

let A = ''; // red top, 10M, shop 1
let B = ''; // same red top, 8M, shop 2 (the same item cheaper)
let C = ''; // blue long top, 5M, shop 2 (cheaper, not similar)
let D = ''; // red image but jeans (another top-level category)

beforeAll(async () => {
  t = await startApp({
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: inject('s3Endpoint'),
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
    OPENSEARCH_URL: inject('opensearchUrl'),
    OPENSEARCH_INDEX_PREFIX: 'itest-visual',
    PUBLIC_MEDIA_BASE_URL: 'https://media.stylist.test/public-media',
  });
  db = createPrismaClient(inject('databaseUrl'));
  s3 = new S3Client({
    endpoint: inject('s3Endpoint'),
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: S3_TEST_USER, secretAccessKey: S3_TEST_PASSWORD },
  });
  indexer = await emptySearchIndex(t.app, db);
  const s1 = await seller('vis-one');
  const s2 = await seller('vis-two');
  A = await product(s1, {
    title: 'بلوز قرمز',
    categoryId: 'top.blouse',
    priceRial: '100000000',
    image: RED,
  });
  B = await product(s2, {
    title: 'بلوز قرمز ارزان',
    categoryId: 'top.blouse',
    priceRial: '80000000',
    image: RED,
  });
  C = await product(s2, {
    title: 'تونیک آبی',
    categoryId: 'top.blouse',
    priceRial: '50000000',
    image: BLUE,
  });
  D = await product(s2, {
    title: 'شلوار جین',
    categoryId: 'bottom.jeans',
    priceRial: '70000000',
    image: RED,
  });
  await worker(); // product vectors (idle loop), then the outbox reindexes them
  await sync();
}, 240_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('product vectors', () => {
  it('the worker embeds published product images and the index carries them', async () => {
    const rows = await db.media.findMany({
      where: { productId: { in: [A, B, C, D] }, status: 'PUBLISHED' },
      select: { embedding: true, embeddingModel: true },
    });
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      expect(r.embeddingModel).toBe('fake-embedder-1');
      expect(r.embedding).toHaveLength(768);
    }
    const model = await db.setting.findUnique({ where: { key: 'visual.embeddingModel' } });
    expect(model?.value).toBe('fake-embedder-1');
  });
});

describe('search with a photo', () => {
  let search = { id: '', key: '' };

  it('upload, submit, garments; the photo is deleted right after processing', async () => {
    search = await photoSearch(RED);
    expect(search.key).toMatch(/^v\/[0-9a-f]{32}$/);
    expect(await exists(search.key)).toBe(true);
    const queued = await http().post(`/v1/public/visual-search/${search.id}/submit`).expect(200);
    expect((queued.body as VisualSearch).status).toBe('QUEUED');
    await http().get(`/v1/public/visual-search/${search.id}/results`).expect(409);
    await worker();
    const done = await http().get(`/v1/public/visual-search/${search.id}`).expect(200);
    const v = done.body as VisualSearch;
    expect(v.status).toBe('DONE');
    expect(v.garments).toHaveLength(1);
    expect(JSON.stringify(v)).not.toMatch(/vector/);
    // Rule 7: gone from storage, and the row no longer points at it.
    expect(await exists(search.key)).toBe(false);
    const row = await db.visualSearch.findUniqueOrThrow({ where: { id: search.id } });
    expect(row.imageKey).toBeNull();
    const ttl = row.expiresAt.getTime() - row.createdAt.getTime();
    expect(Math.abs(ttl - 86_400_000)).toBeLessThan(5_000);
  });

  it('nearest products first, with filters', async () => {
    const res = await http().get(`/v1/public/visual-search/${search.id}/results`).expect(200);
    const r = res.body as VisualResults;
    const found = ids(r.items);
    expect(found.slice(0, 3).sort()).toEqual([A, B, D].sort());
    // C (blue, not similar) ranks after them, or past the first page of the shared index.
    expect(found.indexOf(C) === -1 || found.indexOf(C) > 2).toBe(true);

    const tops = await http()
      .get(`/v1/public/visual-search/${search.id}/results?category=top`)
      .expect(200);
    expect(ids((tops.body as VisualResults).items)).not.toContain(D);

    const cheap = await http()
      .get(`/v1/public/visual-search/${search.id}/results?max=75000000`)
      .expect(200);
    // Only this file's products are checked: the price filter drops A and B; the red D stays near
    // the top, while the dissimilar C may fall past the first page of the shared index.
    const cheapOwn = ids((cheap.body as VisualResults).items);
    expect(cheapOwn).not.toContain(A);
    expect(cheapOwn).not.toContain(B);
    expect(cheapOwn).toContain(D);
  });

  it('a corrupt photo fails with a coded message and is deleted too', async () => {
    const bad = await photoSearch(Buffer.from('not an image at all'));
    await http().post(`/v1/public/visual-search/${bad.id}/submit`).expect(200);
    await worker();
    const v = (await http().get(`/v1/public/visual-search/${bad.id}`).expect(200))
      .body as VisualSearch;
    expect(v.status).toBe('FAILED');
    expect(v.errorCode).toBe('VISUAL_SEARCH_IMAGE_INVALID');
    expect(v.errorMessage).toBeTruthy();
    expect(await exists(bad.key)).toBe(false);
    const res = await http().get(`/v1/public/visual-search/${bad.id}/results`).expect(500);
    expect((res.body as { error: { code: string } }).error.code).toBe('VISUAL_SEARCH_FAILED');
  });

  it('a retried upload with the same Idempotency-Key gets the same query', async () => {
    const send = () =>
      http()
        .post('/v1/public/visual-search')
        .set('Idempotency-Key', `idem-${String(Date.now())}`)
        .send({ contentType: 'image/png', bytes: 1000 });
    const key = `idem-${String(Date.now())}`;
    const first = await http()
      .post('/v1/public/visual-search')
      .set('Idempotency-Key', key)
      .send({ contentType: 'image/png', bytes: 1000 })
      .expect(201);
    const again = await http()
      .post('/v1/public/visual-search')
      .set('Idempotency-Key', key)
      .send({ contentType: 'image/png', bytes: 1000 })
      .expect(201);
    expect((again.body as VisualUploadResponse).id).toBe((first.body as VisualUploadResponse).id);
    const other = await send().expect(201);
    expect((other.body as VisualUploadResponse).id).not.toBe(
      (first.body as VisualUploadResponse).id,
    );
  });

  it('results of a query made with another model are not served', async () => {
    const row = await db.visualSearch.update({
      where: { id: search.id },
      data: { model: 'another-model' },
    });
    try {
      await http().get(`/v1/public/visual-search/${search.id}/results`).expect(404);
    } finally {
      await db.visualSearch.update({ where: { id: row.id }, data: { model: 'fake-embedder-1' } });
    }
  });

  it('submit without an uploaded photo is refused', async () => {
    const up = await http()
      .post('/v1/public/visual-search')
      .send({ contentType: 'image/jpeg', bytes: 1000 })
      .expect(201);
    const res = await http()
      .post(`/v1/public/visual-search/${(up.body as VisualUploadResponse).id}/submit`)
      .expect(409);
    expect((res.body as { error: { code: string } }).error.code).toBe('VISUAL_PHOTO_NOT_UPLOADED');
  });

  it('expired rows are deleted with a photo never submitted', async () => {
    const stale = await photoSearch(RED);
    await db.visualSearch.update({
      where: { id: stale.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await worker();
    expect(await db.visualSearch.findUnique({ where: { id: stale.id } })).toBeNull();
    expect(await exists(stale.key)).toBe(false);
    await http().get(`/v1/public/visual-search/${stale.id}`).expect(404);
  });

  it('feedback takes coded reasons only', async () => {
    await http()
      .post('/v1/public/visual-search/feedback')
      .send({ searchId: search.id, mode: 'photo', helpful: false, reasons: ['NOT_SIMILAR'] })
      .expect(204);
    await http()
      .post('/v1/public/visual-search/feedback')
      .send({ searchId: search.id, mode: 'photo', helpful: false, reasons: ['WHATEVER'] })
      .expect(400);
    const row = await db.feedback.findFirstOrThrow({
      where: { target: 'VISUAL_SEARCH' },
      orderBy: { createdAt: 'desc' },
    });
    expect(row.reasons).toEqual(['NOT_SIMILAR']);
    expect(row.actor).toBe('SHOPPER');
  });

  it('too large uploads are refused before signing', async () => {
    const res = await http()
      .post('/v1/public/visual-search')
      .send({ contentType: 'image/png', bytes: 9 * 1024 * 1024 })
      .expect(413);
    expect(JSON.stringify(res.body)).toMatch(/VISUAL_PHOTO_TOO_LARGE/);
  });
});

describe('similar and cheaper', () => {
  it('«شبیه این»: same top-level category, never the product itself', async () => {
    const res = await http().get(`/v1/public/products/${A}/similar`).expect(200);
    const r = res.body as SimilarResponse;
    expect(r.product.productId).toBe(A);
    const found = ids(r.items);
    expect(found[0]).toBe(B);
    expect(found).toContain(C);
    expect(found).not.toContain(A);
    expect(found).not.toContain(D);
  });

  it('«همین را ارزان‌تر»: only near-identical and cheaper, cheapest first', async () => {
    const res = await http().get(`/v1/public/products/${A}/similar?mode=cheaper`).expect(200);
    expect(ids((res.body as SimilarResponse).items)).toEqual([B]);
    const none = await http().get(`/v1/public/products/${B}/similar?mode=cheaper`).expect(200);
    expect(ids((none.body as SimilarResponse).items)).toEqual([]);
  });

  it('unknown product', async () => {
    await http().get('/v1/public/products/nope/similar').expect(404);
  });
});

describe('without an embedder', () => {
  it('visual search answers VISUAL_SEARCH_UNAVAILABLE; text search still works', async () => {
    const saved = await db.setting.findUniqueOrThrow({ where: { key: 'visual.embeddingModel' } });
    try {
      // A JSON null, as a worker without an embedder writes it.
      await db.$executeRaw`UPDATE settings SET value = 'null'::jsonb WHERE key = 'visual.embeddingModel'`;
      const res = await http()
        .post('/v1/public/visual-search')
        .send({ contentType: 'image/png', bytes: 1000 })
        .expect(503);
      expect((res.body as { error: { code: string } }).error.code).toBe(
        'VISUAL_SEARCH_UNAVAILABLE',
      );
      await http().get(`/v1/public/products/${A}/similar`).expect(503);
      await http().get('/v1/public/search?q=بلوز').expect(200);
    } finally {
      await db.setting.update({
        where: { key: 'visual.embeddingModel' },
        data: { value: saved.value ?? 'fake-embedder-1' },
      });
    }
  });
});

describe('rate limit', () => {
  it('photo searches per IP and hour are capped', async () => {
    let limited = 0;
    for (let i = 0; i < 70 && limited === 0; i++) {
      const res = await http()
        .post('/v1/public/visual-search')
        .send({ contentType: 'image/png', bytes: 1000 });
      if (res.status === 429) {
        limited = i + 1;
        expect((res.body as { error: { code: string } }).error.code).toBe('VISUAL_RATE_LIMITED');
      } else {
        expect(res.status).toBe(201);
      }
    }
    expect(limited).toBeGreaterThan(0);
    expect(limited).toBeLessThanOrEqual(61);
  });
});
