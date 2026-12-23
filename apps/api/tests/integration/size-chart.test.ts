// ADR 0076: the seller's size tables from Excel, matched by item code, against real Postgres.
import type { ProductListItem, ProductView, SizeChartImportResult } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { buildXlsx } from '../helpers/xlsx';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98936${String(2_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface Seller {
  token: string;
  shopId: string;
}

async function newSeller(slug: string): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  return { token: owner.token, shopId: (res.body as { id: string }).id };
}

const productsPath = (s: Seller) => `/v1/shops/${s.shopId}/products`;

async function product(
  s: Seller,
  title: string,
  categoryId: string,
  sizes: string[],
  sku?: (size: string) => string,
): Promise<ProductView> {
  const created = await http()
    .post(productsPath(s))
    .set(bearer(s.token))
    .send({ title, categoryId, gender: 'FEMALE' })
    .expect(201);
  const id = (created.body as ProductView).id;
  const res = await http()
    .put(`${productsPath(s)}/${id}/variants`)
    .set(bearer(s.token))
    .send({
      variants: sizes.map((size) => ({
        colorName: 'مشکی',
        size,
        priceRial: '25000000',
        ...(sku ? { sku: sku(size) } : {}),
      })),
    })
    .expect(200);
  return res.body as ProductView;
}

const _ = null;
/** Holiday's block layout (the owner's workbook), one set: sweatshirt on the left, trousers right. */
const WORKBOOK = buildXlsx([
  {
    name: 'Sheet1',
    grid: [
      ['جدول سایز بزرگسال: ', _, _, _, _, _, _, _, _, _],
      [_],
      [
        'کد کار: D274',
        _,
        'نوع کار بالا تنه: سوییشرت زنانه  (REGULAR)',
        _,
        _,
        _,
        'کد کار: D274',
        _,
        'نوع کار پایین تنه: شلوار زنانه (LOOSE)',
        _,
      ],
      ['سایز', 'آستین رگلان می باشد', _, _, _, _, 'سایز', _, _, _],
      [_, 'دور سینه', 'قد کار', 'قد آستین', _, _, _, 'دور کمر', 'دور باسن', 'قد کار'],
      ['M', 108, 53, 70, _, _, 'M', '70-76', 106, 109],
      ['L', 112, 55, 71, _, _, 'L', '76-82', 110, 110],
      ['XL', 116, 57, 72, _, _, 'XL', '82-88', 114, 111],
      [_],
      [
        'کد کار: D999',
        _,
        'نوع کار بالا تنه: بلوز (REGULAR)',
        _,
        _,
        _,
        'کد کار:',
        _,
        'نوع کار پایین تنه:',
        _,
      ],
      ['سایز', _, _, _, _, _, 'سایز', _, _, _],
      [_, 'دور سینه', 'قد کار', _, _, _, _, _, _, _],
      ['M', 90, 50, _, _, _, 'M', _, _, _],
    ],
  },
]);

async function send(s: Seller, step: 'preview' | 'apply', key?: string) {
  const req = http()
    .post(`${productsPath(s)}/size-charts/${step}`)
    .set(bearer(s.token));
  if (key) req.set('Idempotency-Key', key);
  const res = await req.attach('file', WORKBOOK, 'D274.xlsx').expect(200);
  return res.body as SizeChartImportResult;
}

const measurementsOf = async (shopId: string, productId: string) =>
  (
    await db.garmentMeasurement.findMany({
      where: { shopId, productId },
      orderBy: [{ size: 'asc' }, { key: 'asc' }],
    })
  ).map((m) => `${m.size} ${m.key} ${m.valueCm.toString()} ${m.source}`);

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
});

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('size chart import (ADR 0076)', () => {
  it('preview matches by item code and garment part and writes nothing', async () => {
    const s = await newSeller('chart-preview');
    const top = await product(s, 'سویشرت زنانه D274', 'top.sweatshirt', ['M', 'L', 'XL', '2XL']);
    const bottom = await product(s, 'شلوار زنانه d274', 'bottom.trousers', ['M', 'L']);
    // No code in the title: found by its SKU prefix.
    const bySku = await product(s, 'هودی بدون کد', 'top.sweatshirt', ['L'], (z) => `D274-${z}`);
    // Another code that only starts the same: not this item.
    await product(s, 'سویشرت زنانه D2740', 'top.sweatshirt', ['M']);
    const free = await product(s, 'شلوار D274 فری', 'bottom.trousers', ['FREE']);

    const res = await send(s, 'preview');
    expect(res.applied).toBe(false);
    expect(res.updated).toBe(0);
    expect(res.items.map((i) => `${i.code}:${i.table.part ?? ''}`)).toEqual([
      'D274:TOP',
      'D274:BOTTOM',
      'D999:TOP',
    ]);
    const topItem = res.items[0];
    const states = new Map(topItem?.products.map((p) => [p.productId, p]));
    expect(states.get(top.id)).toMatchObject({
      state: 'READY',
      sizesMatched: ['M', 'L', 'XL'],
      sizesMissing: [],
      // chest and length per size; the raglan sleeve stays in the table only.
      measurements: 6,
      hadChart: false,
    });
    expect(states.get(bySku.id)).toMatchObject({ state: 'READY', sizesMatched: ['L'] });
    expect(states.get(bottom.id)?.state).toBe('PART_MISMATCH');
    expect(topItem?.products).toHaveLength(4);

    const bottomStates = new Map(res.items[1]?.products.map((p) => [p.productId, p]));
    expect(bottomStates.get(bottom.id)).toMatchObject({
      state: 'READY',
      sizesMatched: ['M', 'L'],
      sizesMissing: ['XL'],
      // waist and hip; trousers have no `length` key in docs/02.
      measurements: 4,
    });
    expect(bottomStates.get(free.id)?.state).toBe('NO_SIZES');
    expect(res.items[2]?.products).toEqual([]);

    expect(await db.garmentMeasurement.count({ where: { shopId: s.shopId } })).toBe(0);
    const stored = await db.product.findMany({ where: { shopId: s.shopId } });
    expect(stored.every((p) => p.sizeChart === null)).toBe(true);
  });

  it('apply writes the table and flat values, keeps other panel values, and replays by key', async () => {
    const s = await newSeller('chart-apply');
    const top = await product(s, 'سویشرت زنانه D274', 'top.sweatshirt', ['M', 'L', 'XL']);
    const bottom = await product(s, 'شلوار زنانه D274', 'bottom.trousers', ['M', 'L', 'XL']);
    // The seller already measured the rise in the panel; the chart has no rise column.
    await http()
      .put(`${productsPath(s)}/${bottom.id}/measurements`)
      .set(bearer(s.token))
      .send({ measured: true, values: [{ size: 'M', key: 'rise', valueCm: 28 }] })
      .expect(200);

    const res = await send(s, 'apply', 'chart-apply-1');
    expect(res).toMatchObject({ applied: true, updated: 2 });

    expect(await measurementsOf(s.shopId, bottom.id)).toEqual([
      'L hip_flat 55 MERCHANT_DECLARED',
      'L waist_flat 38 MERCHANT_DECLARED',
      'M hip_flat 53 MERCHANT_DECLARED',
      'M rise 28 MERCHANT_MEASURED',
      // An elastic waist «70-76» is read by its relaxed end and halved.
      'M waist_flat 35 MERCHANT_DECLARED',
      'XL hip_flat 57 MERCHANT_DECLARED',
      'XL waist_flat 41 MERCHANT_DECLARED',
    ]);
    expect(await measurementsOf(s.shopId, top.id)).toContain('M chest_flat 54 MERCHANT_DECLARED');

    const view = (
      await http()
        .get(`${productsPath(s)}/${bottom.id}`)
        .set(bearer(s.token))
        .expect(200)
    ).body as ProductView;
    expect(view.sizeChart).toMatchObject({
      code: 'D274',
      tables: [{ part: 'BOTTOM', fit: 'RELAXED', title: 'شلوار زنانه' }],
    });
    // The table keeps the seller's own numbers: circumferences and the elastic range.
    expect(view.sizeChart?.tables[0]?.rows[0]?.values[0]).toEqual({ min: 70, max: 76 });
    expect(view.attributes.find((a) => a.key === 'fit')).toMatchObject({
      value: 'RELAXED',
      source: 'MERCHANT_DECLARED',
    });

    const list = (await http().get(productsPath(s)).set(bearer(s.token)).expect(200)).body as {
      items: ProductListItem[];
    };
    expect(list.items.every((p) => p.hasSizeChart)).toBe(true);

    // Same key and file: the stored answer, nothing written twice.
    const before = await db.garmentMeasurement.count({ where: { shopId: s.shopId } });
    expect(await send(s, 'apply', 'chart-apply-1')).toEqual(res);
    expect(await db.garmentMeasurement.count({ where: { shopId: s.shopId } })).toBe(before);
  });

  it('another shop with the same item code is never touched, and a viewer cannot import', async () => {
    const a = await newSeller('chart-tenant-a');
    const b = await newSeller('chart-tenant-b');
    const theirs = await product(b, 'سویشرت زنانه D274', 'top.sweatshirt', ['M']);
    const res = await send(a, 'apply');
    expect(res.items.every((i) => i.products.length === 0)).toBe(true);
    expect(res.updated).toBe(0);
    expect(await db.garmentMeasurement.count({ where: { productId: theirs.id } })).toBe(0);

    await http()
      .post(`${productsPath(b)}/size-charts/apply`)
      .set(bearer(a.token))
      .attach('file', WORKBOOK, 'D274.xlsx')
      .expect((r) => {
        expect([403, 404]).toContain(r.status);
      });
  });

  it('refuses a broken or oversized file with a coded error', async () => {
    const s = await newSeller('chart-bad');
    await http()
      .post(`${productsPath(s)}/size-charts/preview`)
      .set(bearer(s.token))
      .attach('file', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0]), 'x.xlsx')
      .expect(400)
      .expect((r) => {
        expect(r.body).toMatchObject({ error: { code: 'SIZE_CHART_INVALID' } });
      });
    await http()
      .post(`${productsPath(s)}/size-charts/preview`)
      .set(bearer(s.token))
      .attach('file', Buffer.alloc(1_000_001, 0x41), 'x.csv')
      .expect(413);
  });

  it('a long CSV (code, size, one column per measurement) works the same way', async () => {
    const s = await newSeller('chart-csv');
    const top = await product(s, 'بلوز زنانه A548', 'top.blouse', ['M', 'L']);
    const csv =
      '\uFEFFکد کار,سایز,دور سینه,قد کار,عرض سر شانه\r\nA548,M,96,58,46\r\nA548,L,100,60,47\r\n';
    const res = await http()
      .post(`${productsPath(s)}/size-charts/apply`)
      .set(bearer(s.token))
      .attach('file', Buffer.from(csv, 'utf8'), 'charts.csv')
      .expect(200);
    expect((res.body as SizeChartImportResult).updated).toBe(1);
    expect(await measurementsOf(s.shopId, top.id)).toEqual([
      'L chest_flat 50 MERCHANT_DECLARED',
      'L length 60 MERCHANT_DECLARED',
      'L shoulder 47 MERCHANT_DECLARED',
      'M chest_flat 48 MERCHANT_DECLARED',
      'M length 58 MERCHANT_DECLARED',
      'M shoulder 46 MERCHANT_DECLARED',
    ]);
  });
});
