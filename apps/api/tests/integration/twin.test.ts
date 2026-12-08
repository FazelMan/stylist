// docs/phases/phase-4-long-term.md M4.3 (ADR 0038): an Enterprise brand imports a garment's
// digital twin (GLB from CLO/Browzwear/Style3D + CAD measurements). Only Enterprise shops; the
// GLB is checked; measurements are DIGITAL_TWIN, win over a size chart, never over the seller's
// own value (rule 6); unknown sizes, foreign keys and out-of-range values are reported; another
// shop cannot read it. Real Postgres and MinIO.
import type { GarmentTwinView, ProductView } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { garmentGlb } from '../fixtures/glb';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98939${String(7_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const code = (res: { body: unknown }) => (res.body as { error: { code: string } }).error.code;
const stamp = String(Date.now()).slice(-6);

async function newShop(slug: string) {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: 'پوشاک هالیدی', slug })
    .expect(201);
  return { token: owner.token, shopId: (res.body as { id: string }).id };
}

let shop = { token: '', shopId: '' };
let productId = '';
let firstKey = '';
const twinUrl = () => `/v1/shops/${shop.shopId}/products/${productId}/twin`;
const sidecar = {
  tool: 'CLO',
  unit: 'cm',
  sizes: {
    M: { length: 76, chest_flat: 52 },
    L: { length: 78, chest_flat: 55, inseam: 70 },
    XL: { length: 80 },
  },
};
const upload = (glb: Buffer, measurements: unknown, s = shop) =>
  http()
    .post(`/v1/shops/${s.shopId}/products/${productId}/twin`)
    .set(bearer(s.token))
    .attach('file', glb, { filename: 'manteau.glb', contentType: 'model/gltf-binary' })
    .field(
      'measurements',
      typeof measurements === 'string' ? measurements : JSON.stringify(measurements),
    );

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
  shop = await newShop(`twin-${stamp}`);
  const created = await http()
    .post(`/v1/shops/${shop.shopId}/products`)
    .set(bearer(shop.token))
    .send({ title: 'مانتو کتان بلند', categoryId: 'outer.manteau', gender: 'FEMALE' })
    .expect(201);
  productId = (created.body as ProductView).id;
  await http()
    .put(`/v1/shops/${shop.shopId}/products/${productId}/variants`)
    .set(bearer(shop.token))
    .send({
      variants: [
        { colorName: 'مشکی', size: 'M', priceRial: '28900000' },
        { colorName: 'مشکی', size: 'L', priceRial: '28900000' },
      ],
    })
    .expect(200);
  // The seller's own length of M, and a size-chart chest of L.
  await http()
    .put(`/v1/shops/${shop.shopId}/products/${productId}/measurements`)
    .set(bearer(shop.token))
    .send({ values: [{ size: 'M', key: 'length', valueCm: 74 }] })
    .expect(200);
  await db.garmentMeasurement.create({
    data: {
      shopId: shop.shopId,
      productId,
      size: 'L',
      key: 'chest_flat',
      valueCm: 50,
      source: 'SIZE_CHART',
      confidence: 0.7,
    },
  });
}, 120_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('M4.3 garment digital twin', () => {
  it('is for Enterprise shops only', async () => {
    const res = await upload(garmentGlb(0.6, 0.75, 0.25), sidecar).expect(403);
    expect(code(res)).toBe('TWIN_ENTERPRISE_ONLY');
    await db.shop.update({ where: { id: shop.shopId }, data: { slaTier: 'PREMIUM' } });
  });

  it('refuses a file that is not a GLB and a broken measurement file', async () => {
    const notGlb = await upload(Buffer.from('solid manteau\nendsolid manteau\n'), sidecar).expect(
      422,
    );
    expect(code(notGlb)).toBe('TWIN_FILE_INVALID');
    const badJson = await upload(garmentGlb(0.6, 0.75, 0.25), '{"tool":"CLO"').expect(400);
    expect(code(badJson)).toBe('TWIN_MEASUREMENTS_INVALID');
    const badUnit = await upload(garmentGlb(0.6, 0.75, 0.25), { ...sidecar, unit: 'inch' }).expect(
      400,
    );
    expect(code(badUnit)).toBe('TWIN_MEASUREMENTS_INVALID');
  });

  it('refuses a file whose every value is unusable, and stores nothing', async () => {
    const res = await upload(garmentGlb(0.6, 0.75, 0.25), {
      tool: 'STYLE3D',
      unit: 'cm',
      sizes: { XL: { length: 80 }, M: { inseam: 70, chest_flat: 400 } },
    }).expect(422);
    expect(code(res)).toBe('TWIN_NO_VALID_MEASUREMENTS');
    expect(await db.garmentTwin.count({ where: { productId } })).toBe(0);
  });

  it('applies CAD measurements as DIGITAL_TWIN, keeps the seller value, reports the rest', async () => {
    const res = await upload(garmentGlb(0.6, 0.75, 0.25), sidecar).expect(200);
    const view = res.body as GarmentTwinView;
    expect(view).toMatchObject({
      tool: 'CLO',
      bboxCm: [60, 75, 25],
      vertices: 8,
      generator: 'CLO3D 2025.1.192 (glTF exporter)',
      applied: 3,
      kept: 1,
      lengthMismatch: false,
    });
    expect(view.rejected).toEqual(
      expect.arrayContaining([
        { size: 'L', key: 'inseam', reason: 'KEY_NOT_IN_CATEGORY' },
        { size: 'XL', key: 'length', reason: 'SIZE_UNKNOWN' },
      ]),
    );
    expect(view.url).toContain('twins');

    const product = (
      await http()
        .get(`/v1/shops/${shop.shopId}/products/${productId}`)
        .set(bearer(shop.token))
        .expect(200)
    ).body as ProductView;
    const m = (size: string, key: string) =>
      product.measurements.find((x) => x.size === size && x.key === key);
    expect(m('M', 'length')).toMatchObject({ valueCm: 74, source: 'MERCHANT_DECLARED' });
    expect(m('M', 'chest_flat')).toMatchObject({ valueCm: 52, source: 'DIGITAL_TWIN' });
    expect(m('L', 'chest_flat')).toMatchObject({ valueCm: 55, source: 'DIGITAL_TWIN' });
    expect(m('L', 'length')).toMatchObject({ valueCm: 78, source: 'DIGITAL_TWIN' });

    const stored = await db.garmentTwin.findFirstOrThrow({ where: { productId } });
    expect(stored.storageKey).toMatch(new RegExp(`^shops/${shop.shopId}/twins/${productId}/`));
    firstKey = stored.storageKey;
    const audit = await db.auditLog.findFirst({
      where: { shopId: shop.shopId, action: 'GARMENT_TWIN_IMPORTED' },
    });
    expect(audit).not.toBeNull();
  });

  it('flags a model exported at the wrong scale', async () => {
    // mm sidecar is right; the mesh is 10× too small (cm exported as m).
    const res = await upload(garmentGlb(0.06, 0.075, 0.025), {
      ...sidecar,
      unit: 'mm',
      sizes: { M: { length: 760 } },
    }).expect(200);
    expect((res.body as GarmentTwinView).lengthMismatch).toBe(true);
    expect(await db.garmentTwin.count({ where: { productId } })).toBe(1);
    // The new file replaced the old one: a different key under the product's twin folder.
    const now = await db.garmentTwin.findFirstOrThrow({ where: { productId } });
    expect(now.storageKey).not.toBe(firstKey);
  });

  it('another shop cannot read or replace it', async () => {
    const other = await newShop(`twin-o-${stamp}`);
    const read = await http().get(twinUrl()).set(bearer(other.token));
    expect([403, 404]).toContain(read.status);
    await db.shop.update({ where: { id: other.shopId }, data: { slaTier: 'PREMIUM' } });
    const write = await http()
      .post(`/v1/shops/${other.shopId}/products/${productId}/twin`)
      .set(bearer(other.token))
      .attach('file', garmentGlb(0.6, 0.75, 0.25), 'x.glb')
      .field('measurements', JSON.stringify(sidecar))
      .expect(404);
    expect(code(write)).toBe('PRODUCT_NOT_FOUND');
  });

  it('is removed with its file; the measurements stay', async () => {
    await http().get(twinUrl()).set(bearer(shop.token)).expect(200);
    await http().delete(twinUrl()).set(bearer(shop.token)).expect(204);
    const gone = await http().get(twinUrl()).set(bearer(shop.token)).expect(404);
    expect(code(gone)).toBe('TWIN_NOT_FOUND');
    expect(
      await db.garmentMeasurement.count({ where: { productId, source: 'DIGITAL_TWIN' } }),
    ).toBeGreaterThan(0);
  });
});
