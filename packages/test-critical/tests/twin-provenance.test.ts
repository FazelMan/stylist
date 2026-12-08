// Critical test — M4.3 (ADR 0038), CLAUDE.md rules 3 and 6: a garment digital twin
// - never replaces a measurement the seller entered (measured or declared), whatever it says;
// - does replace a size-chart or AI value (DIGITAL_TWIN ranks above them) and records its source;
// - is the uploading shop's own: another shop can neither read it nor attach one to its product.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;

/** A minimal GLB: one mesh whose positions span 0.6 × 0.75 × 0.25 m. */
function glb(): Blob {
  let text = JSON.stringify({
    asset: { version: '2.0', generator: 'Browzwear VStitcher 2025.2' },
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ count: 8, type: 'VEC3', min: [-0.3, 0, -0.125], max: [0.3, 0.75, 0.125] }],
  });
  while (text.length % 4 !== 0) text += ' ';
  const json = new TextEncoder().encode(text);
  const out = new Uint8Array(20 + json.byteLength);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 2, true);
  v.setUint32(8, out.byteLength, true);
  v.setUint32(12, json.byteLength, true);
  v.setUint32(16, 0x4e4f534a, true);
  out.set(json, 20);
  return new Blob([out], { type: 'model/gltf-binary' });
}

async function call(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null };
}

async function uploadTwin(token: string, shopId: string, productId: string, sizes: unknown) {
  const form = new FormData();
  form.append('file', glb(), 'manteau.glb');
  form.append('measurements', JSON.stringify({ tool: 'BROWZWEAR', unit: 'cm', sizes }));
  const res = await fetch(`${api.baseUrl}/v1/shops/${shopId}/products/${productId}/twin`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

let token = '';
let shopId = '';
let productId = '';
const measurement = (size: string, key: string) =>
  db.garmentMeasurement.findFirstOrThrow({ where: { productId, size, key } });

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  await db.category.create({
    data: {
      id: 'crit.twin-top',
      nameFa: 'بالاتنه آزمایشی',
      garmentKind: 'TOP',
      consumerTryOnAllowed: true,
      measurementKeys: ['length', 'chest_flat'],
    },
  });
  ({ token } = await api.login('+989350007701'));
  shopId = (
    (await call(token, 'POST', '/v1/shops', { name: 'برند سازمانی', slug: 'crit-twin' })).json as {
      id: string;
    }
  ).id;
  await db.shop.update({ where: { id: shopId }, data: { slaTier: 'STANDARD' } });
  productId = (
    (
      await call(token, 'POST', `/v1/shops/${shopId}/products`, {
        title: 'مانتو کتان',
        categoryId: 'crit.twin-top',
        gender: 'FEMALE',
      })
    ).json as { id: string }
  ).id;
  await call(token, 'PUT', `/v1/shops/${shopId}/products/${productId}/variants`, {
    variants: ['M', 'L'].map((size) => ({ colorName: 'مشکی', size, priceRial: '28900000' })),
  });
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('garment digital twin (rule 6, rule 3)', () => {
  it('never replaces a seller measurement; replaces a size chart and AI value', async () => {
    const base = `/v1/shops/${shopId}/products/${productId}/measurements`;
    await call(token, 'PUT', base, {
      measured: true,
      values: [{ size: 'M', key: 'length', valueCm: 74 }],
    });
    await call(token, 'PUT', base, {
      values: [
        { size: 'M', key: 'length', valueCm: 74 },
        { size: 'L', key: 'length', valueCm: 77 },
      ],
    });
    for (const [size, key, source] of [
      ['M', 'chest_flat', 'SIZE_CHART'],
      ['L', 'chest_flat', 'AI_EXTRACTED'],
    ] as const) {
      await db.garmentMeasurement.create({
        data: { shopId, productId, size, key, valueCm: 49, source, confidence: 0.6 },
      });
    }
    const res = await uploadTwin(token, shopId, productId, {
      M: { length: 90, chest_flat: 52 },
      L: { length: 95, chest_flat: 55 },
    });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ applied: 2, kept: 2 });
    expect(await measurement('M', 'length')).toMatchObject({ source: 'MERCHANT_MEASURED' });
    expect(Number((await measurement('M', 'length')).valueCm)).toBe(74);
    expect(await measurement('L', 'length')).toMatchObject({ source: 'MERCHANT_DECLARED' });
    expect(Number((await measurement('L', 'length')).valueCm)).toBe(77);
    for (const size of ['M', 'L']) {
      expect(await measurement(size, 'chest_flat')).toMatchObject({
        source: 'DIGITAL_TWIN',
        confidence: 0.95,
      });
    }
    // A later size chart or AI value does not replace the twin.
    const later = await api.withProvenance(shopId, (p, tx) =>
      p.proposeMeasurement(
        tx,
        shopId,
        productId,
        { size: 'M', key: 'chest_flat', valueCm: 40 },
        'SIZE_CHART',
        0.9,
      ),
    );
    expect(later).toBe(false);
  });

  it('another shop can neither read the twin nor attach one to this product', async () => {
    const other = await api.login('+989350007702');
    const otherShop = (
      (await call(other.token, 'POST', '/v1/shops', { name: 'دیگری', slug: 'crit-twin-o' }))
        .json as { id: string }
    ).id;
    await db.shop.update({ where: { id: otherShop }, data: { slaTier: 'PREMIUM' } });
    const read = await call(other.token, 'GET', `/v1/shops/${shopId}/products/${productId}/twin`);
    expect([403, 404]).toContain(read.status);
    const write = await uploadTwin(other.token, otherShop, productId, { M: { length: 80 } });
    expect(write.status).toBe(404);
    expect(await db.garmentTwin.count({ where: { shopId: otherShop } })).toBe(0);
    expect(await db.garmentTwin.count({ where: { productId } })).toBe(1);
  });
});
