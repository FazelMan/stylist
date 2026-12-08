// docs/phases/phase-3-*.md M3.5 (ADR 0033): the /v2 platform API with live and sandbox keys,
// try-on and size for the integrator's own end users, usage metering and its rial report, the
// OpenAPI document, and White Label from the central console — against real Postgres, Redis,
// MinIO and the real Python worker (FAKE_PROVIDER=1).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ApiUsage, PublicShop, TryonJobView } from '@stylist/contracts';
import { SANDBOX_JOB_ID } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { CreditsService } from '../../src/modules/credits';
import { tehranDate } from '../../src/modules/integrations/developer/api-keys.service';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

const JPEG = readFileSync(path.join(__dirname, '../fixtures/garment-1200x1600.jpg'));

let t: TestApp;
let db: PrismaClient;
let sup: { userId: string; token: string; cookie: string };
let seq = 0;
const nextPhone = () => `+98937${String(5_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const worker = () => drainWorker(inject('databaseUrl'), inject('s3Endpoint'));
const code = (res: { body: unknown }) => (res.body as { error: { code: string } }).error.code;
const ALL = [
  'products:read',
  'jobs:read',
  'studio:write',
  'tryon:write',
  'size:read',
  'search:read',
  'stylist:read',
];

interface Seller {
  token: string;
  shopId: string;
  slug: string;
  userId: string;
}

async function until<T>(what: string, fn: () => Promise<T>, ok: (v: T) => boolean) {
  const end = Date.now() + 60_000;
  for (;;) {
    const v = await fn();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(v)}`);
    await sleep(150);
  }
}

async function newSeller(slug: string, credits = 0): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  const s = {
    token: owner.token,
    shopId: (res.body as { id: string }).id,
    slug,
    userId: owner.userId,
  };
  await http()
    .put(`/v1/shops/${s.shopId}/channels`)
    .set(bearer(s.token))
    .send({ channels: [{ type: 'WHATSAPP', value: '09121234567' }] })
    .expect(200);
  await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(s.token)).expect(200);
  await http()
    .patch(`/v1/shops/${s.shopId}`)
    .set(bearer(s.token))
    .send({ tryOnEnabled: true })
    .expect(200);
  if (credits > 0) {
    await t.app.get(CreditsService).adminGrant({
      owner: { shopId: s.shopId },
      direction: 'GRANT',
      amount: credits,
      reasonCode: 'TEST',
      reasonText: 'integration setup',
      idempotencyKey: `it-v2-${s.shopId}`,
      actorUserId: owner.userId,
    });
  }
  return s;
}

async function product(s: Seller): Promise<string> {
  const res = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title: 'پیراهن نخی آستین بلند', categoryId: 'top.shirt', gender: 'FEMALE' })
    .expect(201);
  const id = (res.body as { id: string }).id;
  await http()
    .put(`/v1/shops/${s.shopId}/products/${id}/variants`)
    .set(bearer(s.token))
    .send({
      variants: [
        {
          colorName: 'سرمه‌ای',
          colorHex: '#1F2A44',
          size: 'M',
          priceRial: '18900000',
          sku: `V2-${id}`,
        },
      ],
    })
    .expect(200);
  const signed = await http()
    .post(`/v1/shops/${s.shopId}/media/upload-url`)
    .set(bearer(s.token))
    .send({ contentType: 'image/jpeg', bytes: JPEG.length, productId: id })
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
  await worker();
  await http()
    .patch(`/v1/shops/${s.shopId}/products/${id}`)
    .set(bearer(s.token))
    .send({ status: 'ACTIVE' })
    .expect(200);
  return id;
}

async function apiKey(s: Seller, mode: 'LIVE' | 'TEST', scopes = ALL): Promise<string> {
  const res = await http()
    .post(`/v1/shops/${s.shopId}/api-keys`)
    .set(bearer(s.token))
    .send({ name: mode === 'TEST' ? 'سندباکس توسعه' : 'سایت اصلی', scopes, mode })
    .expect(201);
  return (res.body as { secret: string }).secret;
}

const wallet = async (shopId: string) => {
  const w = await db.creditAccount.findFirstOrThrow({ where: { shopId } });
  return { balance: w.balance, reserved: w.reserved };
};

beforeAll(async () => {
  t = await startApp({
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: inject('s3Endpoint'),
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
  });
  db = createPrismaClient(inject('databaseUrl'));
  sup = await t.admin(nextPhone(), 'SUPER_ADMIN');
}, 120_000);
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

describe('M3.5 platform API v2', () => {
  it('a sandbox key gets fixed answers: no job, no credit, no photo; /v1 is closed to it', async () => {
    const s = await newSeller('papi-sandbox', 20);
    const productId = await product(s);
    const key = await apiKey(s, 'TEST');
    expect(key.startsWith('sk_test_')).toBe(true);
    const before = await wallet(s.shopId);
    const jobsBefore = await db.job.count({ where: { shopId: s.shopId } });

    const me = await http().get('/v2/me').set(bearer(key)).expect(200);
    expect(me.body).toMatchObject({ shopId: s.shopId, mode: 'TEST', apiVersion: '2.0.0' });

    const studio = await http()
      .post('/v2/studio/jobs')
      .set(bearer(key))
      .set('Idempotency-Key', 'sb-1')
      .send({ tool: 'DRESS', productId })
      .expect(201);
    expect(studio.body).toMatchObject({ id: SANDBOX_JOB_ID, costCredits: 0 });
    const sbJob = await http().get(`/v2/jobs/${SANDBOX_JOB_ID}`).set(bearer(key)).expect(200);
    expect(sbJob.body).toMatchObject({ status: 'SUCCEEDED', costCredits: 0 });
    const photo = await http()
      .post('/v2/tryon/photos')
      .set(bearer(key))
      .send({ endUserRef: 'user-1', contentType: 'image/jpeg', bytes: 1000, consent: true })
      .expect(201);
    expect((photo.body as { uploadUrl: string }).uploadUrl).toContain('sandbox.invalid');
    const tj = await http()
      .post('/v2/tryon/jobs')
      .set(bearer(key))
      .set('Idempotency-Key', 'sb-2')
      .send({ endUserRef: 'user-1', productId, photoId: 'sandbox_photo' })
      .expect(201);
    expect(tj.body).toMatchObject({
      id: SANDBOX_JOB_ID,
      status: 'SUCCEEDED',
      labels: ['PREVIEW_ONLY'],
    });

    expect(await wallet(s.shopId)).toEqual(before);
    expect(await db.job.count({ where: { shopId: s.shopId } })).toBe(jobsBefore);
    expect(await db.shopperPhoto.count({ where: { shopId: s.shopId } })).toBe(0);

    const v1 = await http().get('/v1/api/products').set(bearer(key)).expect(403);
    expect(code(v1)).toBe('API_SANDBOX_V2_ONLY');
  });

  it('try-on through the API: consent required, own end user only, credits as usual', async () => {
    const s = await newSeller('papi-tryon', 20);
    const productId = await product(s);
    const key = await apiKey(s, 'LIVE');

    const noConsent = await http()
      .post('/v2/tryon/photos')
      .set(bearer(key))
      .send({ endUserRef: 'user-7', contentType: 'image/jpeg', bytes: JPEG.length, consent: false })
      .expect(400);
    expect(code(noConsent)).toBe('VALIDATION_FAILED');

    const signed = await http()
      .post('/v2/tryon/photos')
      .set(bearer(key))
      .send({ endUserRef: 'user-7', contentType: 'image/jpeg', bytes: JPEG.length, consent: true })
      .expect(201);
    const { photoId, uploadUrl, headers } = signed.body as {
      photoId: string;
      uploadUrl: string;
      headers: Record<string, string>;
    };
    expect((await fetch(uploadUrl, { method: 'PUT', headers, body: JPEG })).status).toBe(200);
    const check = (ref: string) =>
      http().post(`/v2/tryon/photos/${photoId}/check`).set(bearer(key)).send({ endUserRef: ref });
    await check('user-7').expect(200);
    await worker();
    const approved = await until(
      'photo check',
      async () => (await check('user-7').expect(200)).body as { status: string },
      (v) => v.status === 'APPROVED' || v.status === 'REJECTED',
    );
    expect(approved.status).toBe('APPROVED');
    // Another end user of the same key cannot see it.
    await check('user-8').expect(404);

    const before = await wallet(s.shopId);
    const noKey = await http()
      .post('/v2/tryon/jobs')
      .set(bearer(key))
      .send({ endUserRef: 'user-7', productId, photoId });
    expect(code(noKey)).toBe('API_IDEMPOTENCY_REQUIRED');
    const created = await http()
      .post('/v2/tryon/jobs')
      .set(bearer(key))
      .set('Idempotency-Key', 'tj-1')
      .send({ endUserRef: 'user-7', productId, photoId })
      .expect(201);
    const job = created.body as TryonJobView;
    // The same key again returns the same job (no second reservation); another body is refused.
    const again = await http()
      .post('/v2/tryon/jobs')
      .set(bearer(key))
      .set('Idempotency-Key', 'tj-1')
      .send({ endUserRef: 'user-7', productId, photoId })
      .expect(201);
    expect((again.body as TryonJobView).id).toBe(job.id);
    const conflict = await http()
      .post('/v2/tryon/jobs')
      .set(bearer(key))
      .set('Idempotency-Key', 'tj-1')
      .send({ endUserRef: 'user-7', productId, photoId, size: 'M' });
    expect(code(conflict)).toBe('IDEMPOTENCY_CONFLICT');
    expect(await db.job.count({ where: { shopId: s.shopId, type: 'CONSUMER_TRYON' } })).toBe(1);
    expect(job.labels).toContain('PREVIEW_ONLY');
    expect((await wallet(s.shopId)).reserved).toBeGreaterThan(before.reserved);
    await worker();
    const done = await until(
      'try-on',
      async () =>
        (
          await http()
            .post(`/v2/tryon/jobs/${job.id}`)
            .set(bearer(key))
            .send({ endUserRef: 'user-7' })
            .expect(200)
        ).body as TryonJobView,
      (v) => v.status === 'SUCCEEDED' || v.status === 'FAILED',
    );
    expect(done.status).toBe('SUCCEEDED');
    await http()
      .post(`/v2/tryon/jobs/${job.id}`)
      .set(bearer(key))
      .send({ endUserRef: 'user-8' })
      .expect(404);

    // «Delete my photo»: the photo goes at once.
    await http()
      .post(`/v2/tryon/photos/${photoId}/delete`)
      .set(bearer(key))
      .send({ endUserRef: 'user-7' })
      .expect(200);
    await check('user-7').expect(404);
  });

  it('a key never reaches another shop, and a missing scope is refused', async () => {
    const a = await newSeller('papi-iso-a');
    const b = await newSeller('papi-iso-b', 20);
    const bProduct = await product(b);
    const keyA = await apiKey(a, 'LIVE', ['products:read', 'size:read']);
    const size = await http()
      .post('/v2/size/advice')
      .set(bearer(keyA))
      .send({ productId: bProduct, profile: { heightCm: 170, weightKg: 62 } });
    expect(size.status).toBe(404);
    const noScope = await http()
      .post('/v2/tryon/jobs')
      .set(bearer(keyA))
      .set('Idempotency-Key', 'x')
      .send({ endUserRef: 'u', productId: bProduct, photoId: 'p' })
      .expect(403);
    expect(code(noScope)).toBe('API_SCOPE_MISSING');
  });

  it('size advice works for the own product and every call is metered into the usage report', async () => {
    const s = await newSeller('papi-usage');
    const productId = await product(s);
    const key = await apiKey(s, 'LIVE');
    const sandbox = await apiKey(s, 'TEST');
    const advice = await http()
      .post('/v2/size/advice')
      .set(bearer(key))
      .send({ productId, profile: { heightCm: 168, weightKg: 60 } })
      .expect(200);
    expect(typeof (advice.body as { ok: boolean }).ok).toBe('boolean');
    // No search engine in this test: a failed call is never counted.
    const off = await http().get('/v2/search').query({ q: 'پیراهن' }).set(bearer(key));
    expect(code(off)).toBe('SEARCH_DISABLED');
    await http().get('/v2/me').set(bearer(key)).expect(200);
    await http().get('/v2/me').set(bearer(key)).expect(200);
    await http().get('/v2/me').set(bearer(sandbox)).expect(200);

    const day = tehranDate(new Date());
    const report = (
      await http().get('/v2/usage').query({ from: day, to: day }).set(bearer(key)).expect(200)
    ).body as ApiUsage;
    const row = (p: string, m: string) => report.rows.find((r) => r.product === p && r.mode === m);
    expect(row('SEARCH', 'LIVE')).toBeUndefined();
    // The usage call itself is counted after it answers, so it is not in its own report.
    expect(row('CATALOG', 'LIVE')).toMatchObject({ calls: 2, amountRial: '0' });
    expect(row('CATALOG', 'TEST')).toMatchObject({ calls: 1, amountRial: '0' });
    // 1 size call at 200 000 rial per 1000 calls = 200 rial (rounded up to a whole rial).
    expect(row('SIZE', 'LIVE')).toMatchObject({ calls: 1, amountRial: '200' });
    expect(report.totalRial).toBe('200');

    // The panel shows the same report to the shop's members.
    const panel = (
      await http()
        .get(`/v1/shops/${s.shopId}/api-keys/usage`)
        .query({ from: day, to: day })
        .set(bearer(s.token))
        .expect(200)
    ).body as ApiUsage;
    expect(panel.rows.find((r) => r.product === 'CATALOG' && r.mode === 'LIVE')?.calls).toBe(3);
    const range = await http()
      .get(`/v1/shops/${s.shopId}/api-keys/usage`)
      .query({ from: '2026-01-01', to: '2026-12-01' })
      .set(bearer(s.token))
      .expect(400);
    expect(code(range)).toBe('API_USAGE_RANGE');
  });

  it('serves an OpenAPI 3 document of every /v2 endpoint', async () => {
    const doc = (await http().get('/v2/openapi.json').expect(200)).body as {
      openapi: string;
      paths: Record<string, Record<string, { operationId: string }>>;
    };
    expect(doc.openapi).toBe('3.0.3');
    expect(doc.paths['/v2/tryon/jobs']?.post?.operationId).toBe('tryonCreate');
    expect(doc.paths['/v2/jobs/{jobId}']?.get?.operationId).toBe('job');
  });

  it('White Label: only from the console, audited, and the storefront shows the brand legal pages', async () => {
    const s = await newSeller('papi-white');
    const as = { authorization: `Bearer ${sup.token}`, cookie: sup.cookie };
    const body = {
      whiteLabel: true,
      termsUrl: 'https://brand.example.ir/terms',
      privacyUrl: 'https://brand.example.ir/privacy',
      slaTier: 'PREMIUM',
      reason: 'قرارداد سازمانی',
    };
    await http()
      .put(`/v1/admin/shops/${s.shopId}/white-label`)
      .set(bearer(s.token))
      .send(body)
      .expect(403);
    const missing = await http()
      .put(`/v1/admin/shops/${s.shopId}/white-label`)
      .set(as)
      .send({ ...body, privacyUrl: null })
      .expect(400);
    expect(code(missing)).toBe('VALIDATION_FAILED');
    const row = await http()
      .put(`/v1/admin/shops/${s.shopId}/white-label`)
      .set(as)
      .send(body)
      .expect(200);
    expect(row.body).toMatchObject({ whiteLabel: true, slaTier: 'PREMIUM' });
    const audit = await db.auditLog.findFirst({
      where: { action: 'SHOP_WHITE_LABEL_CHANGED', targetId: s.shopId },
    });
    expect(audit?.actorUserId).toBe(sup.userId);

    const pub = (await http().get(`/v1/public/shops/${s.slug}`).expect(200)).body as PublicShop;
    expect(pub.whiteLabel).toEqual({
      termsUrl: 'https://brand.example.ir/terms',
      privacyUrl: 'https://brand.example.ir/privacy',
    });
  });
});
