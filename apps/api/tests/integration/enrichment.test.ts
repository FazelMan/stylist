// docs/phases/phase-1-mvp.md M1.8: attribute enrichment against real Postgres, Redis, MinIO and
// the real Python worker with FAKE_PROVIDER=1 (FakeAdapter answers a valid instance of the JSON
// schema). Debounce, unchanged images, monthly cap, proposals, merchant feedback, suggestions.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ProductSuggestions } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { SettingsService } from '../../src/infra/settings.service';
import { EnrichmentService, jalaliMonthStart } from '../../src/modules/catalog';
import { JobsDoneListener } from '../../src/modules/jobs';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

/** Free text of the FakeAdapter's JSON answer (ai_worker.router.fake.FAKE_TEXT). */
const FAKE_TEXT = 'نمونه آزمایشی';
const JPEG = readFileSync(path.join(__dirname, '../fixtures/garment-600x800.jpg'));

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98938${String(2_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const dbUrl = () => inject('databaseUrl');
const s3 = () => inject('s3Endpoint');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(
  what: string,
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  timeoutMs = 30_000,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(v)}`);
    await sleep(100);
  }
}

interface Seller {
  token: string;
  shopId: string;
}

async function newSeller(slug: string): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const shop = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  return { token: owner.token, shopId: (shop.body as { id: string }).id };
}

async function newProduct(s: Seller, title = 'پیراهن مردانه'): Promise<string> {
  const res = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title, categoryId: 'top.shirt', gender: 'MALE' })
    .expect(201);
  return (res.body as { id: string }).id;
}

/** Uploads one image to a product and lets the real worker process it (MEDIA_PROCESS). */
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
  await drainWorker(dbUrl(), s3());
  return mediaId;
}

const enrichJobs = (productId: string) =>
  db.job.findMany({
    where: { type: 'ENRICH_ATTRIBUTES', input: { path: ['productId'], equals: productId } },
    orderBy: { createdAt: 'asc' },
  });

const refsOf = (input: unknown) =>
  (input as { refs: { mediaId: string }[] }).refs.map((r) => r.mediaId);

/** Makes the debounced job runnable now and lets the worker run it. */
async function runEnrichment(jobId: string): Promise<void> {
  await db.job.update({ where: { id: jobId }, data: { runAfter: new Date(Date.now() - 1000) } });
  await drainWorker(dbUrl(), s3());
  await until(
    'enrichment finished',
    () => db.job.findUniqueOrThrow({ where: { id: jobId } }),
    (j) => j.status === 'SUCCEEDED' || j.status === 'FAILED',
  );
}

const suggestions = async (s: Seller, productId: string) =>
  (
    await http()
      .get(`/v1/shops/${s.shopId}/products/${productId}/suggestions`)
      .set(bearer(s.token))
      .expect(200)
  ).body as ProductSuggestions;

beforeAll(async () => {
  t = await startApp({
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: s3(),
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
    JOBS_LISTENER: 'true',
  });
  db = createPrismaClient(dbUrl());
  await until(
    'jobs_done listener',
    () => Promise.resolve(t.app.get(JobsDoneListener).listening),
    Boolean,
  );
});

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('M1.8 task 1: ENRICH_ATTRIBUTES on create or main-image change, 5-minute debounce', () => {
  it('no image → no job; image approved → one debounced job; second image → same job, pushed back', async () => {
    const s = await newSeller('m18-debounce');
    const productId = await newProduct(s);
    expect(await enrichJobs(productId)).toHaveLength(0);

    const first = await upload(s, productId);
    const [job] = await until(
      'enrichment job',
      () => enrichJobs(productId),
      (j) => j.length > 0,
    );
    if (!job) throw new Error('no job');
    expect(job.status).toBe('QUEUED');
    expect(job.costCredits).toBe(0);
    expect(refsOf(job.input)).toEqual([first]);
    const runAfter = job.runAfter?.getTime() ?? 0;
    expect(runAfter - job.createdAt.getTime()).toBeGreaterThan(4.5 * 60_000);
    // The worker does not claim it before runAfter.
    await drainWorker(dbUrl(), s3());
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe('QUEUED');

    const second = await upload(s, productId);
    const jobs = await until(
      'debounced input',
      () => enrichJobs(productId),
      (j) => j.length === 1 && refsOf(j[0]?.input).length === 2,
    );
    expect(refsOf(jobs[0]?.input)).toEqual([first, second]);
    expect(jobs[0]?.runAfter?.getTime() ?? 0).toBeGreaterThan(runAfter);
  });

  it('a job the worker already claimed is not debounced: a new image makes a new job', async () => {
    const s = await newSeller('m18-claimed');
    const productId = await newProduct(s);
    const a = await upload(s, productId);
    const [job] = await until(
      'job',
      () => enrichJobs(productId),
      (j) => j.length > 0,
    );
    if (!job) throw new Error('no job');
    // The worker claims it between the schedule's lookup and its update (simulated).
    await db.job.update({ where: { id: job.id }, data: { status: 'RUNNING' } });
    const b = await upload(s, productId);
    const jobs = await until(
      'second job',
      () => enrichJobs(productId),
      (j) => j.length === 2,
    );
    expect(refsOf(jobs[0]?.input)).toEqual([a]);
    expect(refsOf(jobs[1]?.input)).toEqual([a, b]);
    expect(jobs[1]?.status).toBe('QUEUED');
  });

  it('same main images after a finished job → nothing new; new order → a new job', async () => {
    const s = await newSeller('m18-unchanged');
    const productId = await newProduct(s);
    const a = await upload(s, productId);
    const b = await upload(s, productId);
    const [job] = await until(
      'job',
      () => enrichJobs(productId),
      (j) => j.length > 0,
    );
    if (!job) throw new Error('no job');
    await runEnrichment(job.id);
    const enrichment = t.app.get(EnrichmentService);
    expect(await enrichment.trigger(s.shopId, productId, 'image')).toEqual({
      jobId: null,
      outcome: 'unchanged',
    });
    // Moving the first image last changes the main image.
    await http()
      .patch(`/v1/shops/${s.shopId}/media/${a}`)
      .set(bearer(s.token))
      .send({ position: 5 })
      .expect(200);
    const jobs = await until(
      'new job',
      () => enrichJobs(productId),
      (j) => j.length === 2,
    );
    expect(refsOf(jobs[1]?.input)).toEqual([b, a]);
  });
});

describe('M1.8 task 2: proposals, panel suggestions and merchant feedback', () => {
  it('worker result → AI_EXTRACTED attributes; confirm, correct, reject → Feedback; rejected not proposed again', async () => {
    const s = await newSeller('m18-propose');
    const productId = await newProduct(s);
    await upload(s, productId);
    const [job] = await until(
      'job',
      () => enrichJobs(productId),
      (j) => j.length > 0,
    );
    if (!job) throw new Error('no job');
    await runEnrichment(job.id);

    const attrs = await until(
      'proposals',
      () => db.productAttribute.findMany({ where: { productId } }),
      (a) => a.length > 0,
    );
    expect(attrs.every((a) => a.source === 'AI_EXTRACTED' && a.verifiedAt === null)).toBe(true);
    const byKey = new Map(attrs.map((a) => [a.key, a.value]));
    expect(byKey.get('fit')).toBe('SLIM'); // FakeAdapter: first enum value
    expect(await db.garmentMeasurement.count({ where: { productId } })).toBe(0);
    const traces = await db.generationTrace.findMany({ where: { jobId: job.id } });
    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({
      adapter: 'fake:apinex/openai_chat',
      providerModel: 'free/claude-sonnet-4.6',
      promptVersion: 'attribute_extraction/default@1',
      finalVerdict: 'PASS',
    });

    // Storefront shows only merchant-confirmed attributes (Q77, Q170).
    const put = await http()
      .put(`/v1/shops/${s.shopId}/products/${productId}/attributes`)
      .set(bearer(s.token))
      .send({ attributes: { fit: 'SLIM', pattern: 'STRIPED', sleeve_type: null } })
      .expect(200);
    const saved = (put.body as { attributes: { key: string; source: string }[] }).attributes;
    expect(saved.find((a) => a.key === 'fit')?.source).toBe('MERCHANT_DECLARED');
    expect(saved.some((a) => a.key === 'sleeve_type')).toBe(false);

    const feedback = await until(
      'feedback',
      () => db.feedback.findMany({ where: { productId, target: 'ATTRIBUTE' } }),
      (f) => f.length === 3,
    );
    const outcomes = Object.fromEntries(
      feedback.map((f) => {
        const meta = f.meta as { key: string; outcome: string };
        return [meta.key, meta.outcome];
      }),
    );
    expect(outcomes).toEqual({ fit: 'ACCEPTED', pattern: 'CORRECTED', sleeve_type: 'REJECTED' });
    expect(feedback.every((f) => f.jobId === job.id && f.actor === 'MERCHANT')).toBe(true);

    // A re-delivered notification proposes again, but never the rejected value.
    await t.app.get(JobsDoneListener).handle(job.id);
    expect(await db.productAttribute.count({ where: { productId, key: 'sleeve_type' } })).toBe(0);
    expect(
      await db.productAttribute.findFirstOrThrow({ where: { productId, key: 'pattern' } }),
    ).toMatchObject({ value: 'STRIPED', source: 'MERCHANT_DECLARED' });
  });

  it('title suggestion applies only on click; dismissing hides it; both are Feedback', async () => {
    const s = await newSeller('m18-title');
    const productId = await newProduct(s, 'پیراهن');
    await upload(s, productId);
    const [job] = await until(
      'job',
      () => enrichJobs(productId),
      (j) => j.length > 0,
    );
    if (!job) throw new Error('no job');
    await runEnrichment(job.id);

    const before = await suggestions(s, productId);
    expect(before).toMatchObject({ status: 'SUCCEEDED', jobId: job.id, title: FAKE_TEXT });
    expect(before.description).toBe(FAKE_TEXT);
    const product = await db.product.findUniqueOrThrow({ where: { id: productId } });
    expect(product.title).toBe('پیراهن'); // never applied without a click

    const accepted = await http()
      .post(`/v1/shops/${s.shopId}/products/${productId}/suggestions/decision`)
      .set(bearer(s.token))
      .send({ jobId: job.id, field: 'title', accept: true })
      .expect(200);
    expect((accepted.body as ProductSuggestions).title).toBeNull();
    expect((await db.product.findUniqueOrThrow({ where: { id: productId } })).title).toBe(
      FAKE_TEXT,
    );

    const dismissed = await http()
      .post(`/v1/shops/${s.shopId}/products/${productId}/suggestions/decision`)
      .set(bearer(s.token))
      .send({ jobId: job.id, field: 'description', accept: false })
      .expect(200);
    expect((dismissed.body as ProductSuggestions).description).toBeNull();
    expect(
      (await db.product.findUniqueOrThrow({ where: { id: productId } })).description,
    ).toBeNull();
    const fb = await db.feedback.findMany({ where: { productId, target: 'ATTRIBUTE' } });
    expect(fb.map((f) => (f.meta as { outcome: string }).outcome).sort()).toEqual([
      'ACCEPTED',
      'REJECTED',
    ]);
    // A stale job id is refused.
    await http()
      .post(`/v1/shops/${s.shopId}/products/${productId}/suggestions/decision`)
      .set(bearer(s.token))
      .send({ jobId: 'other', field: 'title', accept: true })
      .expect(404);
  });

  it('a VIEWER reads suggestions but cannot decide or refresh', async () => {
    const s = await newSeller('m18-roles');
    const productId = await newProduct(s);
    const viewer = await t.login(nextPhone());
    await db.shopMember.create({
      data: { shopId: s.shopId, userId: viewer.userId, role: 'VIEWER' },
    });
    await http()
      .get(`/v1/shops/${s.shopId}/products/${productId}/suggestions`)
      .set(bearer(viewer.token))
      .expect(200);
    await http()
      .post(`/v1/shops/${s.shopId}/products/${productId}/suggestions/refresh`)
      .set(bearer(viewer.token))
      .expect(403);
  });
});

describe('M1.8: manual refresh and the monthly cap (Q169)', () => {
  it('refresh needs an image, runs at once, and respects the cap', async () => {
    const s = await newSeller('m18-cap');
    const first = await newProduct(s);
    await http()
      .post(`/v1/shops/${s.shopId}/products/${first}/suggestions/refresh`)
      .set(bearer(s.token))
      .expect(409); // ENRICH_NO_IMAGE
    await upload(s, first);
    await until(
      'job',
      () => enrichJobs(first),
      (j) => j.length > 0,
    );

    const res = await http()
      .post(`/v1/shops/${s.shopId}/products/${first}/suggestions/refresh`)
      .set(bearer(s.token))
      .set('Idempotency-Key', 'refresh-1')
      .expect(200);
    expect((res.body as ProductSuggestions).status).toBe('QUEUED');
    const [queued] = await enrichJobs(first);
    expect(queued?.runAfter?.getTime() ?? Infinity).toBeLessThanOrEqual(Date.now());

    const settings = t.app.get(SettingsService);
    await db.setting.upsert({
      where: { key: 'enrichment.monthlyProductCap' },
      create: { key: 'enrichment.monthlyProductCap', value: 1 },
      update: { value: 1 },
    });
    settings.invalidate('enrichment.monthlyProductCap');
    const second = await newProduct(s, 'شلوار');
    await upload(s, second);
    // Automatic trigger over the cap: silently nothing.
    expect(await enrichJobs(second)).toHaveLength(0);
    const capped = await http()
      .post(`/v1/shops/${s.shopId}/products/${second}/suggestions/refresh`)
      .set(bearer(s.token))
      .expect(429);
    expect(capped.body).toMatchObject({ error: { code: 'ENRICH_CAP_REACHED' } });
    const sug = await suggestions(s, first);
    expect(sug.usage).toEqual({ used: 1, cap: 1 });
    await db.setting.delete({ where: { key: 'enrichment.monthlyProductCap' } });
    settings.invalidate('enrichment.monthlyProductCap');
  });

  it('the Jalali month starts on day 1 in Tehran', () => {
    const start = jalaliMonthStart(new Date('2026-12-07T12:00:00Z')); // 16 Azar 1405
    expect(start.toISOString()).toBe('2026-11-21T20:30:00.000Z'); // 1 Azar 1405, 00:00 Tehran
  });
});
