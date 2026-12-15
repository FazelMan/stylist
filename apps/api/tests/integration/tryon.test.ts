// docs/phases/phase-1-mvp.md M1.9: shopper virtual try-on against real Postgres, Redis, MinIO and
// the real Python worker (FAKE_PROVIDER=1). Session cookie and consent, upload into
// shopper-private, the free photo check, the job (capture only on first delivery, Q5), deletion
// of the photo and its results, forbidden categories and kids, session isolation, feedback,
// report, size fit after the order, and the seller's usage.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type {
  ShopperPhotoView,
  TryonAvailability,
  TryonJobView,
  TryonSessionView,
  TryonUsage,
} from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { SettingsService } from '../../src/infra/settings.service';
import { CreditsService } from '../../src/modules/credits';
import { JobsDoneListener } from '../../src/modules/jobs';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

const JPEG = readFileSync(path.join(__dirname, '../fixtures/garment-1200x1600.jpg'));
const CORRUPT = readFileSync(path.join(__dirname, '../fixtures/corrupt.jpg'));
const SHOPPER_BUCKET = 'shopper-private';

let t: TestApp;
let db: PrismaClient;
let s3: S3Client;
let seq = 0;
const nextPhone = () => `+98936${String(3_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const worker = () => drainWorker(inject('databaseUrl'), inject('s3Endpoint'));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(what: string, fn: () => Promise<T>, ok: (v: T) => boolean) {
  const end = Date.now() + 60_000;
  for (;;) {
    const v = await fn();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(v)}`);
    await sleep(150);
  }
}

async function exists(key: string): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: SHOPPER_BUCKET, Key: key }));
    return true;
  } catch {
    return false;
  }
}

interface Seller {
  token: string;
  shopId: string;
  slug: string;
}

async function newSeller(slug: string, credits = 100, tryOn = true): Promise<Seller> {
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
  if (tryOn) {
    await http()
      .patch(`/v1/shops/${s.shopId}`)
      .set(bearer(s.token))
      .send({ tryOnEnabled: true, tryOnShowCount: true })
      .expect(200);
  }
  if (credits > 0) {
    await t.app.get(CreditsService).adminGrant({
      owner: { shopId: s.shopId },
      direction: 'GRANT',
      amount: credits,
      reasonCode: 'TEST',
      reasonText: 'integration setup',
      idempotencyKey: `it-tryon-${s.shopId}`,
      actorUserId: owner.userId,
    });
  }
  return s;
}

const wallet = async (s: Seller) => {
  const a = await db.creditAccount.findFirstOrThrow({ where: { shopId: s.shopId } });
  return { balance: a.balance, reserved: a.reserved };
};

async function product(s: Seller, categoryId = 'top.shirt'): Promise<string> {
  const res = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title: 'پیراهن پرو', categoryId, gender: 'FEMALE' })
    .expect(201);
  const id = (res.body as { id: string }).id;
  await http()
    .put(`/v1/shops/${s.shopId}/products/${id}/variants`)
    .set(bearer(s.token))
    .send({
      variants: [
        { colorName: 'قرمز', colorHex: '#B02C34', size: 'M', priceRial: '12500000', sku: 'R-M' },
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

/** A shopper: one cookie jar (supertest agent) = one try-on session. */
function shopper() {
  const agent = request.agent(t.app.getHttpServer());
  return {
    agent,
    async consent(slug: string): Promise<TryonSessionView> {
      const res = await agent
        .post('/v1/public/tryon/session')
        .send({ shopSlug: slug, consent: true })
        .expect(200);
      return res.body as TryonSessionView;
    },
    /** Upload + check (+ the worker): the photo view after the check. */
    async photo(slug: string, body: Buffer = JPEG): Promise<ShopperPhotoView> {
      const signed = await agent
        .post('/v1/public/tryon/photos/upload-url')
        .send({ shopSlug: slug, contentType: 'image/jpeg', bytes: body.length })
        .expect(201);
      const { photoId, uploadUrl, headers } = signed.body as {
        photoId: string;
        uploadUrl: string;
        headers: Record<string, string>;
      };
      expect((await fetch(uploadUrl, { method: 'PUT', headers, body })).status).toBe(200);
      const first = await agent.post(`/v1/public/tryon/photos/${photoId}/check`).expect(200);
      expect((first.body as ShopperPhotoView).status).toBe('CHECKING');
      await worker();
      return until(
        'photo check',
        async () =>
          (await agent.post(`/v1/public/tryon/photos/${photoId}/check`).expect(200))
            .body as ShopperPhotoView,
        (v) => v.status === 'APPROVED' || v.status === 'REJECTED',
      );
    },
    async create(slug: string, productId: string, photoId: string, expect_ = 201) {
      return agent
        .post('/v1/public/tryon/jobs')
        .send({ shopSlug: slug, productId, colorName: null, photoId, personaId: null })
        .expect(expect_);
    },
    async job(jobId: string): Promise<TryonJobView> {
      return (await agent.get(`/v1/public/tryon/jobs/${jobId}`).expect(200)).body as TryonJobView;
    },
    async finished(jobId: string): Promise<TryonJobView> {
      await worker();
      return until(
        'try-on result',
        () => this.job(jobId),
        (v) => v.status === 'SUCCEEDED' || v.status === 'FAILED',
      );
    },
  };
}

const captures = (jobId: string) => db.creditLedger.count({ where: { jobId, kind: 'CAPTURE' } });

beforeAll(async () => {
  t = await startApp({
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: inject('s3Endpoint'),
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
    JOBS_LISTENER: 'true',
  });
  db = createPrismaClient(inject('databaseUrl'));
  s3 = new S3Client({
    endpoint: inject('s3Endpoint'),
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: S3_TEST_USER, secretAccessKey: S3_TEST_PASSWORD },
  });
  await until(
    'jobs_done listener',
    () => Promise.resolve(t.app.get(JobsDoneListener).listening),
    Boolean,
  );
  await db.category.upsert({
    where: { id: 'kids.tshirt' },
    update: {},
    create: {
      id: 'kids.tshirt',
      nameFa: 'تی‌شرت بچگانه',
      garmentKind: 'TOP',
      consumerTryOnAllowed: false,
      measurementKeys: ['length'],
    },
  });
}, 120_000);

afterAll(async () => {
  s3.destroy();
  await db.$disconnect();
  await t.app.close();
});

describe('M1.9 try-on: the happy path', () => {
  it('consent → upload → free check → try-on → capture once on first delivery → delete', async () => {
    const s = await newSeller('tryon-main');
    const productId = await product(s);
    const shop = shopper();

    // No session cookie yet: nothing but availability is open.
    await shop.agent.post('/v1/public/tryon/photos/upload-url').send({}).expect(400);
    const none = await http()
      .post('/v1/public/tryon/photos/upload-url')
      .send({ shopSlug: s.slug, contentType: 'image/jpeg', bytes: 1000 })
      .expect(401);
    expect((none.body as { error: { code: string } }).error.code).toBe('TRYON_SESSION_REQUIRED');

    // Session without consent: no upload (step 1 comes first).
    await shop.agent
      .post('/v1/public/tryon/session')
      .send({ shopSlug: s.slug, consent: false })
      .expect(200);
    const noConsent = await shop.agent
      .post('/v1/public/tryon/photos/upload-url')
      .send({ shopSlug: s.slug, contentType: 'image/jpeg', bytes: 1000 })
      .expect(403);
    expect((noConsent.body as { error: { code: string } }).error.code).toBe(
      'TRYON_CONSENT_REQUIRED',
    );
    const session = await shop.consent(s.slug);
    expect(session).toEqual({ consented: true, photos: [] });

    const avail = (await http().get(`/v1/public/tryon/availability/${s.slug}/${productId}`))
      .body as TryonAvailability;
    expect(avail).toEqual({ available: true, count: 0, aiDown: false, multi: false });

    const before = await wallet(s);
    const photo = await shop.photo(s.slug);
    expect(photo).toMatchObject({ status: 'APPROVED', rejectReason: null });
    expect(photo.previewUrl).toContain('X-Amz-Expires=');
    // The photo check is free.
    expect(await wallet(s)).toEqual(before);
    const row = await db.shopperPhoto.findUniqueOrThrow({ where: { id: photo.id } });
    expect(row.storageKey).toMatch(/^p\/[0-9a-f]{32}$/);
    expect(row.expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);
    expect(await exists(row.storageKey)).toBe(true);

    const created = (await shop.create(s.slug, productId, photo.id)).body as TryonJobView;
    expect(created.status).toBe('QUEUED');
    expect(created.labels).toContain('PREVIEW_ONLY');
    expect(created.etaSeconds).toBeGreaterThan(0);
    expect(await wallet(s)).toEqual({ ...before, reserved: before.reserved + 4 });

    const job = await db.job.findUniqueOrThrow({ where: { id: created.id } });
    expect(job.type).toBe('CONSUMER_TRYON');
    expect(job.shopperSessionId).not.toBeNull();

    // Succeeded but not yet seen: still only reserved, no capture.
    await worker();
    await until(
      'job done',
      () => db.job.findUniqueOrThrow({ where: { id: created.id } }),
      (j) => j.status === 'SUCCEEDED',
    );
    expect(await captures(created.id)).toBe(0);

    const done = await shop.finished(created.id);
    expect(done.status).toBe('SUCCEEDED');
    expect(done.resultUrl).toContain(`/${SHOPPER_BUCKET}/tryon/${created.id}/`);
    expect(done.beforeUrl).toContain(`/${SHOPPER_BUCKET}/`);
    expect(await captures(created.id)).toBe(1);
    expect(await wallet(s)).toEqual({ balance: before.balance - 4, reserved: before.reserved });
    const outputKeys = (await db.job.findUniqueOrThrow({ where: { id: created.id } })).outputKeys;
    expect(outputKeys[0]).toMatch(new RegExp(`^tryon/${created.id}/`));
    expect(await exists(outputKeys[0] ?? '')).toBe(true);
    const trace = await db.generationTrace.count({ where: { jobId: created.id } });
    expect(trace).toBeGreaterThan(0);

    // Download again: free.
    await shop.job(created.id);
    expect(await captures(created.id)).toBe(1);

    // The product page count (seller turned it on).
    expect(
      (await http().get(`/v1/public/tryon/availability/${s.slug}/${productId}`)).body,
    ).toMatchObject({ count: 1 });

    // Session lists the approved photo for reuse.
    expect((await shop.consent(s.slug)).photos.map((p) => p.id)).toEqual([photo.id]);

    // «حذف عکس من»: the photo and every result made with it are gone at once.
    await shop.agent.delete(`/v1/public/tryon/photos/${photo.id}`).expect(204);
    expect(await exists(row.storageKey)).toBe(false);
    expect(await exists(outputKeys[0] ?? '')).toBe(false);
    const gone = await db.shopperPhoto.findUniqueOrThrow({ where: { id: photo.id } });
    expect(gone.deletedAt).not.toBeNull();
    await shop.agent.post(`/v1/public/tryon/photos/${photo.id}/check`).expect(404);
    await shop.create(s.slug, productId, photo.id, 404);
  }, 180_000);
});

describe('M1.9 try-on: rules', () => {
  it('a forbidden category or a kids product is refused before any photo or credit', async () => {
    const s = await newSeller('tryon-rules');
    const under = await product(s, 'restricted.underwear');
    const kids = await product(s, 'kids.tshirt');
    for (const id of [under, kids]) {
      expect(
        (await http().get(`/v1/public/tryon/availability/${s.slug}/${id}`)).body,
      ).toMatchObject({ available: false });
    }
    const shop = shopper();
    await shop.consent(s.slug);
    const photo = await shop.photo(s.slug);
    const before = await wallet(s);
    for (const id of [under, kids]) {
      const res = await shop.create(s.slug, id, photo.id, 403);
      expect((res.body as { error: { code: string } }).error.code).toBe('TRYON_NOT_ALLOWED');
    }
    expect(await wallet(s)).toEqual(before);
    expect(await db.job.count({ where: { shopId: s.shopId, type: 'CONSUMER_TRYON' } })).toBe(0);
  }, 180_000);

  it('a rejected photo costs nothing and cannot be used', async () => {
    const s = await newSeller('tryon-reject');
    const productId = await product(s);
    const shop = shopper();
    await shop.consent(s.slug);
    const before = await wallet(s);
    const bad = await shop.photo(s.slug, CORRUPT);
    expect(bad).toMatchObject({ status: 'REJECTED', rejectReason: 'CORRUPT', previewUrl: null });
    const res = await shop.create(s.slug, productId, bad.id, 409);
    expect((res.body as { error: { code: string } }).error.code).toBe('TRYON_PHOTO_NOT_READY');
    expect(await wallet(s)).toEqual(before);
  }, 180_000);

  it('try-on off, or no credit, hides the button', async () => {
    const off = await newSeller('tryon-off', 100, false);
    const p1 = await product(off);
    expect(
      (await http().get(`/v1/public/tryon/availability/${off.slug}/${p1}`)).body,
    ).toMatchObject({ available: false });
    // Monthly cap reached (0 here) works like an empty wallet: the button is hidden.
    const poor = await newSeller('tryon-poor', 0);
    await http()
      .patch(`/v1/shops/${poor.shopId}`)
      .set(bearer(poor.token))
      .send({ tryOnMonthlyCap: 0 })
      .expect(200);
    const p2 = await product(poor);
    expect(
      (await http().get(`/v1/public/tryon/availability/${poor.slug}/${p2}`)).body,
    ).toMatchObject({ available: false });
    const shop = shopper();
    await shop.consent(poor.slug);
    const photo = await shop.photo(poor.slug);
    const res = await shop.create(poor.slug, p2, photo.id, 409);
    expect((res.body as { error: { code: string } }).error.code).toBe('TRYON_UNAVAILABLE');
  }, 180_000);

  it('another session sees nothing of this one: photo, job, delete', async () => {
    const s = await newSeller('tryon-iso');
    const productId = await product(s);
    const a = shopper();
    await a.consent(s.slug);
    const photo = await a.photo(s.slug);
    const job = (await a.create(s.slug, productId, photo.id)).body as TryonJobView;

    const b = shopper();
    await b.consent(s.slug);
    await b.agent.get(`/v1/public/tryon/jobs/${job.id}`).expect(404);
    await b.agent.post(`/v1/public/tryon/photos/${photo.id}/check`).expect(404);
    await b.agent.delete(`/v1/public/tryon/photos/${photo.id}`).expect(404);
    await b.create(s.slug, productId, photo.id, 404);
    // A forged cookie is no session at all.
    await http()
      .get(`/v1/public/tryon/jobs/${job.id}`)
      .set('Cookie', `tryon_sid=${job.id}.deadbeef`)
      .expect(401);
    expect((await b.consent(s.slug)).photos).toEqual([]);
  }, 180_000);

  it('per-product daily limit (3) per session, also for simultaneous requests', async () => {
    const s = await newSeller('tryon-limit', 100);
    const productId = await product(s);
    const shop = shopper();
    await shop.consent(s.slug);
    const photo = await shop.photo(s.slug);
    // Five at once: the session lock lets exactly three through (docs/04 §4.3).
    const statuses = await Promise.all(
      Array.from({ length: 5 }, () =>
        shop.agent
          .post('/v1/public/tryon/jobs')
          .send({
            shopSlug: s.slug,
            productId,
            colorName: null,
            photoId: photo.id,
            personaId: null,
          })
          .then((r) => r.status),
      ),
    );
    expect(statuses.filter((x) => x === 201)).toHaveLength(3);
    expect(statuses.filter((x) => x === 429)).toHaveLength(2);
    const res = await shop.create(s.slug, productId, photo.id, 429);
    expect((res.body as { error: { code: string } }).error.code).toBe('TRYON_RATE_LIMITED');
    await worker();
  }, 180_000);
});

describe('M1.9 try-on: after the result', () => {
  it('feedback once, a report of the result, and the seller’s usage', async () => {
    const s = await newSeller('tryon-after');
    const productId = await product(s);
    const shop = shopper();
    await shop.consent(s.slug);
    const photo = await shop.photo(s.slug);
    const job = (await shop.create(s.slug, productId, photo.id)).body as TryonJobView;

    // No feedback before the result is seen.
    const early = await shop.agent
      .post(`/v1/public/tryon/jobs/${job.id}/feedback`)
      .send({ rating: 3 })
      .expect(409);
    expect((early.body as { error: { code: string } }).error.code).toBe('TRYON_NOT_DELIVERED');

    const done = await shop.finished(job.id);
    expect(done.feedbackGiven).toBe(false);
    await shop.agent
      .post(`/v1/public/tryon/jobs/${job.id}/feedback`)
      .send({ rating: 2, reasons: ['COLOR_WRONG'], retainConsent: false })
      .expect(204);
    expect((await shop.job(job.id)).feedbackGiven).toBe(true);
    await shop.agent
      .post(`/v1/public/tryon/jobs/${job.id}/feedback`)
      .send({ rating: 4 })
      .expect(409);

    // Report: only from the session that owns the result.
    const report = {
      shopSlug: s.slug,
      targetType: 'TRYON_RESULT',
      targetId: job.id,
      reason: 'OTHER',
    };
    await http().post('/v1/reports').send(report).expect(400);
    const created = await shop.agent.post('/v1/reports').send(report).expect(201);
    const row = await db.abuseReport.findUniqueOrThrow({
      where: { id: (created.body as { id: string }).id },
    });
    expect(row).toMatchObject({ shopId: s.shopId, targetType: 'TRYON_RESULT', targetId: job.id });

    const usage = (
      await http().get(`/v1/shops/${s.shopId}/tryon/usage`).set(bearer(s.token)).expect(200)
    ).body as TryonUsage;
    expect(usage).toMatchObject({
      enabled: true,
      showCount: true,
      usedThisMonth: 1,
      costCredits: 4,
    });
    await http().get(`/v1/shops/${s.shopId}/tryon/usage`).expect(401);
  }, 180_000);

  it('size fit after the order: one answer per order token', async () => {
    const s = await newSeller('tryon-fit');
    const productId = await product(s);
    const token = crypto.randomUUID();
    await http()
      .post('/v1/public/order-intents')
      .send({
        shopSlug: s.slug,
        productId,
        variantId: null,
        channel: 'WHATSAPP',
        afterTryOn: true,
        fitToken: token,
      })
      .expect(201);
    await http().post(`/v1/public/order-fit/${token}`).send({ fit: 'LARGE' }).expect(204);
    await http().post(`/v1/public/order-fit/${token}`).send({ fit: 'OK' }).expect(404);
    await http()
      .post(`/v1/public/order-fit/${crypto.randomUUID()}`)
      .send({ fit: 'OK' })
      .expect(404);
    const intent = await db.orderIntent.findFirstOrThrow({ where: { fitToken: token } });
    expect(intent.fitAnsweredAt).not.toBeNull();
    const fb = await db.feedback.findMany({ where: { shopId: s.shopId, target: 'SIZE_FIT' } });
    expect(fb).toHaveLength(1);
  }, 120_000);

  it('M2.3: the advisor suggestion is kept with the order and lands in the fit feedback', async () => {
    const s = await newSeller('size-advice');
    const productId = await product(s);
    const token = crypto.randomUUID();
    await http()
      .post('/v1/public/order-intents')
      .send({
        shopSlug: s.slug,
        productId,
        variantId: null,
        channel: 'WHATSAPP',
        fitToken: token,
        sizeAdvice: { size: 'M', confidence: 'HIGH' },
      })
      .expect(201);
    // Only the result: anything else in the advice (a body measurement) is refused.
    await http()
      .post('/v1/public/order-intents')
      .send({
        shopSlug: s.slug,
        productId,
        variantId: null,
        channel: 'WHATSAPP',
        sizeAdvice: { size: 'M', confidence: 'HIGH', chestCm: 96 },
      })
      .expect(400);
    await http()
      .post('/v1/public/order-intents')
      .send({
        shopSlug: s.slug,
        productId,
        variantId: null,
        channel: 'WHATSAPP',
        sizeAdvice: { size: 'M', confidence: '90%' },
      })
      .expect(400);
    const intent = await db.orderIntent.findFirstOrThrow({ where: { fitToken: token } });
    expect(intent).toMatchObject({ adviceSize: 'M', adviceConfidence: 'HIGH' });
    // docs/06: «کوتاه» and «بلند» are answers too.
    await http().post(`/v1/public/order-fit/${token}`).send({ fit: 'SHORT' }).expect(204);
    const [fb] = await db.feedback.findMany({ where: { shopId: s.shopId, target: 'SIZE_FIT' } });
    expect(fb?.meta).toMatchObject({ fit: 'SHORT', adviceSize: 'M', adviceConfidence: 'HIGH' });
  }, 120_000);
});

describe('M3.2 size-aware try-on (ADR 0030)', () => {
  const measure = (s: Seller, productId: string, measured: boolean) =>
    http()
      .put(`/v1/shops/${s.shopId}/products/${productId}/measurements`)
      .set(bearer(s.token))
      .send({ measured, values: [{ size: 'M', key: 'length', valueCm: 74 }] })
      .expect(200);
  const create = (
    shop: ReturnType<typeof shopper>,
    slug: string,
    productId: string,
    photoId: string,
    extra: { heightCm?: number | null; size?: string | null },
  ) =>
    shop.agent
      .post('/v1/public/tryon/jobs')
      .send({ shopSlug: slug, productId, colorName: null, photoId, personaId: null, ...extra })
      .expect(201)
      .then((r) => r.body as TryonJobView);

  it('height + a measured length: the plan goes to the worker and the label shows', async () => {
    const s = await newSeller('tryon-geom');
    const productId = await product(s);
    await measure(s, productId, true);
    const shop = shopper();
    await shop.consent(s.slug);
    const photo = await shop.photo(s.slug);

    const withHeight = await create(shop, s.slug, productId, photo.id, {
      heightCm: 168,
      size: 'M',
    });
    expect(withHeight.labels).toContain('LENGTH_FROM_MEASUREMENTS');
    expect(withHeight.labels).not.toContain('LENGTH_UNKNOWN');
    expect(withHeight.size).toBe('M');
    const job = await db.job.findUniqueOrThrow({ where: { id: withHeight.id } });
    const input = job.input as {
      structured: Record<string, unknown>;
      tryon: Record<string, unknown>;
    };
    expect(input.structured).toMatchObject({
      garmentKind: 'TOP',
      lengthCm: 74,
      modelHeightCm: 168,
      inseamCm: null,
      sleeveCm: null,
      legOpeningCm: null,
    });
    expect(input.tryon).toMatchObject({ lengthFromMeasurements: true, size: 'M' });
    // The height lives in this job's input only, never with the photo.
    const photoRow = await db.shopperPhoto.findUniqueOrThrow({ where: { id: photo.id } });
    // (No field holds it; ids and keys are random, so match whole values, not substrings.)
    expect(Object.values(photoRow).filter((v) => v === 168 || v === '168')).toEqual([]);
    expect(JSON.stringify(photoRow)).not.toMatch(/height/i);

    // No height typed: the length is still drawn from the size, but no «اندازه واقعی» label.
    const noHeight = await create(shop, s.slug, productId, photo.id, {});
    expect(noHeight.labels).not.toContain('LENGTH_FROM_MEASUREMENTS');
    const noHeightJob = await db.job.findUniqueOrThrow({ where: { id: noHeight.id } });
    expect(
      (noHeightJob.input as { structured: { modelHeightCm: unknown } }).structured,
    ).toMatchObject({ modelHeightCm: null, lengthCm: 74 });

    // An unknown size falls back to the model's size; out-of-range heights are refused.
    await shop.agent
      .post('/v1/public/tryon/jobs')
      .send({
        shopSlug: s.slug,
        productId,
        colorName: null,
        photoId: photo.id,
        personaId: null,
        heightCm: 90,
      })
      .expect(400);
  }, 180_000);

  it('a declared (not tape-measured) length never gets the label, even with a height', async () => {
    const s = await newSeller('tryon-geom-declared');
    const productId = await product(s);
    await measure(s, productId, false);
    const shop = shopper();
    await shop.consent(s.slug);
    const photo = await shop.photo(s.slug);
    const view = await create(shop, s.slug, productId, photo.id, { heightCm: 170, size: 'M' });
    expect(view.labels).not.toContain('LENGTH_FROM_MEASUREMENTS');
    expect(view.labels).not.toContain('LENGTH_UNKNOWN');
  }, 180_000);
});

describe('M3.4 layered try-on (ADR 0032)', () => {
  const layered = (
    shop: ReturnType<typeof shopper>,
    slug: string,
    productId: string,
    photoId: string,
    extra: { productId: string }[],
    startFromJobId: string | null = null,
    status = 201,
  ) =>
    shop.agent
      .post('/v1/public/tryon/jobs')
      .send({
        shopSlug: slug,
        productId,
        colorName: null,
        photoId,
        personaId: null,
        extra,
        startFromJobId,
      })
      .expect(status);
  const setMulti = (value: { mode: string; shopIds: string[]; goldenAcceptance: number | null }) =>
    t.app.get(SettingsService).set('tryon.multi', value);

  it('buyer funds the layered look across participating tenants only', async () => {
    const a = await newSeller('buyer-layer-main', 0),
      b = await newSeller('buyer-layer-second', 0);
    const shirt = await product(a, 'top.shirt'),
      trousers = await product(b, 'bottom.trousers');
    const { userId, token } = await t.login(nextPhone());
    const credits = t.app.get(CreditsService);
    await credits.adminGrant({
      owner: { userId },
      direction: 'GRANT',
      amount: 10,
      reasonCode: 'TEST',
      reasonText: 'integration',
      idempotencyKey: 'test-multi-' + userId,
      actorUserId: userId,
    });
    const shop = shopper();
    await shop.consent(a.slug);
    const photo = await shop.photo(a.slug);
    const call = (price: number) =>
      shop.agent
        .post('/v1/public/tryon/jobs')
        .set(bearer(token))
        .set('Idempotency-Key', 'buyer-test')
        .send({
          buyerMaxCredits: price,
          shopSlug: a.slug,
          productId: shirt,
          photoId: photo.id,
          extra: [{ productId: trousers, shopSlug: b.slug }],
        });
    try {
      await setMulti({ mode: 'RESEARCH', shopIds: [a.shopId], goldenAcceptance: null });
      await call(8).expect(409);
      await setMulti({ mode: 'RESEARCH', shopIds: [a.shopId, b.shopId], goldenAcceptance: null });
      await call(7).expect(400);
      const result = (await call(8).expect(201)).body as TryonJobView;
      expect((await call(8)).body).toMatchObject({ id: result.id });
      const job = await db.job.findUniqueOrThrow({ where: { id: result.id } });
      expect(job.input).toMatchObject({
        refs: [
          { role: 'PERSON' },
          { role: 'GARMENT', garmentShopId: b.shopId },
          { role: 'GARMENT' },
        ],
      });
      expect((await shop.finished(result.id)).status).toBe('SUCCEEDED');
      expect(await credits.find({ userId })).toMatchObject({ balance: 2, reserved: 0 });
    } finally {
      await setMulti({ mode: 'OFF', shopIds: [], goldenAcceptance: null });
    }
  }, 180000);

  it('off by default; for a research shop the pieces go on in layer order, each paid; a swap keeps the pieces under it', async () => {
    const s = await newSeller('tryon-layers');
    const trousers = await product(s, 'bottom.trousers');
    const coat = await product(s, 'outer.coat');
    const shirt = await product(s, 'top.shirt');
    const shirt2 = await product(s, 'top.blouse');
    const kids = await product(s, 'kids.tshirt');
    const shop = shopper();
    await shop.consent(s.slug);
    const photo = await shop.photo(s.slug);
    try {
      // Off: not offered, and a request is refused.
      const off = await layered(shop, s.slug, trousers, photo.id, [{ productId: coat }], null, 409);
      expect((off.body as { error: { code: string } }).error.code).toBe('TRYON_MULTI_UNAVAILABLE');
      // Public without a passed golden set is still not public.
      await setMulti({ mode: 'PUBLIC', shopIds: [], goldenAcceptance: 0.69 });
      await layered(shop, s.slug, trousers, photo.id, [{ productId: coat }], null, 409);

      await setMulti({ mode: 'RESEARCH', shopIds: [s.shopId], goldenAcceptance: null });
      const avail = await http()
        .get(`/v1/public/tryon/availability/${s.slug}/${trousers}`)
        .expect(200);
      expect((avail.body as { multi: boolean }).multi).toBe(true);

      // Two pieces on one layer, or a kids piece, are refused before any credit.
      const same = await layered(shop, s.slug, shirt, photo.id, [{ productId: shirt2 }], null, 400);
      expect((same.body as { error: { code: string } }).error.code).toBe('TRYON_MULTI_INVALID');
      await layered(shop, s.slug, coat, photo.id, [{ productId: kids }], null, 403);

      // The coat is asked first, yet the trousers (lower layer) go on first.
      const first = (await layered(shop, s.slug, coat, photo.id, [{ productId: trousers }]))
        .body as TryonJobView;
      expect(first.pieces).toEqual([trousers, coat]);
      const row = await db.job.findUniqueOrThrow({ where: { id: first.id } });
      expect(row.costCredits).toBe(8); // 2 pieces × 4
      const input = row.input as {
        refs: { role: string }[];
        layers: { garment: number; layer: string; structured: { category: string } }[];
        startFrom: unknown;
      };
      expect(input.refs.map((r) => r.role)).toEqual(['PERSON', 'GARMENT', 'GARMENT']);
      expect(input.layers.map((l) => [l.garment, l.layer, l.structured.category])).toEqual([
        [0, 'BOTTOM', 'bottom.trousers'],
        [1, 'OUTER', 'outer.coat'],
      ]);
      expect(input.startFrom).toBeNull();
      const done = await shop.finished(first.id);
      expect(done.status).toBe('SUCCEEDED');
      const finished = await db.job.findUniqueOrThrow({ where: { id: first.id } });
      expect(finished.outputKeys).toHaveLength(2);

      // Swap the coat for a shirt: the trousers step is locked (not made, not paid again).
      const swap = (
        await layered(shop, s.slug, trousers, photo.id, [{ productId: shirt }], first.id)
      ).body as TryonJobView;
      const swapRow = await db.job.findUniqueOrThrow({ where: { id: swap.id } });
      expect(swapRow.costCredits).toBe(4);
      const start = (swapRow.input as { startFrom: { jobId: string; step: number; key: string } })
        .startFrom;
      expect(start).toMatchObject({ jobId: first.id, step: 1 });
      expect(finished.outputKeys).toContain(start.key);
      expect((await shop.finished(swap.id)).status).toBe('SUCCEEDED');

      // Deleting the photo removes every step image of every layered job.
      await shop.agent.delete(`/v1/public/tryon/photos/${photo.id}`).expect(204);
      for (const key of [...finished.outputKeys]) expect(await exists(key)).toBe(false);
    } finally {
      await setMulti({ mode: 'OFF', shopIds: [], goldenAcceptance: null });
    }
  }, 300_000);
});
