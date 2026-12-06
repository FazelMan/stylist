// Critical test — M1.8 acceptance 1 and docs/03 §6: AI never fills a numeric size. Whatever the
// enrichment result holds (a measurement key, a centimetre value, a number for an enum), the
// finished-job handler writes no garment measurement and never replaces a merchant value
// (CLAUDE.md rule 6). Real API, real Postgres; the worker's result is written directly.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type Prisma, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let token: string;
let shopId: string;
let productId: string;
let mediaId: string;

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null };
}

/** A finished ENRICH_ATTRIBUTES job as the worker would leave it, with the given result. */
async function finishedEnrichment(enrichment: Record<string, unknown>): Promise<string> {
  const job = await db.job.create({
    data: {
      shopId,
      type: 'ENRICH_ATTRIBUTES',
      status: 'SUCCEEDED',
      costCredits: 0,
      attempts: 1,
      finishedAt: new Date(),
      input: {
        productId,
        refs: [{ mediaId, role: 'GARMENT' }],
        title: 'شلوار جین آزمایشی',
        description: null,
        categoryId: 'crit.enrich.bottom',
        categories: [{ id: 'crit.enrich.bottom', name: 'پایین‌تنه' }],
      },
      qc: { enrichment } as Prisma.InputJsonObject,
      outputKeys: [],
    },
    select: { id: true },
  });
  return job.id;
}

const measurements = () =>
  db.garmentMeasurement.findMany({
    where: { productId },
    orderBy: [{ size: 'asc' }, { key: 'asc' }],
    select: { size: true, key: true, valueCm: true, source: true },
  });

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  await db.category.create({
    data: {
      id: 'crit.enrich.bottom',
      nameFa: 'پایین‌تنه آزمایشی غنی‌سازی',
      garmentKind: 'BOTTOM',
      consumerTryOnAllowed: true,
      measurementKeys: ['waist_flat', 'hip_flat', 'inseam'],
    },
  });
  ({ token } = await api.login('+989350000171'));
  const shop = await call('POST', '/v1/shops', { name: 'فروشگاه غنی‌سازی', slug: 'crit-enrich' });
  shopId = (shop.json as { id: string }).id;
  const product = await call('POST', `/v1/shops/${shopId}/products`, {
    title: 'شلوار جین آزمایشی',
    categoryId: 'crit.enrich.bottom',
    gender: 'FEMALE',
  });
  productId = (product.json as { id: string }).id;
  // The job's image is still the product's main image (a stale result is never proposed).
  ({ id: mediaId } = await db.media.create({
    data: {
      shopId,
      productId,
      kind: 'ORIGINAL',
      status: 'APPROVED',
      storageKey: `shops/${shopId}/media/x/original.jpg`,
      width: 800,
      height: 1000,
      bytes: 1,
      sha256: 'x',
    },
    select: { id: true },
  }));
  await call('PUT', `/v1/shops/${shopId}/products/${productId}/variants`, {
    variants: ['38', '40'].map((size) => ({ colorName: 'آبی', size, priceRial: '12000000' })),
  });
  const put = await call('PUT', `/v1/shops/${shopId}/products/${productId}/measurements`, {
    measured: true,
    values: [{ size: '38', key: 'waist_flat', valueCm: 35 }],
  });
  expect(put.status).toBe(200);
  const attrs = await call('PUT', `/v1/shops/${shopId}/products/${productId}/attributes`, {
    attributes: { fit: 'SLIM' },
  });
  expect(attrs.status).toBe(200);
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('Enrichment: AI never fills a numeric size (M1.8 acceptance 1)', () => {
  it('measurement keys and numbers in the AI result write nothing to garment measurements', async () => {
    const before = await measurements();
    const jobId = await finishedEnrichment({
      category: { value: 'crit.enrich.bottom', confidence: 0.9 },
      attributes: {
        waist_flat: { value: 36, confidence: 0.99 },
        inseam: { value: '78cm', confidence: 0.99 },
        length_cm: { value: 102, confidence: 0.99 },
        leg_shape: { value: 'WIDE', confidence: 0.9 },
        stretch: { value: 3, confidence: 0.9 },
        material: { value: [{ name: 'جین', pct: 98 }], confidence: 0.7 },
        fit: { value: 'OVERSIZED', confidence: 0.99 },
      },
      title: null,
      description: null,
    });
    await api.jobFinished(jobId);

    expect(await measurements()).toEqual(before);
    const attrs = await db.productAttribute.findMany({
      where: { productId },
      select: { key: true, value: true, source: true },
      orderBy: { key: 'asc' },
    });
    expect(attrs.map((a) => a.key)).toEqual(['fit', 'leg_shape', 'material']);
    // The merchant's fit stays; only a valid enum value from AI is proposed.
    expect(attrs.find((a) => a.key === 'fit')).toMatchObject({
      value: 'SLIM',
      source: 'MERCHANT_DECLARED',
    });
    expect(attrs.find((a) => a.key === 'leg_shape')).toMatchObject({
      value: 'WIDE',
      source: 'AI_EXTRACTED',
    });
    // No number from AI anywhere: the material percentage is dropped, a numeric enum is refused.
    expect(attrs.find((a) => a.key === 'material')).toMatchObject({
      value: [{ name: 'جین', pct: null }],
      source: 'AI_EXTRACTED',
    });
    expect(attrs.some((a) => a.key === 'stretch')).toBe(false);
  });

  it('a handler re-run (re-delivered notification) is harmless and still writes no size', async () => {
    const before = await measurements();
    const jobId = await finishedEnrichment({
      category: null,
      attributes: { hip_flat: { value: 48, confidence: 1 } },
      title: 'شلوار ۱۰۲ سانتی',
      description: null,
    });
    await api.jobFinished(jobId);
    await api.jobFinished(jobId);
    expect(await measurements()).toEqual(before);
    expect(await db.productAttribute.count({ where: { productId, key: 'hip_flat' } })).toBe(0);
  });
});
