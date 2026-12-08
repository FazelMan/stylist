// Critical test — M1.9, CLAUDE.md «ممنوعیت‌ها», rule 5 and rule 7:
// - no try-on of a forbidden category (underwear, swimwear, sleepwear) or of any kids product,
//   and no credit is touched by the refusal;
// - a rejected shopper photo is never used and costs nothing;
// - a try-on result is charged only on its first delivery; one never delivered is released (Q5);
// - one shopper session never reaches another's photo or result;
// - «حذف عکس من» removes the photo and every result made with it well under 60 seconds.
// - M3.4: every piece of a layered try-on obeys the same category and kids rules.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
const HOUR = 3_600_000;

const CATEGORIES = [
  { id: 'crit.tryon.shirt', allowed: true },
  { id: 'crit.tryon.underwear', allowed: false },
  { id: 'crit.tryon.swim', allowed: false },
  { id: 'crit.tryon.sleep', allowed: false },
  { id: 'kids.crit.tshirt', allowed: false },
  { id: 'crit.tryon.scarf', allowed: true, kind: 'ACCESSORY' as const },
];

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  for (const c of CATEGORIES) {
    await db.category.upsert({
      where: { id: c.id },
      update: {},
      create: {
        id: c.id,
        nameFa: c.id,
        garmentKind: 'kind' in c && c.kind ? c.kind : 'TOP',
        consumerTryOnAllowed: c.allowed,
        measurementKeys: ['length'],
      },
    });
  }
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

let n = 0;
async function shop() {
  const s = await db.shop.create({
    data: {
      slug: `crit-tryon-${String(++n)}-${String(Date.now())}`,
      name: 'پرو',
      status: 'ACTIVE',
    },
  });
  await db.shop.update({ where: { id: s.id }, data: { tryOnEnabled: true } });
  await api.fund({ shopId: s.id }, 50);
  return s;
}

const product = (shopId: string, categoryId: string, ageGroup: 'ADULT' | 'KIDS' = 'ADULT') =>
  db.product.create({
    data: { shopId, title: 'محصول', categoryId, gender: 'FEMALE', status: 'ACTIVE', ageGroup },
  });

/** A new shopper session (cookie) with consent. */
async function session(slug: string): Promise<{ cookie: string; id: string }> {
  const res = await fetch(`${api.baseUrl}/v1/public/tryon/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shopSlug: slug, consent: true }),
  });
  expect(res.status).toBe(200);
  const cookie = (res.headers.getSetCookie()[0] ?? '').split(';')[0] ?? '';
  const id = decodeURIComponent(cookie.split('=')[1] ?? '').split('.')[0] ?? '';
  expect(id).not.toBe('');
  return { cookie, id };
}

async function photo(shopId: string, sessionId: string, status: 'APPROVED' | 'REJECTED') {
  const p = await db.shopperPhoto.create({
    data: {
      shopId,
      sessionId,
      storageKey: `p/crit${String(++n)}`,
      consentAt: new Date(),
      expiresAt: new Date(Date.now() + 30 * 24 * HOUR),
      status,
      rejectReason: status === 'REJECTED' ? 'MINOR' : null,
    },
  });
  api.storage.shopper.objects.set(p.storageKey, Buffer.from('person'));
  return p;
}

const call = (path: string, cookie: string, init: RequestInit = {}) =>
  fetch(`${api.baseUrl}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
  });

const create = (s: { slug: string }, cookie: string, productId: string, photoId: string) =>
  call('/v1/public/tryon/jobs', cookie, {
    method: 'POST',
    body: JSON.stringify({
      shopSlug: s.slug,
      productId,
      colorName: null,
      photoId,
      personaId: null,
    }),
  });

const account = (shopId: string) => db.creditAccount.findFirstOrThrow({ where: { shopId } });

/** A finished try-on as the worker leaves it: SUCCEEDED, output in shopper-private. */
async function finishedTryon(shopId: string, sessionId: string, photoId: string, ago = 0) {
  const { id } = await api.createAiJob(shopId, {
    type: 'CONSUMER_TRYON',
    input: {
      refs: [
        { mediaId: photoId, role: 'PERSON' },
        { mediaId: 'garment', role: 'GARMENT' },
      ],
      structured: { category: 'crit.tryon.shirt', modelHeightCm: 171 },
      tryon: {
        productId: 'p',
        colorName: null,
        photoId,
        personaId: null,
        lengthUnknown: true,
      },
    },
    shopperSessionId: sessionId,
  });
  const key = `tryon/${id}/a1-0.webp`;
  api.storage.shopper.objects.set(key, Buffer.from('result'));
  await db.job.update({
    where: { id },
    data: {
      status: 'SUCCEEDED',
      finishedAt: new Date(Date.now() - ago),
      outputKeys: [key],
    },
  });
  await api.jobFinished(id);
  return { id, key };
}

const ledger = (jobId: string) =>
  db.creditLedger.findMany({ where: { jobId }, orderBy: { createdAt: 'asc' } });

describe('forbidden try-on categories and kids products', () => {
  it('refused with TRYON_NOT_ALLOWED; no job, no reservation', async () => {
    const s = await shop();
    const { cookie, id } = await session(s.slug);
    const p = await photo(s.id, id, 'APPROVED');
    const before = await account(s.id);
    const products = [
      await product(s.id, 'crit.tryon.underwear'),
      await product(s.id, 'crit.tryon.swim'),
      await product(s.id, 'crit.tryon.sleep'),
      await product(s.id, 'kids.crit.tshirt'),
      await product(s.id, 'crit.tryon.shirt', 'KIDS'),
    ];
    for (const prod of products) {
      const res = await create(s, cookie, prod.id, p.id);
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
        'TRYON_NOT_ALLOWED',
      );
      const avail = await fetch(`${api.baseUrl}/v1/public/tryon/availability/${s.slug}/${prod.id}`);
      expect(((await avail.json()) as { available: boolean }).available).toBe(false);
    }
    expect(await db.job.count({ where: { shopId: s.id } })).toBe(0);
    const after = await account(s.id);
    expect({ b: after.balance, r: after.reserved }).toEqual({
      b: before.balance,
      r: before.reserved,
    });
  });
});

describe('rejected shopper photo', () => {
  it('is never used and costs nothing', async () => {
    const s = await shop();
    const prod = await product(s.id, 'crit.tryon.shirt');
    const { cookie, id } = await session(s.slug);
    const p = await photo(s.id, id, 'REJECTED');
    const before = await account(s.id);
    const res = await create(s, cookie, prod.id, p.id);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'TRYON_PHOTO_NOT_READY',
    );
    expect(await db.job.count({ where: { shopId: s.id } })).toBe(0);
    expect((await account(s.id)).reserved).toBe(before.reserved);
  });
});

describe('try-on charge on delivery (Q5)', () => {
  it('a result never shown is released after 24 h; a shown one is captured once', async () => {
    const s = await shop();
    const { cookie, id } = await session(s.slug);
    const p = await photo(s.id, id, 'APPROVED');
    const start = await account(s.id);

    // Never delivered: 25 h later the sweep releases it.
    const later = new Date(Date.now() + 25 * HOUR);
    const old = await finishedTryon(s.id, id, p.id);
    expect((await ledger(old.id)).map((l) => l.kind)).toEqual(['RESERVE']);
    expect(await api.releaseUndeliveredTryons(new Date())).toBe(0);
    expect(await api.releaseUndeliveredTryons(later)).toBeGreaterThanOrEqual(1);
    expect((await ledger(old.id)).map((l) => l.kind)).toEqual(['RESERVE', 'RELEASE']);
    // A released job is never picked again (the sweep would otherwise fill up with old rows).
    await api.releaseUndeliveredTryons(later);
    expect((await ledger(old.id)).map((l) => l.kind)).toEqual(['RESERVE', 'RELEASE']);
    expect(await account(s.id)).toMatchObject({
      balance: start.balance,
      reserved: start.reserved,
    });

    // Delivered: first view captures, the second is free; the sweep leaves it alone.
    const fresh = await finishedTryon(s.id, id, p.id);
    expect((await ledger(fresh.id)).map((l) => l.kind)).toEqual(['RESERVE']);
    for (let i = 0; i < 2; i++) {
      const res = await call(`/v1/public/tryon/jobs/${fresh.id}`, cookie);
      expect(res.status).toBe(200);
      expect(((await res.json()) as { resultUrl: string | null }).resultUrl).not.toBeNull();
    }
    expect((await ledger(fresh.id)).map((l) => l.kind)).toEqual(['RESERVE', 'CAPTURE']);
    await api.releaseUndeliveredTryons(new Date(Date.now() + 48 * HOUR));
    expect((await ledger(fresh.id)).map((l) => l.kind)).toEqual(['RESERVE', 'CAPTURE']);
    const cost = (await db.job.findUniqueOrThrow({ where: { id: fresh.id } })).costCredits;
    expect(await account(s.id)).toMatchObject({
      balance: start.balance - cost,
      reserved: start.reserved,
    });
  });
});

describe('shopper session isolation and photo deletion', () => {
  it('another session reaches nothing; delete removes photo and results in < 60 s', async () => {
    const s = await shop();
    const a = await session(s.slug);
    const b = await session(s.slug);
    expect(a.id).not.toBe(b.id);
    const p = await photo(s.id, a.id, 'APPROVED');
    const job = await finishedTryon(s.id, a.id, p.id);

    expect((await call(`/v1/public/tryon/jobs/${job.id}`, b.cookie)).status).toBe(404);
    expect(
      (await call(`/v1/public/tryon/photos/${p.id}/check`, b.cookie, { method: 'POST' })).status,
    ).toBe(404);
    expect(
      (await call(`/v1/public/tryon/photos/${p.id}`, b.cookie, { method: 'DELETE' })).status,
    ).toBe(404);
    expect(api.storage.shopper.objects.has(p.storageKey)).toBe(true);
    // No cookie, or a forged one, is no session.
    expect((await call(`/v1/public/tryon/jobs/${job.id}`, '')).status).toBe(401);
    expect((await call(`/v1/public/tryon/jobs/${job.id}`, `tryon_sid=${a.id}.00`)).status).toBe(
      401,
    );

    const t0 = Date.now();
    const del = await call(`/v1/public/tryon/photos/${p.id}`, a.cookie, { method: 'DELETE' });
    expect(del.status).toBe(204);
    expect(Date.now() - t0).toBeLessThan(60_000);
    expect(api.storage.shopper.objects.has(p.storageKey)).toBe(false);
    expect(api.storage.shopper.objects.has(job.key)).toBe(false);
    expect((await db.shopperPhoto.findUniqueOrThrow({ where: { id: p.id } })).deletedAt).not.toBe(
      null,
    );
    // M3.2: the height the shopper typed goes with the photo.
    const input = (await db.job.findUniqueOrThrow({ where: { id: job.id } })).input as {
      structured: { modelHeightCm: unknown };
    };
    expect(input.structured.modelHeightCm).toBeNull();
    const res = await call(`/v1/public/tryon/jobs/${job.id}`, a.cookie);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { resultUrl: string | null }).resultUrl).toBeNull();
  });
});

// M3.2 (ADR 0030), CLAUDE.md «هیچ نتیجه تخمینی نباید قطعی نمایش داده شود»: the label «طول بر اساس
// اندازه واقعی» only when the length was tape-measured by the merchant AND the shopper typed a
// height; every other source, or no height, never gets it.
describe('«طول بر اساس اندازه واقعی» only from a measured length and the shopper’s height', () => {
  const SOURCES = [
    'MERCHANT_MEASURED',
    'MERCHANT_DECLARED',
    'SIZE_CHART',
    'AI_EXTRACTED',
    'USER_FEEDBACK',
    'UNKNOWN',
  ] as const;

  const cases = [
    ...SOURCES.map((source) => ({
      source,
      category: 'crit.tryon.shirt',
      label: source === 'MERCHANT_MEASURED',
    })),
    // A measured length but no plan for this kind: no hem is drawn, so no label either.
    { source: 'MERCHANT_MEASURED' as const, category: 'crit.tryon.scarf', label: false },
  ];
  it.each(cases)('$source on $category', async ({ source, category, label }) => {
    const s = await shop();
    const prod = await product(s.id, category);
    await db.variant.create({
      data: {
        shopId: s.id,
        productId: prod.id,
        colorName: 'سفید',
        size: 'M',
        priceRial: 9_000_000n,
        sku: `crit-${String(++n)}`,
      },
    });
    await db.garmentMeasurement.create({
      data: {
        shopId: s.id,
        productId: prod.id,
        size: 'M',
        key: 'length',
        valueCm: 72,
        source,
        confidence: source === 'MERCHANT_MEASURED' ? 1 : 0.6,
      },
    });
    await db.media.create({
      data: {
        shopId: s.id,
        productId: prod.id,
        kind: 'ORIGINAL',
        status: 'APPROVED',
        storageKey: `crit/garment-${String(++n)}`,
        width: 1200,
        height: 1600,
        bytes: 1000,
        sha256: 'x'.repeat(64),
      },
    });
    const { cookie, id } = await session(s.slug);
    const p = await photo(s.id, id, 'APPROVED');
    const labels = async (extra: Record<string, unknown>) => {
      const res = await call('/v1/public/tryon/jobs', cookie, {
        method: 'POST',
        body: JSON.stringify({
          shopSlug: s.slug,
          productId: prod.id,
          colorName: null,
          photoId: p.id,
          personaId: null,
          ...extra,
        }),
      });
      expect(res.status).toBe(201);
      return ((await res.json()) as { labels: string[] }).labels;
    };
    const withHeight = await labels({ heightCm: 165, size: 'M' });
    expect(withHeight.includes('LENGTH_FROM_MEASUREMENTS')).toBe(label);
    expect(await labels({ size: 'M' })).not.toContain('LENGTH_FROM_MEASUREMENTS');
  });
});

describe('M3.4: a layered try-on never carries a forbidden or kids piece', () => {
  it('any forbidden piece refuses the whole try-on: no job, no reservation', async () => {
    const s = await shop();
    await db.setting.upsert({
      where: { key: 'tryon.multi' },
      create: {
        key: 'tryon.multi',
        value: { mode: 'RESEARCH', shopIds: [s.id], goldenAcceptance: null },
      },
      update: { value: { mode: 'RESEARCH', shopIds: [s.id], goldenAcceptance: null } },
    });
    try {
      const main = await product(s.id, 'crit.tryon.shirt');
      await db.media.create({
        data: {
          shopId: s.id,
          productId: main.id,
          kind: 'ORIGINAL',
          status: 'APPROVED',
          storageKey: `crit/garment-${String(++n)}`,
          width: 1200,
          height: 1600,
          bytes: 1000,
          sha256: 'x'.repeat(64),
        },
      });
      const { cookie, id } = await session(s.slug);
      const p = await photo(s.id, id, 'APPROVED');
      const before = await account(s.id);
      const forbidden = [
        await product(s.id, 'crit.tryon.underwear'),
        await product(s.id, 'crit.tryon.swim'),
        await product(s.id, 'crit.tryon.sleep'),
        await product(s.id, 'kids.crit.tshirt'),
        await product(s.id, 'crit.tryon.shirt', 'KIDS'),
      ];
      for (const extra of forbidden) {
        const res = await call('/v1/public/tryon/jobs', cookie, {
          method: 'POST',
          body: JSON.stringify({
            shopSlug: s.slug,
            productId: main.id,
            colorName: null,
            photoId: p.id,
            personaId: null,
            extra: [{ productId: extra.id }],
          }),
        });
        expect(res.status).toBe(403);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
          'TRYON_NOT_ALLOWED',
        );
      }
      expect(await db.job.count({ where: { shopId: s.id } })).toBe(0);
      const after = await account(s.id);
      expect({ b: after.balance, r: after.reserved }).toEqual({
        b: before.balance,
        r: before.reserved,
      });
    } finally {
      await db.setting.update({
        where: { key: 'tryon.multi' },
        data: { value: { mode: 'OFF', shopIds: [], goldenAcceptance: null } },
      });
    }
  });
});

describe('M3.4: a layered result is shown only whole, and its step images go with the photo', () => {
  async function layeredJob(shopId: string, sessionId: string, photoId: string) {
    const { id } = await api.createAiJob(shopId, {
      type: 'CONSUMER_TRYON',
      input: {
        refs: [
          { mediaId: photoId, role: 'PERSON' },
          { mediaId: 'g1', role: 'GARMENT' },
          { mediaId: 'g2', role: 'GARMENT' },
        ],
        structured: { category: 'crit.tryon.shirt' },
        layers: [
          { garment: 0, layer: 'BOTTOM', structured: { category: 'crit.tryon.shirt' } },
          { garment: 1, layer: 'OUTER', structured: { category: 'crit.tryon.shirt' } },
        ],
        tryon: { productId: 'p', colorName: null, photoId, personaId: null, lengthUnknown: true },
      },
      shopperSessionId: sessionId,
    });
    return id;
  }

  it('a layered job whose final check of any piece failed never gives a result URL', async () => {
    const s = await shop();
    const { cookie, id } = await session(s.slug);
    const p = await photo(s.id, id, 'APPROVED');
    for (const status of ['NEEDS_REVIEW', 'FAILED'] as const) {
      const jobId = await layeredJob(s.id, id, p.id);
      await db.job.update({
        where: { id: jobId },
        data: {
          status,
          errorCode: 'QC_FAILED',
          outputKeys: [],
          qc: { failedPiece: 1, checks: [] },
          finishedAt: new Date(),
        },
      });
      await api.jobFinished(jobId);
      const view = (await (await call(`/v1/public/tryon/jobs/${jobId}`, cookie)).json()) as {
        status: string;
        resultUrl: string | null;
      };
      expect(view).toMatchObject({ status: 'FAILED', resultUrl: null });
      expect(await db.creditLedger.count({ where: { jobId, kind: 'CAPTURE' } })).toBe(0);
    }
  });

  it('deleting the photo removes the result and every step image of a layered try-on', async () => {
    const s = await shop();
    const { cookie, id } = await session(s.slug);
    const p = await photo(s.id, id, 'APPROVED');
    const jobId = await layeredJob(s.id, id, p.id);
    const keys = [`tryon/${jobId}/a1-s1.webp`, `tryon/${jobId}/a1-s0.webp`];
    for (const k of keys) api.storage.shopper.objects.set(k, Buffer.from('step'));
    await db.job.update({
      where: { id: jobId },
      data: { status: 'SUCCEEDED', outputKeys: keys, finishedAt: new Date() },
    });
    await api.jobFinished(jobId);
    const res = await call(`/v1/public/tryon/photos/${p.id}`, cookie, { method: 'DELETE' });
    expect(res.status).toBe(204);
    for (const k of keys) expect(api.storage.shopper.objects.has(k)).toBe(false);
  });
});
