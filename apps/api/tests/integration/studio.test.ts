// docs/phases/phase-1-mvp.md M1.7 ب: simple studio tools against real Postgres, Redis, MinIO and
// the real Python worker (FAKE_PROVIDER=1). Precheck before any credit, balance after every step
// (reserve → capture → refund), approve into the gallery, reject with and without the 50 %
// refund, regenerate, the concurrency cap, the persona library and «ساخت مدل اختصاصی».
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type {
  PersonaView,
  StudioBatchPrecheck,
  StudioBatchView,
  StudioJobView,
  StudioPrecheck,
} from '@stylist/contracts';
import { PERSONA_SEED } from '@stylist/db/seed-data';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { CreditsService } from '../../src/modules/credits';
import { JobsDoneListener } from '../../src/modules/jobs';
import { PersonaService } from '../../src/modules/studio';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

const BIG = readFileSync(path.join(__dirname, '../fixtures/garment-1200x1600.jpg'));

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98938${String(5_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const dbUrl = () => inject('databaseUrl');
const s3 = () => inject('s3Endpoint');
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

interface Seller {
  token: string;
  shopId: string;
  userId: string;
}

async function newSeller(slug: string, credits = 200): Promise<Seller> {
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
      idempotencyKey: `it-studio-${shopId}`,
      actorUserId: owner.userId,
    });
  return { token: owner.token, shopId, userId: owner.userId };
}

const wallet = async (s: Seller) => {
  const a = await db.creditAccount.findFirstOrThrow({ where: { shopId: s.shopId } });
  return { balance: a.balance, reserved: a.reserved, available: a.balance - a.reserved };
};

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
  expect((await db.media.findUniqueOrThrow({ where: { id: mediaId } })).status).toBe('APPROVED');
  return mediaId;
}

async function product(
  s: Seller,
  categoryId = 'top.shirt',
): Promise<{ id: string; image: string }> {
  const res = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title: 'پیراهن استودیو', categoryId, gender: 'FEMALE' })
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
  return { id, image: await upload(s, id) };
}

const studio = (s: Seller, p = '') => `/v1/shops/${s.shopId}/studio${p}`;

async function create(s: Seller, body: object, key?: string): Promise<StudioJobView> {
  const req = http().post(studio(s, '/jobs')).set(bearer(s.token));
  if (key) void req.set('Idempotency-Key', key);
  const res = await req.send(body).expect(201);
  return res.body as StudioJobView;
}

async function finished(s: Seller, jobId: string): Promise<StudioJobView> {
  await drainWorker(dbUrl(), s3());
  return until(
    'studio job output',
    async () =>
      (
        await http()
          .get(studio(s, `/jobs/${jobId}`))
          .set(bearer(s.token))
          .expect(200)
      ).body as StudioJobView,
    (v) => v.status === 'FAILED' || v.output !== null,
  );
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
  await db.$disconnect();
  await t.app.close();
});

describe('persona library (task 3)', () => {
  it('lists every public synthetic persona with a description and a photo', async () => {
    const s = await newSeller('studio-lib');
    const res = await http().get(`/v1/shops/${s.shopId}/personas`).set(bearer(s.token)).expect(200);
    const list = res.body as PersonaView[];
    const pub = list.filter((p) => p.public);
    expect(pub).toHaveLength(PERSONA_SEED.length);
    expect(pub.every((p) => p.description !== null && p.status === 'READY')).toBe(true);
    for (const p of pub) expect(p.imageUrl).toBe(`/v1/public/personas/${p.id}.webp`);
    // The photo is a public, cacheable platform asset; nothing else is served from that folder.
    const photo = await http()
      .get(pub[0]?.imageUrl ?? '')
      .expect(200);
    expect(photo.headers['content-type']).toBe('image/webp');
    expect(photo.headers['cache-control']).toContain('public');
    await http().get('/v1/public/personas/..%2F..%2Fpersona.service.ts').expect(404);
    await http().get('/v1/public/personas/nobody.webp').expect(404);
  });

  it('a real model needs a signed consent form', async () => {
    const s = await newSeller('studio-consent');
    const photo = await upload(s, null);
    const consent = await upload(s, null);
    const base = { name: 'مدل واقعی', gender: 'FEMALE', heightCm: 170, mediaId: photo };
    const past = await http()
      .post(`/v1/shops/${s.shopId}/personas`)
      .set(bearer(s.token))
      .send({ ...base, consentMediaId: consent, consentExpiresAt: '2020-01-01T00:00:00Z' })
      .expect(400);
    expect((past.body as { error: { code: string } }).error.code).toBe('PERSONA_CONSENT_REQUIRED');
    const ok = await http()
      .post(`/v1/shops/${s.shopId}/personas`)
      .set(bearer(s.token))
      .send({ ...base, consentMediaId: consent, consentExpiresAt: '2030-01-01T00:00:00Z' })
      .expect(201);
    const p = ok.body as PersonaView;
    expect(p).toMatchObject({ source: 'UPLOADED_CONSENTED', public: false, status: 'READY' });
    expect(p.imageUrl).toContain('X-Amz-Expires=');
  });

  it('a fictional model registered by the operator is ready, private and marked AI-made', async () => {
    const s = await newSeller('studio-import');
    const webp = readFileSync(
      path.join(__dirname, '../../src/modules/studio/library-personas/public-persona-f1.webp'),
    );
    const personas = t.app.get(PersonaService);
    const description = {
      gender: 'FEMALE',
      ageBand: '26_35',
      heightCm: 168,
      bodyShape: 'AVERAGE',
      skinTone: 'OLIVE',
      hair: 'COVERED',
    } as const;
    const p = await personas.importSynthetic(s.shopId, 'نگار', description, webp);
    expect(p).toMatchObject({ source: 'SYNTHETIC', public: false, status: 'READY', heightCm: 168 });
    expect(p.imageUrl).toContain('X-Amz-Expires=');
    const media = await db.media.findMany({ where: { shopId: s.shopId } });
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ kind: 'GENERATED', status: 'APPROVED', aiGenerated: true });
    // Another shop cannot see it.
    const other = await newSeller('studio-import-other', 0);
    const list = (
      await http().get(`/v1/shops/${other.shopId}/personas`).set(bearer(other.token)).expect(200)
    ).body as PersonaView[];
    expect(list.some((x) => x.id === p.id)).toBe(false);
    // Only a WebP photo is accepted.
    await expect(
      personas.importSynthetic(s.shopId, 'بدون عکس', description, Buffer.from('not an image')),
    ).rejects.toMatchObject({ code: 'MEDIA_NOT_FOUND' });
  });
});

describe('dress on a model (STUDIO_DRESS)', () => {
  it('«پوشش سر» and «فقط تصاویر با حجاب»: per job, else the brand kit; a man gets no headscarf', async () => {
    const s = await newSeller('studio-hijab');
    const p = await product(s);
    const headwear = async (id: string) =>
      ((await db.job.findUniqueOrThrow({ where: { id } })).input as { headwear: string | null })
        .headwear;
    const dress = async (extra: object, personaId = 'public-persona-f7') => {
      const job = await create(s, { tool: 'DRESS', productId: p.id, personaId, ...extra });
      // At most 3 jobs wait per shop: these never need to run.
      await db.job.update({ where: { id: job.id }, data: { status: 'FAILED' } });
      return headwear(job.id);
    };
    expect(await dress({})).toBeNull();
    expect(await dress({ hijabOnly: true })).toBe('SCARF');
    expect(await dress({ headwear: 'HEADBAND' })).toBe('HEADBAND');
    // Hijab-only keeps a full cover and replaces a partial one with a headscarf.
    expect(await dress({ hijabOnly: true, headwear: 'TURBAN' })).toBe('TURBAN');
    expect(await dress({ hijabOnly: true, headwear: 'CAP' })).toBe('SCARF');
    // A man: no headscarf, even with hijab-only; a cap stays.
    expect(await dress({ hijabOnly: true }, 'public-persona-m7')).toBeNull();
    expect(await dress({ headwear: 'CAP' }, 'public-persona-m7')).toBe('CAP');

    // The brand kit's defaults; a job may still override them.
    const kit = await http()
      .get(`/v1/shops/${s.shopId}/brand-kit`)
      .set(bearer(s.token))
      .expect(200);
    expect(kit.body).toMatchObject({ hijabOnly: false, headwear: null });
    await http()
      .put(`/v1/shops/${s.shopId}/brand-kit`)
      .set(bearer(s.token))
      .send({ ...(kit.body as object), hijabOnly: true, headwear: 'SHAWL' })
      .expect(200);
    expect(await dress({})).toBe('SHAWL');
    expect(await dress({ hijabOnly: false, headwear: 'HAIRBAND' })).toBe('HAIRBAND');
    await http()
      .put(`/v1/shops/${s.shopId}/brand-kit`)
      .set(bearer(s.token))
      .send({ ...(kit.body as object), headwear: 'HELMET' })
      .expect(400);

    // A man's new model: no headscarf.
    const man = await create(s, {
      tool: 'MODEL_CREATE',
      name: 'مدل مرد',
      description: {
        gender: 'MALE',
        ageBand: '26_35',
        heightCm: 180,
        bodyShape: 'AVERAGE',
        skinTone: 'MEDIUM',
        hair: 'SHORT',
      },
    });
    expect(await headwear(man.id)).toBeNull();
  });

  it('precheck costs nothing and lists problems in codes', async () => {
    const s = await newSeller('studio-pre');
    const before = await wallet(s);
    const p = await product(s);
    const ok = await http()
      .post(studio(s, '/precheck'))
      .set(bearer(s.token))
      .send({ tool: 'DRESS', productId: p.id, personaId: 'public-persona-f3' })
      .expect(200);
    expect(ok.body as StudioPrecheck).toMatchObject({ ok: true, cost: 7 });
    const noImage = await http()
      .post(studio(s, '/precheck'))
      .set(bearer(s.token))
      .send({ tool: 'DRESS', personaId: 'nope' })
      .expect(200);
    const codes = (noImage.body as StudioPrecheck).issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['IMAGE_MISSING']));
    const kids = await product(s, 'kids.tshirt');
    const k = await http()
      .post(studio(s, '/precheck'))
      .set(bearer(s.token))
      .send({ tool: 'DRESS', productId: kids.id, personaId: 'public-persona-f3' })
      .expect(200);
    expect((k.body as StudioPrecheck).issues.map((i) => i.code)).toContain('KIDS_PERSONA_REQUIRED');
    const refused = await http()
      .post(studio(s, '/jobs'))
      .set(bearer(s.token))
      .send({ tool: 'DRESS', productId: kids.id, personaId: 'public-persona-f3' })
      .expect(400);
    expect((refused.body as { error: { code: string } }).error.code).toBe('STUDIO_INPUT_INVALID');
    expect((await wallet(s)).balance).toBe(before.balance);
    expect(await db.job.count({ where: { shopId: s.shopId, type: 'STUDIO_DRESS' } })).toBe(0);
  });

  it('reserve → capture → approve into the gallery; balance right after every step', async () => {
    const s = await newSeller('studio-dress');
    const p = await product(s);
    const start = await wallet(s);
    const job = await create(
      s,
      { tool: 'DRESS', productId: p.id, personaId: 'public-persona-f3', details: 'یقه گرد' },
      'dress-1',
    );
    expect(job).toMatchObject({ tool: 'DRESS', status: 'QUEUED', costCredits: 7 });
    expect(await wallet(s)).toEqual({ ...start, reserved: 7, available: start.available - 7 });
    // The same key makes no second job and no second reservation.
    expect(
      (
        await create(
          s,
          { tool: 'DRESS', productId: p.id, personaId: 'public-persona-f3', details: 'یقه گرد' },
          'dress-1',
        )
      ).id,
    ).toBe(job.id);
    expect((await wallet(s)).reserved).toBe(7);

    const input = (await db.job.findUniqueOrThrow({ where: { id: job.id } })).input as {
      refs: { role: string; mediaId: string }[];
      persona: { gender: string } | null;
      studio: { productId: string };
    };
    // The library model's photo is the PERSONA reference (owner decision 2026-12-08): a copy in
    // this shop's own folder, made once and reused by later jobs.
    expect(input.refs.map((r) => r.role)).toEqual(['PERSONA', 'GARMENT']);
    expect(input.persona).toBeNull();
    expect(input.studio.productId).toBe(p.id);
    const copy = await db.media.findUniqueOrThrow({ where: { id: input.refs[0]?.mediaId ?? '' } });
    expect(copy).toMatchObject({
      shopId: s.shopId,
      productId: null,
      kind: 'GENERATED',
      aiGenerated: true,
      status: 'APPROVED',
      storageKey: `shops/${s.shopId}/personas/library/public-persona-f3.webp`,
      width: 512,
      height: 768,
    });

    const done = await finished(s, job.id);
    expect(['SUCCEEDED', 'NEEDS_REVIEW']).toContain(done.status);
    expect(done.referenceUrl).not.toBeNull();
    expect(done.decision).toBe('PENDING');
    expect(await wallet(s)).toEqual({
      balance: start.balance - 7,
      reserved: 0,
      available: start.available - 7,
    });
    const trace = await db.generationTrace.count({ where: { jobId: job.id } });
    expect(trace).toBeGreaterThan(0);

    const imagesBefore = await db.media.count({ where: { productId: p.id, kind: 'ORIGINAL' } });
    const approved = await http()
      .post(studio(s, `/jobs/${job.id}/approve`))
      .set(bearer(s.token))
      .send({})
      .expect(200);
    expect((approved.body as StudioJobView).decision).toBe('APPROVED');
    const added = await db.media.findMany({
      where: { productId: p.id, kind: 'ORIGINAL', aiGenerated: true },
    });
    expect(added).toHaveLength(1);
    expect(added[0]?.position).toBe(imagesBefore);
    expect(added[0]?.colorName).toBe('قرمز');
    // A repeat changes nothing.
    await http()
      .post(studio(s, `/jobs/${job.id}/approve`))
      .set(bearer(s.token))
      .send({})
      .expect(200);
    expect(
      await db.media.count({ where: { productId: p.id, kind: 'ORIGINAL', aiGenerated: true } }),
    ).toBe(1);
    const fb = await db.feedback.findFirstOrThrow({ where: { jobId: job.id } });
    expect(fb).toMatchObject({ actor: 'MERCHANT', target: 'STUDIO_RESULT', rating: 5 });
    expect((await wallet(s)).balance).toBe(start.balance - 7);

    // Deleting the AI image within 7 days is an implicit negative signal (docs/06 §3).
    await http()
      .delete(`/v1/shops/${s.shopId}/media/${added[0]?.id ?? ''}`)
      .set(bearer(s.token))
      .expect(204);
    const early = await db.feedback.findMany({ where: { shopId: s.shopId, productId: p.id } });
    expect(early.map((f) => (f.meta as { decision?: string }).decision)).toContain('DELETED_EARLY');
  });
});

describe('reject and refund (business rule)', () => {
  it('COLOR_WRONG on a borderline QC gives 50 % back once; LOOKS_AI gives nothing', async () => {
    const s = await newSeller('studio-refund');
    const p = await product(s);
    const start = await wallet(s);
    const a = await create(s, { tool: 'PRODUCT_SHOT', productId: p.id, background: 'WHITE' });
    const b = await create(s, { tool: 'PRODUCT_SHOT', productId: p.id, background: 'GRAY' });
    expect(a.costCredits).toBe(4);
    await finished(s, a.id);
    await finished(s, b.id);
    expect((await wallet(s)).balance).toBe(start.balance - 8);
    const bg = (await db.job.findUniqueOrThrow({ where: { id: a.id } })).input as {
      background: { kind: string; hex: string };
    };
    expect(bg.background).toEqual({ kind: 'WHITE', hex: '#FFFFFF' });

    // QC verdicts come from the fake worker; mark one check BORDERLINE (test seam).
    for (const id of [a.id, b.id]) {
      const row = await db.job.findUniqueOrThrow({ where: { id } });
      const qc = (row.qc ?? {}) as { checks?: { check: string; verdict: string }[] };
      await db.job.update({
        where: { id },
        data: {
          qc: { ...qc, checks: [...(qc.checks ?? []), { check: 'color', verdict: 'BORDERLINE' }] },
        },
      });
    }

    const rejected = await http()
      .post(studio(s, `/jobs/${a.id}/reject`))
      .set(bearer(s.token))
      .send({ reason: 'COLOR_WRONG', comment: 'رنگ تیره‌تر شد' })
      .expect(200);
    expect(rejected.body as StudioJobView).toMatchObject({
      decision: 'REJECTED',
      refundedCredits: 2,
    });
    expect((await wallet(s)).balance).toBe(start.balance - 6);
    await http()
      .post(studio(s, `/jobs/${a.id}/reject`))
      .set(bearer(s.token))
      .send({ reason: 'COLOR_WRONG' })
      .expect(200);
    expect((await wallet(s)).balance).toBe(start.balance - 6);
    expect(await db.creditLedger.count({ where: { jobId: a.id, kind: 'REFUND' } })).toBe(1);

    const other = await http()
      .post(studio(s, `/jobs/${b.id}/reject`))
      .set(bearer(s.token))
      .send({ reason: 'LOOKS_AI' })
      .expect(200);
    expect((other.body as StudioJobView).refundedCredits).toBe(0);
    expect((await wallet(s)).balance).toBe(start.balance - 6);
    const fb = await db.feedback.findFirstOrThrow({ where: { jobId: a.id } });
    expect(fb.reasons).toEqual(['COLOR_WRONG']);
    // A rejected image can no longer be approved.
    await http()
      .post(studio(s, `/jobs/${a.id}/approve`))
      .set(bearer(s.token))
      .send({})
      .expect(409);
  });

  it('a reason is required', async () => {
    const s = await newSeller('studio-noreason');
    await http().post(studio(s, '/jobs/whatever/reject')).set(bearer(s.token)).send({}).expect(400);
  });
});

describe('regenerate and the queue', () => {
  it('regenerate makes a new paid job; the old one shows REGENERATED; NEEDS_REVIEW first', async () => {
    const s = await newSeller('studio-regen');
    const p = await product(s);
    const first = await create(s, { tool: 'PRODUCT_SHOT', productId: p.id, background: 'GRAY' });
    await finished(s, first.id);
    const start = await wallet(s);
    const res = await http()
      .post(studio(s, `/jobs/${first.id}/regenerate`))
      .set(bearer(s.token))
      .send({ reason: 'LOW_QUALITY' })
      .expect(200);
    const second = res.body as StudioJobView;
    expect(second.id).not.toBe(first.id);
    expect((await wallet(s)).reserved).toBe(start.reserved + 4);
    const list = (await http().get(studio(s, '/jobs')).set(bearer(s.token)).expect(200))
      .body as StudioJobView[];
    expect(list.find((j) => j.id === first.id)?.decision).toBe('REGENERATED');
    await db.job.update({ where: { id: second.id }, data: { status: 'NEEDS_REVIEW' } });
    const sorted = (await http().get(studio(s, '/jobs')).set(bearer(s.token)).expect(200))
      .body as StudioJobView[];
    expect(sorted[0]?.id).toBe(second.id);
    const filtered = (
      await http().get(studio(s, '/jobs?status=NEEDS_REVIEW')).set(bearer(s.token)).expect(200)
    ).body as StudioJobView[];
    expect(filtered.map((j) => j.id)).toEqual([second.id]);
    await db.job.update({ where: { id: second.id }, data: { status: 'QUEUED' } });
    await drainWorker(dbUrl(), s3());
  });

  it('at most 3 jobs wait or run per shop', async () => {
    const s = await newSeller('studio-cap');
    const p = await product(s);
    for (let i = 0; i < 3; i++) {
      await create(s, { tool: 'PRODUCT_SHOT', productId: p.id, background: 'GRAY' });
    }
    const before = await wallet(s);
    const res = await http()
      .post(studio(s, '/jobs'))
      .set(bearer(s.token))
      .send({ tool: 'PRODUCT_SHOT', productId: p.id, background: 'GRAY' })
      .expect(429);
    expect((res.body as { error: { code: string } }).error.code).toBe('STUDIO_TOO_MANY_RUNNING');
    expect(await wallet(s)).toEqual(before);
    await drainWorker(dbUrl(), s3());
    await create(s, { tool: 'PRODUCT_SHOT', productId: p.id, background: 'GRAY' });
    await drainWorker(dbUrl(), s3());
  });

  it('another shop never reads or decides this shop’s job', async () => {
    const s = await newSeller('studio-ten-a');
    const other = await newSeller('studio-ten-b');
    const p = await product(s);
    const job = await create(s, { tool: 'PRODUCT_SHOT', productId: p.id, background: 'GRAY' });
    await finished(s, job.id);
    await http()
      .get(studio(other, `/jobs/${job.id}`))
      .set(bearer(other.token))
      .expect(404);
    await http()
      .post(studio(other, `/jobs/${job.id}/reject`))
      .set(bearer(other.token))
      .send({ reason: 'OTHER' })
      .expect(404);
    await http()
      .get(studio(s, `/jobs/${job.id}`))
      .set(bearer(other.token))
      .expect(404); // not a member: the shop is not found
  });
});

describe('make a shop model (STUDIO_MODEL_CREATE)', () => {
  it('a new persona gets its image, then dresses a garment with it as a reference', async () => {
    const s = await newSeller('studio-model');
    const start = await wallet(s);
    const job = await create(s, {
      tool: 'MODEL_CREATE',
      name: 'مدل برند',
      description: {
        gender: 'FEMALE',
        ageBand: '26_35',
        heightCm: 168,
        bodyShape: 'AVERAGE',
        skinTone: 'MEDIUM',
        hair: 'COVERED',
      },
      text: null,
    });
    expect(job).toMatchObject({ tool: 'MODEL_CREATE', costCredits: 6 });
    const personaId = job.personaId ?? '';
    let list = (await http().get(`/v1/shops/${s.shopId}/personas`).set(bearer(s.token)).expect(200))
      .body as PersonaView[];
    expect(list.find((p) => p.id === personaId)?.status).toBe('GENERATING');
    const done = await finished(s, job.id);
    if (done.status === 'NEEDS_REVIEW') {
      await http()
        .post(studio(s, `/jobs/${job.id}/approve`))
        .set(bearer(s.token))
        .send({})
        .expect(200);
    }
    list = (await http().get(`/v1/shops/${s.shopId}/personas`).set(bearer(s.token)).expect(200))
      .body as PersonaView[];
    const persona = list.find((p) => p.id === personaId);
    expect(persona).toMatchObject({ status: 'READY', public: false, source: 'SYNTHETIC' });
    expect(persona?.imageUrl).not.toBeNull();
    expect((await wallet(s)).balance).toBe(start.balance - 6);

    const p = await product(s);
    const dress = await create(s, { tool: 'DRESS', productId: p.id, personaId });
    const input = (await db.job.findUniqueOrThrow({ where: { id: dress.id } })).input as {
      refs: { role: string }[];
      persona: unknown;
      structured: { modelHeightCm: number };
    };
    expect(input.refs.map((r) => r.role)).toEqual(['PERSONA', 'GARMENT']);
    expect(input.persona).toBeNull();
    expect(input.structured.modelHeightCm).toBe(168);
    await drainWorker(dbUrl(), s3());

    await http()
      .patch(`/v1/shops/${s.shopId}/personas/${personaId}`)
      .set(bearer(s.token))
      .send({ name: 'مدل تازه' })
      .expect(200);
    await http()
      .delete(`/v1/shops/${s.shopId}/personas/public-persona-f1`)
      .set(bearer(s.token))
      .expect(404);
  });
});

describe('more rules (spec review)', () => {
  const precheckCodes = async (s: Seller, body: object) =>
    (
      (await http().post(studio(s, '/precheck')).set(bearer(s.token)).send(body).expect(200))
        .body as StudioPrecheck
    ).issues.map((i) => i.code);
  const jobInput = async (id: string) =>
    (await db.job.findUniqueOrThrow({ where: { id } })).input as {
      background: { kind: string; hex: string } | null;
    };

  it('dress: a pose from the library goes to the job; a pose that does not suit the garment is refused (ADR 0078)', async () => {
    const s = await newSeller('studio-pose');
    const p = await product(s);
    expect(
      await precheckCodes(s, {
        tool: 'DRESS',
        productId: p.id,
        personaId: 'public-persona-f7',
        pose: 'OPEN_JACKET',
      }),
    ).toContain('POSE_NOT_FOR_GARMENT');
    expect(
      await precheckCodes(s, {
        tool: 'DRESS',
        productId: p.id,
        personaId: 'public-persona-f7',
        pose: 'HAND_ON_HIP',
      }),
    ).not.toContain('POSE_NOT_FOR_GARMENT');
    const job = await create(s, {
      tool: 'DRESS',
      productId: p.id,
      personaId: 'public-persona-f7',
      pose: 'HAND_ON_HIP',
    });
    const input = (await db.job.findUniqueOrThrow({ where: { id: job.id } })).input as {
      edit: { pose: string | null } | null;
    };
    expect(input.edit?.pose).toBe('HAND_ON_HIP');
    await db.job.update({ where: { id: job.id }, data: { status: 'FAILED' } });
  });

  it('dress by the model\'s body size: the worn size, its fit and lengths go to the job (ADR 0079)', async () => {
    const s = await newSeller('studio-fit');
    const p = await product(s);
    const sizes = ['S', 'M', 'L', 'XL'];
    await http()
      .put(`/v1/shops/${s.shopId}/products/${p.id}/variants`)
      .set(bearer(s.token))
      .send({
        variants: sizes.map((size) => ({
          colorName: 'قرمز',
          colorHex: '#B02C34',
          size,
          priceRial: '12500000',
          sku: `R-${size}`,
        })),
      })
      .expect(200);
    await http()
      .put(`/v1/shops/${s.shopId}/products/${p.id}/measurements`)
      .set(bearer(s.token))
      .send({
        measured: true,
        values: sizes.flatMap((size, i) => [
          { size, key: 'chest_flat', valueCm: 48 + 3 * i },
          { size, key: 'length', valueCm: 64 + 2 * i },
          { size, key: 'sleeve_length', valueCm: 58 + i },
        ]),
      })
      .expect(200);
    const structured = async (extra: object) => {
      const job = await create(s, {
        tool: 'DRESS',
        productId: p.id,
        personaId: 'public-persona-f7', // a slim 165 cm woman: body size S
        ...extra,
      });
      await db.job.update({ where: { id: job.id }, data: { status: 'FAILED' } });
      return (
        (await db.job.findUniqueOrThrow({ where: { id: job.id } })).input as {
          structured: Record<string, unknown>;
        }
      ).structured;
    };
    // Two sizes larger than suits her: loose at the chest, the XL lengths for the hem plan.
    expect(await structured({ size: 'XL' })).toMatchObject({
      garmentKind: 'TOP',
      lengthCm: 70,
      sleeveCm: 61,
      modelHeightCm: 165,
      wornFit: {
        size: 'XL',
        modelSize: 'S',
        step: 2,
        ease: [{ key: 'chest', label: 'LOOSE', diffCm: 29 }],
      },
    });
    // No size chosen: the size that suits the model.
    expect((await structured({})).wornFit).toMatchObject({ size: 'M', step: 0 });
    // The merchant sets the model's body size: an XL body in an S is tight.
    expect((await structured({ size: 'S', modelSize: 'XL' })).wornFit).toMatchObject({
      size: 'S',
      modelSize: 'XL',
      ease: [{ key: 'chest', label: 'TIGHT' }],
    });
    expect(
      await precheckCodes(s, {
        tool: 'DRESS',
        productId: p.id,
        personaId: 'public-persona-f7',
        size: '3XL',
      }),
    ).toContain('SIZE_NOT_IN_PRODUCT');
  });

  it('product shot backgrounds: white, gray and the brand colour; no brand colour → an issue', async () => {
    const s = await newSeller('studio-bg');
    const p = await product(s);
    const white = await create(s, { tool: 'PRODUCT_SHOT', productId: p.id, background: 'WHITE' });
    expect((await jobInput(white.id)).background).toEqual({ kind: 'WHITE', hex: '#FFFFFF' });
    const gray = await create(s, { tool: 'PRODUCT_SHOT', productId: p.id, background: 'GRAY' });
    expect((await jobInput(gray.id)).background).toEqual({ kind: 'GRAY', hex: '#EDEDED' });
    await drainWorker(dbUrl(), s3());

    const kit = {
      styleRefKeys: [],
      lighting: 'SOFT_STUDIO',
      aspectRatio: '2:3',
      shotList: {},
    };
    await db.brandKit.upsert({
      where: { shopId: s.shopId },
      update: { background: { type: 'SCENE', value: 'garden' } },
      create: { shopId: s.shopId, ...kit, background: { type: 'SCENE', value: 'garden' } },
    });
    expect(
      await precheckCodes(s, { tool: 'PRODUCT_SHOT', productId: p.id, background: 'BRAND' }),
    ).toContain('BRAND_COLOR_MISSING');
    await db.brandKit.update({
      where: { shopId: s.shopId },
      data: { background: { type: 'COLOR', value: '#1a2b3c' } },
    });
    const brand = await create(s, { tool: 'PRODUCT_SHOT', productId: p.id, background: 'BRAND' });
    expect((await jobInput(brand.id)).background).toEqual({ kind: 'BRAND', hex: '#1A2B3C' });
    await drainWorker(dbUrl(), s3());
  });

  it('a shop keeps at most 20 own models', async () => {
    const s = await newSeller('studio-plimit');
    await db.modelPersona.createMany({
      data: Array.from({ length: 20 }, (_, i) => ({
        shopId: s.shopId,
        name: `مدل ${String(i)}`,
        imageKey: `placeholder/${String(i)}`,
        gender: 'FEMALE' as const,
        source: 'SYNTHETIC' as const,
      })),
    });
    const body = {
      tool: 'MODEL_CREATE',
      name: 'یکی بیشتر',
      description: {
        gender: 'FEMALE',
        ageBand: '26_35',
        heightCm: 168,
        bodyShape: 'AVERAGE',
        skinTone: 'MEDIUM',
        hair: 'COVERED',
      },
      text: null,
    };
    expect(await precheckCodes(s, body)).toContain('PERSONA_LIMIT');
    const res = await http().post(studio(s, '/jobs')).set(bearer(s.token)).send(body).expect(409);
    expect((res.body as { error: { code: string } }).error.code).toBe('PERSONA_LIMIT');
  });

  it('the same Idempotency-Key makes one job and one reservation', async () => {
    const s = await newSeller('studio-idem');
    const p = await product(s);
    const start = await wallet(s);
    const body = { tool: 'PRODUCT_SHOT', productId: p.id, background: 'WHITE' };
    const a = await create(s, body, 'same-key-1');
    const b = await create(s, body, 'same-key-1');
    expect(b.id).toBe(a.id);
    expect((await wallet(s)).reserved).toBe(start.reserved + 4);
    expect(await db.job.count({ where: { shopId: s.shopId, type: 'STUDIO_PRODUCT_SHOT' } })).toBe(
      1,
    );
    await drainWorker(dbUrl(), s3());
  });

  it('a free image needs a product on approve; regenerate needs no reason; early delete is a signal', async () => {
    const s = await newSeller('studio-free');
    const p = await product(s);
    const loose = await upload(s, null);
    const job = await create(s, { tool: 'PRODUCT_SHOT', mediaId: loose, background: 'WHITE' });
    const done = await finished(s, job.id);
    expect(done.productId).toBeNull();
    const missing = await http()
      .post(studio(s, `/jobs/${job.id}/approve`))
      .set(bearer(s.token))
      .send({})
      .expect(400);
    expect((missing.body as { error: { code: string } }).error.code).toBe(
      'STUDIO_PRODUCT_REQUIRED',
    );
    await http()
      .post(studio(s, `/jobs/${job.id}/approve`))
      .set(bearer(s.token))
      .send({ productId: p.id, colorName: 'قرمز' })
      .expect(200);
    const added = await db.media.findFirstOrThrow({
      where: { shopId: s.shopId, productId: p.id, aiGenerated: true },
    });
    expect(added.colorName).toBe('قرمز');

    // Deleting the AI image in its first 7 days records DELETED_EARLY (docs/06 §3).
    await drainWorker(dbUrl(), s3());
    await http().delete(`/v1/shops/${s.shopId}/media/${added.id}`).set(bearer(s.token)).expect(204);
    const early = await db.feedback.findMany({ where: { shopId: s.shopId, productId: p.id } });
    expect(early.map((f) => (f.meta as { decision?: string }).decision)).toContain('DELETED_EARLY');

    const again = await create(s, { tool: 'PRODUCT_SHOT', productId: p.id, background: 'GRAY' });
    await finished(s, again.id);
    const regen = await http()
      .post(studio(s, `/jobs/${again.id}/regenerate`))
      .set(bearer(s.token))
      .send({})
      .expect(200);
    expect((regen.body as StudioJobView).id).not.toBe(again.id);
    const signal = await db.feedback.findFirstOrThrow({
      where: { shopId: s.shopId, jobId: again.id },
    });
    expect(signal.reasons).toEqual([]);
    expect((signal.meta as { decision: string }).decision).toBe('REGENERATED');
    await drainWorker(dbUrl(), s3());
  });
});

describe('studio v2 tools (M2.5, ADR 0024)', () => {
  const precheck = async (s: Seller, body: object) =>
    (await http().post(studio(s, '/precheck')).set(bearer(s.token)).send(body).expect(200))
      .body as StudioPrecheck;

  it('garment extraction: priced, coded style in the input, approved into the gallery', async () => {
    const s = await newSeller('studio-extract');
    const p = await product(s);
    const start = await wallet(s);
    const job = await create(s, { tool: 'GARMENT_EXTRACT', productId: p.id, style: 'GHOST' });
    expect(job).toMatchObject({ tool: 'GARMENT_EXTRACT', costCredits: 5 });
    const input = (await db.job.findUniqueOrThrow({ where: { id: job.id } })).input as {
      refs: { role: string }[];
      edit: { extractStyle: string };
      background: { kind: string };
    };
    expect(input.refs.map((r) => r.role)).toEqual(['GARMENT']);
    expect(input.edit.extractStyle).toBe('GHOST');
    expect(input.background.kind).toBe('WHITE');
    const done = await finished(s, job.id);
    expect(['SUCCEEDED', 'NEEDS_REVIEW']).toContain(done.status);
    expect(await wallet(s)).toMatchObject({ balance: start.balance - 5, reserved: 0 });
    expect(await db.generationTrace.count({ where: { jobId: job.id } })).toBeGreaterThan(0);
    await http()
      .post(studio(s, `/jobs/${job.id}/approve`))
      .set(bearer(s.token))
      .send({})
      .expect(200);
    expect(
      await db.media.count({ where: { productId: p.id, kind: 'ORIGINAL', aiGenerated: true } }),
    ).toBe(1);

    // A kids' product is fine: no person in the output.
    const kids = await product(s, 'kids.tshirt');
    expect(
      (await precheck(s, { tool: 'GARMENT_EXTRACT', productId: kids.id, style: 'FLAT' })).ok,
    ).toBe(true);
    // A free image needs its garment kind.
    const free = await upload(s, null);
    expect(
      (await precheck(s, { tool: 'GARMENT_EXTRACT', mediaId: free, style: 'FLAT' })).issues,
    ).toContainEqual({ code: 'GARMENT_KIND_REQUIRED', severity: 'ERROR' });
  });

  it('restyle: pose and scene by code only; something must change; the photo is the face reference', async () => {
    const s = await newSeller('studio-restyle');
    const p = await product(s);
    expect(
      (await precheck(s, { tool: 'RESTYLE', productId: p.id, mediaId: p.image })).issues,
    ).toContainEqual({ code: 'NOTHING_TO_CHANGE', severity: 'ERROR' });
    await http()
      .post(studio(s, '/precheck'))
      .set(bearer(s.token))
      .send({ tool: 'RESTYLE', mediaId: p.image, pose: 'SITTING' })
      .expect(400);
    const job = await create(s, {
      tool: 'RESTYLE',
      productId: p.id,
      mediaId: p.image,
      pose: 'WALKING',
      background: 'CAFE',
    });
    expect(job.costCredits).toBe(6);
    const input = (await db.job.findUniqueOrThrow({ where: { id: job.id } })).input as {
      refs: { role: string; mediaId: string }[];
      edit: { pose: string; scene: string };
      background: unknown;
    };
    expect(input.refs).toEqual([{ mediaId: p.image, role: 'PERSONA' }]);
    expect(input.edit).toMatchObject({ pose: 'WALKING', scene: 'CAFE' });
    expect(input.background).toBeNull();
    const done = await finished(s, job.id);
    expect(['SUCCEEDED', 'NEEDS_REVIEW']).toContain(done.status);
    // Face QC runs in the studio now; without a licensed face model it is SKIPPED (ADR 0024).
    expect(done.qc).toContainEqual({ check: 'face_preservation', verdict: 'SKIPPED' });
    // A kids' product is never restyled on a person.
    const kids = await product(s, 'kids.tshirt');
    expect(
      (
        await precheck(s, {
          tool: 'RESTYLE',
          productId: kids.id,
          mediaId: kids.image,
          pose: 'SIDE',
        })
      ).issues,
    ).toContainEqual({ code: 'KIDS_PERSONA_REQUIRED', severity: 'ERROR' });
  });

  it('rack: 2 to 5 distinct products, every garment a reference, first product owns the image', async () => {
    const s = await newSeller('studio-rack');
    const a = await product(s);
    const b = await product(s);
    await http()
      .post(studio(s, '/precheck'))
      .set(bearer(s.token))
      .send({ tool: 'RACK', productIds: [a.id], background: 'WHITE' })
      .expect(400);
    await http()
      .post(studio(s, '/precheck'))
      .set(bearer(s.token))
      .send({ tool: 'RACK', productIds: [a.id, a.id], background: 'WHITE' })
      .expect(400);
    const job = await create(s, { tool: 'RACK', productIds: [a.id, b.id], background: 'BOUTIQUE' });
    expect(job).toMatchObject({ tool: 'RACK', costCredits: 6, productId: a.id });
    const input = (await db.job.findUniqueOrThrow({ where: { id: job.id } })).input as {
      refs: { role: string; mediaId: string }[];
      studio: { productIds: string[] };
    };
    expect(input.refs).toEqual([
      { mediaId: a.image, role: 'GARMENT' },
      { mediaId: b.image, role: 'GARMENT' },
    ]);
    expect(input.studio.productIds).toEqual([a.id, b.id]);
    const done = await finished(s, job.id);
    expect(['SUCCEEDED', 'NEEDS_REVIEW']).toContain(done.status);
  });
});

describe('studio batches (M2.5, ADR 0024)', () => {
  it('per-product check, one confirmation, low priority, one batch at a time, approve all', async () => {
    const s = await newSeller('studio-batch');
    const a = await product(s);
    const b = await product(s);
    // A product without any photo is left out, not the whole batch.
    const bare = (
      await http()
        .post(`/v1/shops/${s.shopId}/products`)
        .set(bearer(s.token))
        .send({ title: 'بدون عکس', categoryId: 'top.shirt', gender: 'FEMALE' })
        .expect(201)
    ).body as { id: string };
    const body = { tool: 'PRODUCT_SHOT', productIds: [a.id, b.id, bare.id], background: 'WHITE' };
    const check = (
      await http().post(studio(s, '/batches/precheck')).set(bearer(s.token)).send(body).expect(200)
    ).body as StudioBatchPrecheck;
    expect(check.ok).toBe(true);
    expect(check.cost).toBe(8);
    expect(check.items.find((i) => i.productId === bare.id)).toMatchObject({ ok: false });
    expect(check.items.find((i) => i.productId === bare.id)?.issues).toContainEqual({
      code: 'IMAGE_MISSING',
      severity: 'ERROR',
    });

    const start = await wallet(s);
    const created = (
      await http()
        .post(studio(s, '/batches'))
        .set(bearer(s.token))
        .set('Idempotency-Key', 'batch-1')
        .send(body)
        .expect(201)
    ).body as StudioBatchView;
    expect(created.jobs).toHaveLength(2);
    expect(created.skipped).toEqual([bare.id]);
    expect(await wallet(s)).toMatchObject({ reserved: 8 });
    const rows = await db.job.findMany({ where: { id: { in: created.jobs.map((j) => j.id) } } });
    expect(rows.every((r) => r.priority < 0)).toBe(true);
    // Same key: same batch, nothing new reserved.
    await http()
      .post(studio(s, '/batches'))
      .set(bearer(s.token))
      .set('Idempotency-Key', 'batch-1')
      .send(body)
      .expect(201);
    expect((await wallet(s)).reserved).toBe(8);
    // Only one batch at a time; a single job still runs (the batch has its own limit).
    await http()
      .post(studio(s, '/batches'))
      .set(bearer(s.token))
      .send({ tool: 'GARMENT_EXTRACT', productIds: [a.id], style: 'FLAT' })
      .expect(409);
    await create(s, { tool: 'PRODUCT_SHOT', productId: a.id, background: 'GRAY' });

    await drainWorker(dbUrl(), s3());
    const done = await until(
      'batch done',
      async () =>
        (
          await http()
            .get(studio(s, `/batches/${created.id}`))
            .set(bearer(s.token))
            .expect(200)
        ).body as StudioBatchView,
      (v) => v.done && v.jobs.every((j) => j.status === 'FAILED' || j.output !== null),
    );
    const approved = (
      await http()
        .post(studio(s, `/batches/${created.id}/approve-all`))
        .set(bearer(s.token))
        .send({})
        .expect(200)
    ).body as StudioBatchView;
    for (const job of approved.jobs) {
      if (job.status === 'SUCCEEDED') expect(job.decision).toBe('APPROVED');
      if (job.status === 'NEEDS_REVIEW') expect(job.decision).toBe('PENDING');
    }
    const charged = done.jobs
      .filter((j) => j.status !== 'FAILED')
      .reduce((n, j) => n + j.costCredits, 0);
    expect((await wallet(s)).balance).toBe(start.balance - charged - 4);

    // Another shop sees nothing of it.
    const other = await newSeller('studio-batch-other');
    await http()
      .get(`/v1/shops/${other.shopId}/studio/batches/${created.id}`)
      .set(bearer(other.token))
      .expect(404);
  });
});
