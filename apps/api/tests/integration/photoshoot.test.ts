// docs/phases/phase-1-mvp.md M1.7 الف: virtual photoshoot against real Postgres, Redis, MinIO and
// the real Python worker with FAKE_PROVIDER=1. Preflight issues, identity pack (synthetic, consent,
// lock), whole-collection reservation, Media made from outputs, approve / reject / regenerate (two
// free, third paid), publish to the storefront and as a ZIP, idempotency and tenant isolation.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import type { BatchView, BrandKit, IdentityPackView, PreflightResult } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { CreditsService } from '../../src/modules/credits';
import { JobsDoneListener } from '../../src/modules/jobs';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

const BIG = readFileSync(path.join(__dirname, '../fixtures/garment-1200x1600.jpg'));

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98937${String(3_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const dbUrl = () => inject('databaseUrl');
const s3 = () => inject('s3Endpoint');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(
  what: string,
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  timeoutMs = 60_000,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(v)}`);
    await sleep(150);
  }
}

interface Seller {
  token: string;
  shopId: string;
  userId: string;
}

async function newSeller(slug: string, credits = 500): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const shop = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  const shopId = (shop.body as { id: string }).id;
  if (credits > 0)
    await t.app.get(CreditsService).adminGrant({
      owner: { shopId },
      direction: 'GRANT',
      amount: credits,
      reasonCode: 'TEST',
      reasonText: 'integration setup',
      idempotencyKey: `it-ps-${shopId}`,
      actorUserId: owner.userId,
    });
  return { token: owner.token, shopId, userId: owner.userId };
}

const available = async (s: Seller) => {
  const a = await db.creditAccount.findFirstOrThrow({ where: { shopId: s.shopId } });
  return a.balance - a.reserved;
};

/** Uploads an image (to a product or loose) and lets the real worker approve it. */
async function upload(s: Seller, productId: string | null): Promise<string> {
  const signed = await http()
    .post(`/v1/shops/${s.shopId}/media/upload-url`)
    .set(bearer(s.token))
    .send({ contentType: 'image/jpeg', bytes: BIG.length, productId })
    .expect(201);
  const { uploadUrl, headers, mediaId } = signed.body as {
    uploadUrl: string;
    headers: Record<string, string>;
    mediaId: string;
  };
  expect((await fetch(uploadUrl, { method: 'PUT', headers, body: BIG })).status).toBe(200);
  await http()
    .post(`/v1/shops/${s.shopId}/media/${mediaId}/complete`)
    .set(bearer(s.token))
    .expect(200);
  await drainWorker(dbUrl(), s3());
  const m = await db.media.findUniqueOrThrow({ where: { id: mediaId } });
  expect(m.status).toBe('APPROVED');
  return mediaId;
}

interface Product {
  id: string;
  front: string;
  back: string | null;
}

/** A product ready for the photoshoot (variants, measurements, spec, front and maybe back). */
async function readyProduct(s: Seller, opts: { back?: boolean; spec?: boolean } = {}) {
  const res = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title: 'پیراهن عکاسی', categoryId: 'top.shirt', gender: 'FEMALE' })
    .expect(201);
  const id = (res.body as { id: string }).id;
  const base = `/v1/shops/${s.shopId}/products/${id}`;
  await http()
    .put(`${base}/variants`)
    .set(bearer(s.token))
    .send({
      variants: ['S', 'M'].map((size) => ({
        colorName: 'قرمز',
        colorHex: '#B02C34',
        size,
        priceRial: '12500000',
        sku: `SKU-${size}`,
      })),
    })
    .expect(200);
  await http()
    .put(`${base}/measurements`)
    .set(bearer(s.token))
    .send({
      measured: true,
      values: ['length', 'chest_flat', 'shoulder', 'sleeve_length'].map((key, i) => ({
        size: 'M',
        key,
        valueCm: [70, 52, 44, 60][i],
      })),
    })
    .expect(200);
  const front = await upload(s, id);
  await http()
    .post(`${base}/garment-photos`)
    .set(bearer(s.token))
    .send({ role: 'FRONT', mediaId: front })
    .expect(200);
  let back: string | null = null;
  if (opts.back) {
    back = await upload(s, id);
    await http()
      .post(`${base}/garment-photos`)
      .set(bearer(s.token))
      .send({ role: 'BACK', mediaId: back, colorName: 'قرمز', colorTarget: '#b02c34' })
      .expect(200);
  }
  if (opts.spec !== false) {
    await http()
      .put(`${base}/photoshoot-spec`)
      .set(bearer(s.token))
      .send({ knitType: 'PLAIN', thickness: 'MEDIUM', modelWearsSize: 'M' })
      .expect(200);
  }
  return { id, front, back } satisfies Product;
}

/** A synthetic pack made by the real worker (Fake), then locked. */
async function lockedPack(s: Seller): Promise<IdentityPackView> {
  const created = await http()
    .post(`/v1/shops/${s.shopId}/identity-packs`)
    .set(bearer(s.token))
    .send({
      kind: 'SYNTHETIC',
      name: 'مدل برند',
      description: {
        gender: 'FEMALE',
        ageBand: '26_35',
        heightCm: 170,
        bodyShape: 'AVERAGE',
        skinTone: 'MEDIUM',
        hair: 'LONG_WAVY',
      },
    })
    .expect(201);
  const pack = created.body as IdentityPackView;
  expect(pack.status).toBe('GENERATING');
  await drainWorker(dbUrl(), s3());
  const ready = await until(
    'pack ready',
    async () =>
      (
        (await http().get(`/v1/shops/${s.shopId}/identity-packs`).set(bearer(s.token)).expect(200))
          .body as IdentityPackView[]
      ).find((p) => p.id === pack.id),
    (p) => p?.status === 'READY',
  );
  expect(ready?.images).toHaveLength(6);
  const locked = await http()
    .patch(`/v1/shops/${s.shopId}/identity-packs/${pack.id}`)
    .set(bearer(s.token))
    .send({ lock: true })
    .expect(200);
  expect((locked.body as IdentityPackView).status).toBe('LOCKED');
  return locked.body as IdentityPackView;
}

const preflight = async (s: Seller, body: object) =>
  (
    await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/preflight`)
      .set(bearer(s.token))
      .send(body)
      .expect(200)
  ).body as PreflightResult;

const getBatch = async (s: Seller, id: string) =>
  (
    await http()
      .get(`/v1/shops/${s.shopId}/photoshoot/batches/${id}`)
      .set(bearer(s.token))
      .expect(200)
  ).body as BatchView;

/** Runs the worker until every shot of the batch is final. */
async function finishBatch(s: Seller, id: string): Promise<BatchView> {
  await drainWorker(dbUrl(), s3());
  return until(
    'batch review',
    () => getBatch(s, id),
    (b) =>
      b.rows.every((r) => r.shots.every((c) => !['QUEUED', 'RUNNING'].includes(c.status))) &&
      b.rows.every((r) => r.shots.every((c) => c.status === 'FAILED' || c.images.length > 0)),
  );
}

/** Names of the entries of a stored ZIP (local file headers). */
function zipNames(buf: Buffer): string[] {
  const names: string[] = [];
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const method = buf.readUInt16LE(i + 8);
    const size = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const extra = buf.readUInt16LE(i + 28);
    names.push(buf.subarray(i + 30, i + 30 + nameLen).toString('utf8'));
    const data = buf.subarray(i + 30 + nameLen + extra, i + 30 + nameLen + extra + size);
    if (method === 8) inflateRawSync(data);
    i += 30 + nameLen + extra + size;
  }
  return names;
}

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

describe('M1.7 الف tasks 1 and 3: garment spec, identity pack', () => {
  it('spec needs a variant size; garment photo must be an approved image of the product', async () => {
    const s = await newSeller('ps-spec');
    const p = await readyProduct(s, { spec: false });
    const base = `/v1/shops/${s.shopId}/products/${p.id}`;
    const bad = await http()
      .put(`${base}/photoshoot-spec`)
      .set(bearer(s.token))
      .send({ knitType: 'RIB', thickness: 'THICK', modelWearsSize: 'XXL' })
      .expect(400);
    expect(bad.body).toMatchObject({ error: { code: 'PHOTOSHOOT_SIZE_UNKNOWN' } });
    const ok = await http()
      .put(`${base}/photoshoot-spec`)
      .set(bearer(s.token))
      .send({ knitType: 'RIB', thickness: 'THICK', modelWearsSize: 'S' })
      .expect(200);
    expect(ok.body).toMatchObject({ knitType: 'RIB', thickness: 'THICK', modelWearsSize: 'S' });
    expect((ok.body as { photos: unknown[] }).photos).toHaveLength(1);
    // A loose image (no product) is not this product's photo.
    const loose = await upload(s, null);
    const wrong = await http()
      .post(`${base}/garment-photos`)
      .set(bearer(s.token))
      .send({ role: 'BACK', mediaId: loose })
      .expect(400);
    expect(wrong.body).toMatchObject({ error: { code: 'GARMENT_PHOTO_MEDIA_INVALID' } });
    const hex = await http()
      .post(`${base}/garment-photos`)
      .set(bearer(s.token))
      .send({ role: 'COLOR_REFERENCE', mediaId: p.front, colorTarget: 'PANTONE 18-1663' })
      .expect(400);
    expect(hex.body).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
  });

  it('synthetic pack: 20 credits, six images, lock only when ready; real pack needs consent', async () => {
    const s = await newSeller('ps-pack', 100);
    const before = await available(s);
    const pack = await lockedPack(s);
    expect(await available(s)).toBe(before - 20);
    expect(pack.kind).toBe('SYNTHETIC');
    const persona = await db.identityPack.findUniqueOrThrow({ where: { id: pack.id } });
    expect(persona.refImageKeys).toHaveLength(6);
    // The pack images are AI generated and approved (usable as references).
    const media = await db.media.findMany({ where: { storageKey: { in: persona.refImageKeys } } });
    expect(media.every((m) => m.aiGenerated && m.status === 'APPROVED')).toBe(true);

    const photos: string[] = [];
    for (let i = 0; i < 6; i++) photos.push(await upload(s, null));
    const consent = await upload(s, null);
    const expired = await http()
      .post(`/v1/shops/${s.shopId}/identity-packs`)
      .set(bearer(s.token))
      .send({
        kind: 'UPLOADED_CONSENTED',
        name: 'مدل واقعی',
        gender: 'FEMALE',
        heightCm: 168,
        mediaIds: photos,
        consentMediaId: consent,
        consentExpiresAt: new Date(Date.now() - 86_400_000).toISOString(),
      })
      .expect(400);
    expect(expired.body).toMatchObject({ error: { code: 'IDENTITY_PACK_CONSENT_REQUIRED' } });
    const missing = await http()
      .post(`/v1/shops/${s.shopId}/identity-packs`)
      .set(bearer(s.token))
      .send({
        kind: 'UPLOADED_CONSENTED',
        name: 'x',
        gender: 'FEMALE',
        heightCm: 168,
        mediaIds: photos,
      })
      .expect(400);
    expect(missing.body).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    const real = await http()
      .post(`/v1/shops/${s.shopId}/identity-packs`)
      .set(bearer(s.token))
      .send({
        kind: 'UPLOADED_CONSENTED',
        name: 'مدل واقعی',
        gender: 'FEMALE',
        heightCm: 168,
        mediaIds: photos,
        consentMediaId: consent,
        consentExpiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString(),
      })
      .expect(201);
    expect(real.body).toMatchObject({ kind: 'UPLOADED_CONSENTED', status: 'READY' });
    expect((real.body as IdentityPackView).images).toHaveLength(6);
  });
});

describe('M1.7 الف tasks 2, 5, 6: preflight, batch, review, publish', () => {
  it('preflight reports each problem; a back shot without a back photo is never runnable', async () => {
    const s = await newSeller('ps-preflight');
    const pack = await lockedPack(s);
    const ok = await readyProduct(s, { back: false });
    const noSpec = await readyProduct(s, { spec: false });
    const res = await preflight(s, {
      productIds: [ok.id, noSpec.id, 'missing-product'],
      shotTypes: ['FRONT_FULL', 'BACK_FULL', 'DETAIL_CLOSEUP'],
      identityPackId: pack.id,
    });
    const codes = res.issues.map((i) => `${i.productId ?? ''}:${i.shotType ?? ''}:${i.code}`);
    expect(codes).toContain(`${ok.id}:BACK_FULL:NO_BACK_PHOTO`);
    expect(codes).toContain(`${ok.id}:DETAIL_CLOSEUP:NO_DETAIL_PHOTO`);
    expect(codes).toContain(`${noSpec.id}::NO_SPEC`);
    expect(codes).toContain('missing-product::PRODUCT_NOT_FOUND');
    expect(res.runnable).toEqual([{ productId: ok.id, shotType: 'FRONT_FULL' }]);
    expect(res.costCredits).toBe(10);
    expect(res.balance).toBe(await available(s));

    // A kids' product is never shot on a model (CLAUDE.md prohibitions).
    const kids = await http()
      .post(`/v1/shops/${s.shopId}/products`)
      .set(bearer(s.token))
      .send({ title: 'پیراهن بچگانه', categoryId: 'top.shirt', gender: 'UNISEX', ageGroup: 'KIDS' })
      .expect(201);
    const kidsId = (kids.body as { id: string }).id;
    const kidsRes = await preflight(s, {
      productIds: [kidsId],
      shotTypes: ['FRONT_FULL'],
      identityPackId: pack.id,
    });
    expect(kidsRes.runnable).toEqual([]);
    expect(kidsRes.issues).toContainEqual(
      expect.objectContaining({ code: 'KIDS_PRODUCT', productId: kidsId, severity: 'ERROR' }),
    );

    // An unlocked pack blocks everything.
    const unlocked = await http()
      .post(`/v1/shops/${s.shopId}/identity-packs`)
      .set(bearer(s.token))
      .send({
        kind: 'SYNTHETIC',
        name: 'دوم',
        description: {
          gender: 'MALE',
          ageBand: '18_25',
          heightCm: 180,
          bodyShape: 'SLIM',
          skinTone: 'LIGHT',
          hair: 'SHORT',
        },
      })
      .expect(201);
    const blocked = await preflight(s, {
      productIds: [ok.id],
      shotTypes: ['FRONT_FULL'],
      identityPackId: (unlocked.body as IdentityPackView).id,
    });
    expect(blocked.runnable).toEqual([]);
    expect(blocked.issues.map((i) => i.code)).toContain('PACK_NOT_LOCKED');
  });

  it('the batch reserves the whole collection at once; same key → same batch; priority -1', async () => {
    const s = await newSeller('ps-batch');
    const pack = await lockedPack(s);
    const a = await readyProduct(s, { back: true });
    const b = await readyProduct(s, { back: false });
    const body = {
      productIds: [a.id, b.id],
      shotTypes: ['FRONT_FULL', 'BACK_FULL'],
      identityPackId: pack.id,
    };
    await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/batches`)
      .set(bearer(s.token))
      .send(body)
      .expect(400)
      .expect((r) => {
        expect(r.body).toMatchObject({ error: { code: 'IDEMPOTENCY_KEY_REQUIRED' } });
      });
    const before = await available(s);
    const first = await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/batches`)
      .set(bearer(s.token))
      .set('Idempotency-Key', 'batch-key-1')
      .send(body)
      .expect(201);
    const batch = first.body as BatchView;
    // 3 shots: a front, a back, b front (b has no back photo).
    expect(await available(s)).toBe(before - 30);
    const jobs = await db.job.findMany({ where: { photoshootBatchId: batch.id } });
    expect(jobs).toHaveLength(3);
    expect(jobs.every((j) => j.priority === -1 && j.type === 'PHOTOSHOOT_SHOT')).toBe(true);
    expect(
      jobs.filter((j) => (j.input as { shotType: string }).shotType === 'BACK_FULL'),
    ).toHaveLength(1);
    const again = await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/batches`)
      .set(bearer(s.token))
      .set('Idempotency-Key', 'batch-key-1')
      .send(body)
      .expect(201);
    expect((again.body as BatchView).id).toBe(batch.id);
    expect(await available(s)).toBe(before - 30);

    // Not enough credit for a collection → nothing is reserved, no batch.
    const poor = await newSeller('ps-poor', 0);
    const poorPack = await (async () => {
      await t.app.get(CreditsService).adminGrant({
        owner: { shopId: poor.shopId },
        direction: 'GRANT',
        amount: 25,
        reasonCode: 'TEST',
        reasonText: 'pack only',
        idempotencyKey: `it-ps-poor-${poor.shopId}`,
        actorUserId: poor.userId,
      });
      return lockedPack(poor);
    })();
    const p1 = await readyProduct(poor, { back: true });
    // Leave 5 credits whatever the welcome grant was: one shot costs 10.
    const spare = (await available(poor)) - 5;
    if (spare > 0)
      await t.app.get(CreditsService).adminGrant({
        owner: { shopId: poor.shopId },
        direction: 'DEDUCT',
        amount: spare,
        reasonCode: 'TEST',
        reasonText: 'leave five',
        idempotencyKey: `it-ps-poor-d-${poor.shopId}`,
        actorUserId: poor.userId,
      });
    const denied = await http()
      .post(`/v1/shops/${poor.shopId}/photoshoot/batches`)
      .set(bearer(poor.token))
      .set('Idempotency-Key', 'poor-1')
      .send({ productIds: [p1.id], shotTypes: ['FRONT_FULL'], identityPackId: poorPack.id })
      .expect(402);
    expect(denied.body).toMatchObject({ error: { code: 'CREDITS_INSUFFICIENT' } });
    expect(await db.photoshootBatch.count({ where: { shopId: poor.shopId } })).toBe(0);
  });

  it('finished shots → generated media with shot type; review; regenerate 2 free then paid; publish', async () => {
    const s = await newSeller('ps-review');
    const pack = await lockedPack(s);
    const p = await readyProduct(s, { back: true });
    const created = await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/batches`)
      .set(bearer(s.token))
      .set('Idempotency-Key', 'review-1')
      .send({ productIds: [p.id], shotTypes: ['FRONT_FULL', 'BACK_FULL'], identityPackId: pack.id })
      .expect(201);
    const batchId = (created.body as BatchView).id;
    let batch = await finishBatch(s, batchId);
    expect(batch.status).toBe('REVIEW');
    const row = batch.rows[0];
    if (!row) throw new Error('no row');
    expect(row.garmentRef?.mediaId).toBe(p.front);
    const front = row.shots.find((c) => c.shotType === 'FRONT_FULL');
    const back = row.shots.find((c) => c.shotType === 'BACK_FULL');
    if (!front || !back) throw new Error('missing cells');
    expect(front.images.length).toBeGreaterThan(0);
    expect(front.freeRegenerationsLeft).toBe(2);
    const generated = await db.media.findMany({ where: { jobId: front.jobId } });
    expect(generated.every((m) => m.kind === 'GENERATED' && m.aiGenerated)).toBe(true);
    expect(generated.every((m) => m.shotType === 'FRONT_FULL' && m.colorName === 'قرمز')).toBe(
      true,
    );
    // The back shot was made from the BACK photo.
    const backJob = await db.job.findUniqueOrThrow({ where: { id: back.jobId } });
    const backRefs = (backJob.input as { refs: { mediaId: string; role: string }[] }).refs;
    expect(backRefs.find((r) => r.role === 'GARMENT')?.mediaId).toBe(p.back);
    // Every step of the pipeline has a trace row (rule 11).
    const traces = await db.generationTrace.findMany({ where: { jobId: front.jobId } });
    const adapters = traces.map((tr) => tr.adapter);
    expect(adapters).toEqual(
      expect.arrayContaining(['local/geometry', 'local/color_lab', 'local/finishing']),
    );

    // Regenerate the back shot: twice free with a fidelity reason, then paid.
    let cell = back;
    const costs: number[] = [];
    for (let i = 0; i < 3; i++) {
      const before = await available(s);
      await http()
        .post(`/v1/shops/${s.shopId}/photoshoot/shots/${cell.jobId}/regenerate`)
        .set(bearer(s.token))
        .set('Idempotency-Key', `regen-${String(i)}`)
        .send({ reason: 'COLOR_WRONG' })
        .expect(200);
      costs.push(before - (await available(s)));
      batch = await finishBatch(s, batchId);
      const next = batch.rows[0]?.shots.find((c) => c.shotType === 'BACK_FULL');
      if (!next) throw new Error('no back cell');
      expect(next.jobId).not.toBe(cell.jobId);
      cell = next;
    }
    expect(costs).toEqual([0, 0, 10]);
    expect(cell.regenerations).toBe(3);
    expect(cell.freeRegenerationsLeft).toBe(0);
    const reasons = await db.feedback.findMany({
      where: { shopId: s.shopId, target: 'STUDIO_RESULT' },
    });
    expect(reasons.filter((f) => f.reasons.includes('COLOR_WRONG'))).toHaveLength(3);
    // A repeated regenerate with the same key makes nothing new.
    await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/shots/${back.jobId}/regenerate`)
      .set(bearer(s.token))
      .set('Idempotency-Key', 'regen-0')
      .send({ reason: 'COLOR_WRONG' })
      .expect(200);
    expect(await db.job.count({ where: { photoshootBatchId: batchId } })).toBe(5);

    // Approve one front image, reject nothing else, approve-all takes the back.
    const frontImg = front.images[0];
    if (!frontImg) throw new Error('no image');
    await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/shots/${front.jobId}/approve`)
      .set(bearer(s.token))
      .send({ mediaIds: [frontImg.mediaId] })
      .expect(200);
    await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/shots/${front.jobId}/approve`)
      .set(bearer(s.token))
      .send({ mediaIds: ['not-this-shot'] })
      .expect(400);
    batch = (
      await http()
        .post(`/v1/shops/${s.shopId}/photoshoot/batches/${batchId}/approve-all`)
        .set(bearer(s.token))
        .send({})
        .expect(200)
    ).body as BatchView;
    const approved = batch.rows[0]?.shots.flatMap((c) =>
      c.images.filter((i) => i.status === 'APPROVED'),
    );
    expect(approved).toHaveLength(2);

    // WooCommerce is not connected yet (M1.10).
    await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/batches/${batchId}/publish`)
      .set(bearer(s.token))
      .send({ target: 'WOOCOMMERCE' })
      .expect(409)
      .expect((r) => {
        expect(r.body).toMatchObject({ error: { code: 'WOOCOMMERCE_NOT_CONNECTED' } });
      });

    // ZIP: {sku}_{shot}.jpg of the approved images.
    const zip = await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/batches/${batchId}/publish`)
      .set(bearer(s.token))
      .send({ target: 'ZIP' })
      .expect(200);
    const zipBody = zip.body as { published: number; zipUrl: string };
    expect(zipBody.published).toBe(2);
    const fetched = Buffer.from(await (await fetch(zipBody.zipUrl)).arrayBuffer());
    expect(zipNames(fetched).sort()).toEqual(['SKU-M_back_full.jpg', 'SKU-M_front_full.jpg']);

    // STOREFRONT: product images, featured shot first, before the existing upload.
    const pub = await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/batches/${batchId}/publish`)
      .set(bearer(s.token))
      .set('Idempotency-Key', 'pub-1')
      .send({ target: 'STOREFRONT', featuredShot: 'BACK_FULL' })
      .expect(200);
    expect(pub.body).toMatchObject({ published: 2, zipUrl: null });
    await drainWorker(dbUrl(), s3());
    const images = await db.media.findMany({
      where: { productId: p.id, kind: 'ORIGINAL' },
      orderBy: { position: 'asc' },
    });
    expect(images.slice(0, 2).map((m) => [m.aiGenerated, m.shotType, m.status])).toEqual([
      [true, 'BACK_FULL', 'APPROVED'],
      [true, 'FRONT_FULL', 'APPROVED'],
    ]);
    expect(images.slice(2).every((m) => !m.aiGenerated)).toBe(true);
    expect((await getBatch(s, batchId)).status).toBe('DONE');
    // A second publish copies nothing again.
    const repeat = await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/batches/${batchId}/publish`)
      .set(bearer(s.token))
      .send({ target: 'STOREFRONT', featuredShot: null })
      .expect(200);
    expect(repeat.body).toMatchObject({ published: 0 });
  });

  it('tenant: another shop cannot read a batch, a pack or act on a shot', async () => {
    const s = await newSeller('ps-tenant-a');
    const other = await newSeller('ps-tenant-b');
    const pack = await lockedPack(s);
    const p = await readyProduct(s);
    const created = await http()
      .post(`/v1/shops/${s.shopId}/photoshoot/batches`)
      .set(bearer(s.token))
      .set('Idempotency-Key', 'tenant-1')
      .send({ productIds: [p.id], shotTypes: ['FRONT_FULL'], identityPackId: pack.id })
      .expect(201);
    const batch = await finishBatch(s, (created.body as BatchView).id);
    const jobId = batch.rows[0]?.shots[0]?.jobId ?? '';
    await http()
      .get(`/v1/shops/${other.shopId}/photoshoot/batches/${batch.id}`)
      .set(bearer(other.token))
      .expect(404);
    await http()
      .post(`/v1/shops/${other.shopId}/photoshoot/shots/${jobId}/approve`)
      .set(bearer(other.token))
      .send({ mediaIds: ['x'] })
      .expect(404);
    await http()
      .post(`/v1/shops/${other.shopId}/photoshoot/preflight`)
      .set(bearer(other.token))
      .send({ productIds: [p.id], shotTypes: ['FRONT_FULL'], identityPackId: pack.id })
      .expect(404);
    // A non-member cannot even learn the shop exists.
    await http()
      .get(`/v1/shops/${s.shopId}/photoshoot/batches/${batch.id}`)
      .set(bearer(other.token))
      .expect(404);
  });
});

describe('«Persona برند» (M2.5, ADR 0024)', () => {
  it('only a locked pack of this shop; it is the brand kit default and cannot be another shop’s', async () => {
    const s = await newSeller('brand-persona');
    const other = await newSeller('brand-persona-other');
    const kit = (
      await http().get(`/v1/shops/${s.shopId}/brand-kit`).set(bearer(s.token)).expect(200)
    ).body as BrandKit;
    expect(kit.identityPackId).toBeNull();

    // An unlocked pack is refused.
    const open = await http()
      .post(`/v1/shops/${s.shopId}/identity-packs`)
      .set(bearer(s.token))
      .send({
        kind: 'SYNTHETIC',
        name: 'باز',
        description: {
          gender: 'FEMALE',
          ageBand: '26_35',
          heightCm: 168,
          bodyShape: 'AVERAGE',
          skinTone: 'MEDIUM',
          hair: 'SHORT',
        },
      })
      .expect(201);
    await http()
      .put(`/v1/shops/${s.shopId}/brand-kit`)
      .set(bearer(s.token))
      .send({ ...kit, identityPackId: (open.body as IdentityPackView).id })
      .expect(409);

    const pack = await lockedPack(s);
    const saved = (
      await http()
        .put(`/v1/shops/${s.shopId}/brand-kit`)
        .set(bearer(s.token))
        .send({ ...kit, identityPackId: pack.id })
        .expect(200)
    ).body as BrandKit;
    expect(saved.identityPackId).toBe(pack.id);
    expect(pack.personaId).toBeTruthy();

    // The studio's default model is the brand persona, on the server too (no personaId sent).
    const p = await readyProduct(s);
    const job = (
      await http()
        .post(`/v1/shops/${s.shopId}/studio/jobs`)
        .set(bearer(s.token))
        .send({ tool: 'DRESS', productId: p.id })
        .expect(201)
    ).body as { id: string; personaId: string | null };
    expect(job.personaId).toBe(pack.personaId);
    // A shop without a brand persona gets a fictional model fitted to the product (ADR 0063).
    const q = await readyProduct(other);
    const check = (
      await http()
        .post(`/v1/shops/${other.shopId}/studio/precheck`)
        .set(bearer(other.token))
        .send({ tool: 'DRESS', productId: q.id })
        .expect(200)
    ).body as { issues: { code: string; severity: string }[] };
    expect(check.issues).toContainEqual({ code: 'BRAND_PERSONA_MISSING', severity: 'WARNING' });
    expect(check.issues.filter((i) => i.severity === 'ERROR')).toEqual([]);

    // Another shop cannot point its brand kit at this pack.
    const otherKit = (
      await http().get(`/v1/shops/${other.shopId}/brand-kit`).set(bearer(other.token)).expect(200)
    ).body as BrandKit;
    await http()
      .put(`/v1/shops/${other.shopId}/brand-kit`)
      .set(bearer(other.token))
      .send({ ...otherKit, identityPackId: pack.id })
      .expect(404);
  });
});
