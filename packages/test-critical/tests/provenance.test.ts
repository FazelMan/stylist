// Critical test — docs/05 §2.8 and CLAUDE.md rule 6: a value from AI (or any lower-priority
// source) never overwrites a value the merchant entered. Real API, real Postgres.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let token: string;
let shopId: string;
let productId: string;

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null };
}

const measurement = (size: string, key: string) =>
  db.garmentMeasurement.findFirstOrThrow({ where: { productId, size, key } });
const attribute = (key: string) =>
  db.productAttribute.findFirstOrThrow({ where: { productId, key } });

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  await db.category.create({
    data: {
      id: 'crit.bottom',
      nameFa: 'پایین‌تنه آزمایشی',
      garmentKind: 'BOTTOM',
      consumerTryOnAllowed: true,
      measurementKeys: ['waist_flat', 'hip_flat', 'inseam'],
    },
  });
  ({ token } = await api.login('+989350000101'));
  const shop = await call('POST', '/v1/shops', { name: 'فروشگاه منشأ', slug: 'crit-provenance' });
  shopId = (shop.json as { id: string }).id;
  const product = await call('POST', `/v1/shops/${shopId}/products`, {
    title: 'شلوار آزمایشی',
    categoryId: 'crit.bottom',
    gender: 'FEMALE',
  });
  expect(product.status).toBe(201);
  productId = (product.json as { id: string }).id;
  const variants = await call('PUT', `/v1/shops/${shopId}/products/${productId}/variants`, {
    variants: ['38', '40'].map((size) => ({ colorName: 'آبی', size, priceRial: '12000000' })),
  });
  expect(variants.status).toBe(200);
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('Provenance: AI never overwrites the merchant (docs/05 §2.8)', () => {
  it('a merchant measurement (measured or declared) is never replaced by AI or a size chart', async () => {
    const base = `/v1/shops/${shopId}/products/${productId}/measurements`;
    expect(
      (
        await call('PUT', base, {
          measured: true,
          values: [{ size: '38', key: 'waist_flat', valueCm: 35 }],
        })
      ).status,
    ).toBe(200);
    // A client cannot claim another source: the merchant path decides it.
    const declared = await call('PUT', base, {
      values: [
        { size: '38', key: 'waist_flat', valueCm: 35 },
        { size: '40', key: 'waist_flat', valueCm: 37, source: 'AI_EXTRACTED' },
      ],
    });
    expect(declared.status).toBe(200);
    expect(await measurement('38', 'waist_flat')).toMatchObject({ source: 'MERCHANT_MEASURED' });
    expect(await measurement('40', 'waist_flat')).toMatchObject({ source: 'MERCHANT_DECLARED' });

    for (const source of ['AI_EXTRACTED', 'SIZE_CHART', 'USER_FEEDBACK', 'UNKNOWN'] as const) {
      for (const size of ['38', '40']) {
        const written = await api.withProvenance(shopId, (p, tx) =>
          p.proposeMeasurement(
            tx,
            shopId,
            productId,
            { size, key: 'waist_flat', valueCm: 99 },
            source,
            0.99,
          ),
        );
        expect({ source, size, written }).toEqual({ source, size, written: false });
      }
    }
    expect(await measurement('38', 'waist_flat')).toMatchObject({
      source: 'MERCHANT_MEASURED',
      confidence: 1,
    });
    expect(Number((await measurement('38', 'waist_flat')).valueCm)).toBe(35);
    expect(Number((await measurement('40', 'waist_flat')).valueCm)).toBe(37);
  });

  it('a merchant attribute is never replaced by AI', async () => {
    const put = await call('PUT', `/v1/shops/${shopId}/products/${productId}/attributes`, {
      attributes: { fit: 'SLIM', pattern: 'STRIPED' },
    });
    expect(put.status).toBe(200);
    const written = await api.withProvenance(shopId, (p, tx) =>
      p.proposeAttribute(tx, shopId, productId, 'fit', 'OVERSIZED', 'AI_EXTRACTED', 0.97),
    );
    expect(written).toBe(false);
    expect(await attribute('fit')).toMatchObject({
      value: 'SLIM',
      source: 'MERCHANT_DECLARED',
      confidence: 1,
    });
  });

  it('priority among non-merchant sources; the merchant can always correct', async () => {
    const propose = (source: 'AI_EXTRACTED' | 'SIZE_CHART', valueCm: number) =>
      api.withProvenance(shopId, (p, tx) =>
        p.proposeMeasurement(
          tx,
          shopId,
          productId,
          { size: '38', key: 'hip_flat', valueCm },
          source,
          0.8,
        ),
      );
    expect(await propose('AI_EXTRACTED', 48)).toBe(true);
    expect(await measurement('38', 'hip_flat')).toMatchObject({
      source: 'AI_EXTRACTED',
      confidence: 0.8,
    });
    expect(await propose('SIZE_CHART', 49)).toBe(true);
    expect(await propose('AI_EXTRACTED', 50)).toBe(false);
    expect(Number((await measurement('38', 'hip_flat')).valueCm)).toBe(49);

    const fix = await call('PUT', `/v1/shops/${shopId}/products/${productId}/measurements`, {
      values: [
        { size: '38', key: 'waist_flat', valueCm: 35 },
        { size: '40', key: 'waist_flat', valueCm: 37 },
        { size: '38', key: 'hip_flat', valueCm: 47 },
      ],
    });
    expect(fix.status).toBe(200);
    expect(await measurement('38', 'hip_flat')).toMatchObject({ source: 'MERCHANT_DECLARED' });
    expect(await propose('SIZE_CHART', 51)).toBe(false);
    // The unchanged measured value kept its MERCHANT_MEASURED source.
    expect(await measurement('38', 'waist_flat')).toMatchObject({ source: 'MERCHANT_MEASURED' });
  });

  it('every stored value carries a source and a confidence', async () => {
    const rows = [
      ...(await db.garmentMeasurement.findMany({ where: { productId } })),
      ...(await db.productAttribute.findMany({ where: { productId } })),
    ];
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.source).toBeTruthy();
      expect(r.confidence).toBeGreaterThanOrEqual(0);
      expect(r.confidence).toBeLessThanOrEqual(1);
    }
  });
});
