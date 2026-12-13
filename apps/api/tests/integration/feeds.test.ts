// docs/phases/phase-2-discovery.md M2.7 tasks 1 and 3 (ADR 0026): an inbound Google Merchant
// feed from a local HTTP server (no internet) against real Postgres, Redis, MinIO and the real
// Python worker (FAKE_PROVIDER=1), then the shop's public feed export.
import { readFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { FeedRunView, FeedView } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { FeedsService } from '../../src/modules/integrations/feeds';
import { parseFeed } from '../../src/modules/integrations/feeds/feed-parser';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

const FIX = path.join(__dirname, '../fixtures');
const IMAGES: Record<string, Buffer> = {
  '/img/garment-1200x1600.jpg': readFileSync(path.join(FIX, 'garment-1200x1600.jpg')),
  '/img/garment-600x800.jpg': readFileSync(path.join(FIX, 'garment-600x800.jpg')),
};

const MAPS = [
  { feedCategory: 'پوشاک زنانه > هودی و سویشرت', categoryId: 'top.sweatshirt' },
  { feedCategory: 'پوشاک مردانه > شلوار راحتی', categoryId: 'bottom.trousers' },
  { feedCategory: 'پوشاک زنانه > تیشرت', categoryId: 'top.tshirt' },
  { feedCategory: 'پوشاک زنانه > ست راحتی', categoryId: 'set.full' },
  { feedCategory: 'پوشاک مردانه > تیشرت', categoryId: 'top.tshirt' },
  { feedCategory: 'پوشاک زنانه > لگ و ساپورت', categoryId: 'bottom.trousers' },
  { feedCategory: 'پوشاک بچگانه > سویشرت', categoryId: 'kids.top' },
];

/** The seller's own site: serves the feed (with an ETag) and the product photos. */
class FeedSite {
  server!: Server;
  base = '';
  body = '';
  contentType = 'application/xml';
  status = 200;
  version = 1;
  hits = 0;

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const url = req.url ?? '/';
      const img = IMAGES[url];
      if (img) {
        res.writeHead(200, { 'content-type': 'image/jpeg' }).end(img);
        return;
      }
      if (url === '/feed') {
        this.hits++;
        const etag = `"v${String(this.version)}"`;
        if (this.status !== 200) {
          res.writeHead(this.status).end('down');
          return;
        }
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304).end();
          return;
        }
        res.writeHead(200, { 'content-type': this.contentType, etag }).end(this.body);
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.base = `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}`;
  }

  serve(file: string, edit: (s: string) => string = (s) => s): void {
    this.body = edit(readFileSync(path.join(FIX, 'feeds', file), 'utf8')).replaceAll(
      '{{BASE}}',
      `${this.base}/img`,
    );
    this.contentType = file.endsWith('.json')
      ? 'application/json'
      : file.endsWith('.csv')
        ? 'text/csv'
        : 'application/xml';
    this.version++;
  }
}

let t: TestApp;
let db: PrismaClient;
let site: FeedSite;
let seq = 0;
const nextPhone = () => `+98936${String(5_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const feeds = () => t.app.get(FeedsService);

async function newSeller(slug: string) {
  const owner = await t.login(nextPhone());
  const shop = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  return { token: owner.token, shopId: (shop.body as { id: string }).id, userId: owner.userId };
}

type Seller = Awaited<ReturnType<typeof newSeller>>;

async function run(s: Seller): Promise<FeedRunView> {
  await http().post(`/v1/shops/${s.shopId}/feeds/run`).set(bearer(s.token)).expect(200);
  await feeds().idle();
  const runs = await http()
    .get(`/v1/shops/${s.shopId}/feeds/runs`)
    .set(bearer(s.token))
    .expect(200);
  const last = (runs.body as { items: FeedRunView[] }).items[0];
  if (!last) throw new Error('no run');
  return last;
}

async function view(s: Seller): Promise<FeedView> {
  const res = await http().get(`/v1/shops/${s.shopId}/feeds`).set(bearer(s.token)).expect(200);
  const feed = (res.body as { feed: FeedView | null }).feed;
  if (!feed) throw new Error('no feed');
  return feed;
}

const products = (shopId: string) =>
  db.product.findMany({
    where: { shopId, source: 'FEED' },
    include: { variants: true, attributes: true, measurements: true },
    orderBy: { externalId: 'asc' },
  });

beforeAll(async () => {
  t = await startApp({
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: inject('s3Endpoint'),
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
  });
  db = createPrismaClient(inject('databaseUrl'));
  site = new FeedSite();
  await site.start();
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
  await new Promise((r) => site.server.close(r));
});

describe('inbound feed (M2.7 task 1)', () => {
  let s: Seller;

  it('a feed URL must be http(s) and the seller must not be on WooCommerce', async () => {
    s = await newSeller('feed-in');
    await http()
      .put(`/v1/shops/${s.shopId}/feeds`)
      .set(bearer(s.token))
      .send({ url: 'ftp://example.com/feed.xml' })
      .expect(400)
      .expect((r) => {
        expect((r.body as { error: { code: string } }).error.code).toBe('FEED_URL_INVALID');
      });
    await http().get(`/v1/shops/${s.shopId}/feeds/runs`).set(bearer(s.token)).expect(404);
  });

  it('first run: nothing is guessed; every feed category waits for the seller with a suggestion', async () => {
    site.serve('merchant.xml');
    const put = await http()
      .put(`/v1/shops/${s.shopId}/feeds`)
      .set(bearer(s.token))
      .send({ url: `${site.base}/feed`, intervalHours: 6 })
      .expect(200);
    expect(put.body).toMatchObject({ format: 'AUTO', currency: 'IRR', status: 'ACTIVE' });
    const r = await run(s);
    expect(r).toMatchObject({ status: 'OK', error: null });
    expect(r.counts).toMatchObject({ items: 24, products: 7, unmapped: 7, invalid: 2, created: 0 });
    const v = await view(s);
    expect(v.categories).toHaveLength(7);
    expect(v.categories.find((c) => c.feedCategory === 'پوشاک زنانه > تیشرت')).toMatchObject({
      items: 1,
      categoryId: null,
      suggestedCategoryId: 'top.tshirt',
    });
    expect(await products(s.shopId)).toHaveLength(0);
  });

  it('after mapping: products, variants in rial, measurements, attributes and photos', async () => {
    await http()
      .put(`/v1/shops/${s.shopId}/feeds/category-maps`)
      .set(bearer(s.token))
      .send({ maps: MAPS })
      .expect(200);
    const r = await run(s);
    expect(r.counts).toMatchObject({ products: 7, created: 7, unmapped: 0, failed: 0 });
    expect(r.counts.imagesImported).toBeGreaterThanOrEqual(7);
    const list = await products(s.shopId);
    expect(list).toHaveLength(7);
    const hoodie = list.find((p) => p.externalId === 'HD-2041');
    expect(hoodie).toMatchObject({
      title: 'هودی دورس زنانه یقه گرد',
      categoryId: 'top.sweatshirt',
      gender: 'FEMALE',
      ageGroup: 'ADULT',
    });
    expect(hoodie?.variants).toHaveLength(6);
    const black = hoodie?.variants.find((v) => v.colorName === 'مشکی' && v.size === 'M');
    expect(black?.priceRial).toBe(24_500_000n);
    expect(black?.compareAtRial).toBe(28_900_000n);
    expect(
      hoodie?.measurements.map((m) => [m.size, m.key, Number(m.valueCm), m.source]),
    ).toContainEqual(['L', 'chest_flat', 58, 'MERCHANT_DECLARED']);
    expect(Object.fromEntries(hoodie?.attributes.map((a) => [a.key, a.value]) ?? [])).toMatchObject(
      { fit: 'OVERSIZED', pattern: 'SOLID' },
    );
    // Google's age group «kids»: KIDS, so no buyer try-on (CLAUDE.md).
    expect(list.find((p) => p.externalId === 'KD-0303')?.ageGroup).toBe('KIDS');
    // Not ready yet (images processing): DRAFT until they are.
    expect(new Set(list.map((p) => p.status))).toEqual(new Set(['DRAFT']));
  }, 120_000);

  it('becomes ACTIVE once its photos are processed', async () => {
    await drainWorker(inject('databaseUrl'), inject('s3Endpoint'));
    await feeds().runDue();
    const list = await products(s.shopId);
    expect(list.filter((p) => p.status === 'ACTIVE')).toHaveLength(7);
  }, 180_000);

  it('an unchanged feed writes nothing; the panel value wins over the feed', async () => {
    const hoodie = (await products(s.shopId)).find((p) => p.externalId === 'HD-2041');
    await http()
      .put(`/v1/shops/${s.shopId}/products/${hoodie?.id ?? ''}/attributes`)
      .set(bearer(s.token))
      .send({ attributes: { pattern: 'PRINT' } })
      .expect(200);
    const same = await run(s);
    expect(same.counts).toMatchObject({ unchanged: 7, created: 0, updated: 0, imagesImported: 0 });

    site.serve('merchant.xml', (x) =>
      x.replaceAll('<g:pattern>ساده</g:pattern>', '<g:pattern>راه راه</g:pattern>'),
    );
    const changed = await run(s);
    expect(changed.counts).toMatchObject({ updated: 6, unchanged: 1 });
    const after = (await products(s.shopId)).find((p) => p.externalId === 'HD-2041');
    expect(after?.attributes.find((a) => a.key === 'pattern')?.value).toBe('PRINT');
  }, 60_000);

  it('a product gone from the feed is archived; 304 is a run with nothing to do', async () => {
    site.serve('merchant.json', (j) => {
      const doc = JSON.parse(j) as { items: { item_group_id?: string }[] };
      doc.items = doc.items.filter((i) => i.item_group_id !== 'TS-3302');
      return JSON.stringify(doc);
    });
    const r = await run(s);
    expect(r.counts).toMatchObject({ archived: 1, products: 6 });
    expect((await products(s.shopId)).find((p) => p.externalId === 'TS-3302')?.status).toBe(
      'ARCHIVED',
    );

    await db.feedSource.update({ where: { shopId: s.shopId }, data: { nextFetchAt: new Date(0) } });
    const hits = site.hits;
    await feeds().runDue();
    await feeds().idle();
    expect(site.hits).toBe(hits + 1);
    expect((await view(s)).lastRun?.status).toBe('OK');
    const runs = await db.feedRun.findMany({
      where: { shopId: s.shopId },
      orderBy: { startedAt: 'desc' },
      take: 1,
    });
    expect(runs[0]?.status).toBe('NOT_MODIFIED');
  }, 60_000);

  it('an empty feed is a failed run and archives nothing; a DTD anywhere is refused', async () => {
    const before = (await products(s.shopId)).filter((p) => p.status !== 'ARCHIVED').length;
    expect(before).toBeGreaterThan(0);
    site.serve('merchant.xml', (x) => x.replace(/<item>[\s\S]*<\/item>/, ''));
    const empty = await run(s);
    expect(empty).toMatchObject({ status: 'FAILED', error: 'FEED_EMPTY' });
    expect((await products(s.shopId)).filter((p) => p.status !== 'ARCHIVED')).toHaveLength(before);

    const padding = `<!--${'x'.repeat(10_000)}-->`;
    site.serve('merchant.xml', (x) =>
      x.replace('<rss', `${padding}<!DOCTYPE rss [<!ENTITY e "boom">]><rss`),
    );
    const dtd = await run(s);
    expect(dtd).toMatchObject({ status: 'FAILED', error: 'FEED_PARSE_FAILED' });
    expect((await products(s.shopId)).filter((p) => p.status !== 'ARCHIVED')).toHaveLength(before);
    site.serve('merchant.xml');
    expect((await run(s)).status).toBe('OK');
  });

  it('three failed runs in a row: ERROR and a notice to the owners; a good run clears it', async () => {
    site.status = 500;
    for (let i = 0; i < 3; i++) {
      const r = await run(s);
      expect(r).toMatchObject({ status: 'FAILED', error: 'FEED_FETCH_FAILED' });
    }
    expect((await view(s)).status).toBe('ERROR');
    const notes = await db.notification.findMany({
      where: { userId: s.userId, kind: 'FEED_FAILED' },
    });
    expect(notes).toHaveLength(1);
    site.status = 200;
    site.serve('merchant.csv');
    const ok = await run(s);
    expect(ok.status).toBe('OK');
    expect(await view(s)).toMatchObject({ status: 'ACTIVE', consecutiveFailures: 0 });
  }, 60_000);

  it('paused feeds are not fetched by the scheduler', async () => {
    await http()
      .patch(`/v1/shops/${s.shopId}/feeds`)
      .set(bearer(s.token))
      .send({ status: 'PAUSED' })
      .expect(200);
    await db.feedSource.update({ where: { shopId: s.shopId }, data: { nextFetchAt: new Date(0) } });
    const hits = site.hits;
    await feeds().runDue();
    await feeds().idle();
    expect(site.hits).toBe(hits);
  });
});

describe('feed from a file (operator CLI feeds:import-file)', () => {
  it('a PAUSED feed runs from a file: products are written and the site URL is never fetched', async () => {
    const seller = await newSeller('feed-file');
    site.serve('merchant.json');
    const body = Buffer.from(site.body, 'utf8');
    await feeds().put(
      seller.shopId,
      { url: `${site.base}/feed`, format: 'AUTO', currency: 'IRT', intervalHours: 24 },
      'PAUSED',
    );
    await feeds().putCategoryMaps(seller.shopId, { maps: MAPS });
    const hits = site.hits;
    const started = await feeds().start(seller.shopId, { force: true, file: { body } });
    await feeds().idle();
    const r = await feeds().run(seller.shopId, started.id);
    expect(r.status).toBe('OK');
    expect(r.counts).toMatchObject({ products: 7, created: 7, failed: 0 });
    expect(await products(seller.shopId)).toHaveLength(7);
    expect(site.hits).toBe(hits);
    expect(await view(seller)).toMatchObject({ status: 'PAUSED' });
  }, 120_000);
});

describe('feed export (M2.7 task 3)', () => {
  it('off by default; on: Google XML, JSON and CSV of the public products only', async () => {
    const s = await newSeller('feed-out');
    site.serve('merchant.xml');
    await http()
      .put(`/v1/shops/${s.shopId}/feeds`)
      .set(bearer(s.token))
      .send({ url: `${site.base}/feed` })
      .expect(200);
    await http()
      .put(`/v1/shops/${s.shopId}/feeds/category-maps`)
      .set(bearer(s.token))
      .send({ maps: MAPS })
      .expect(200);
    await run(s);
    await drainWorker(inject('databaseUrl'), inject('s3Endpoint'));
    await feeds().runDue();
    await drainWorker(inject('databaseUrl'), inject('s3Endpoint'));
    await db.shop.update({ where: { id: s.shopId }, data: { status: 'ACTIVE' } });

    await http().get('/v1/public/feeds/feed-out/google.xml').expect(404);
    const on = await http()
      .put(`/v1/shops/${s.shopId}/feeds/export`)
      .set(bearer(s.token))
      .send({ enabled: true })
      .expect(200);
    expect(on.body).toMatchObject({
      enabled: true,
      urls: {
        google: expect.stringMatching(/\/v1\/public\/feeds\/feed-out\/google\.xml$/) as string,
      },
    });

    const xml = await http().get('/v1/public/feeds/feed-out/google.xml').expect(200);
    expect(xml.headers['content-type']).toMatch(/application\/xml/);
    const back = parseFeed(Buffer.from(xml.text), 'XML');
    // 23 variants of the 7 products (the dollar item was never imported).
    expect(back.items).toHaveLength(23);
    expect(back.items.every((i) => i.price?.endsWith(' IRR'))).toBe(true);
    expect(back.items.every((i) => i.link?.includes('/s/feed-out/p/'))).toBe(true);

    const json = await http().get('/v1/public/feeds/feed-out/products.json').expect(200);
    expect((json.body as { currency: string; count: number }).count).toBe(23);
    const csv = await http().get('/v1/public/feeds/feed-out/products.csv').expect(200);
    expect(parseFeed(Buffer.from(csv.text), 'CSV').items).toHaveLength(23);
    await http().get('/v1/public/feeds/feed-out/other.txt').expect(404);

    const audit = await db.auditLog.findMany({
      where: { shopId: s.shopId, action: 'FEED_EXPORT_CHANGED' },
    });
    expect(audit).toHaveLength(1);
  }, 240_000);
});
