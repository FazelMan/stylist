// ADR 0050: radar items in the public search against real Postgres, Redis and OpenSearch. The
// shop's site is a fake transport serving a saved real page; no request leaves the test.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { SearchHit, SearchResponse } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { SafeResponse } from '../../src/common/safe-fetch';
import { ENV, type Env } from '../../src/config/env';
import { PrismaService } from '../../src/infra/prisma.service';
import { REDIS, type RedisLike } from '../../src/infra/redis.service';
import { AuditService } from '../../src/modules/audit';
import { CategoriesService } from '../../src/modules/catalog';
import { MemoryPrivateStorage, MemoryPublicStorage } from '../../src/modules/media';
import type { RadarTransport } from '../../src/modules/radar/polite-client';
import { radarImageId, radarItemId } from '../../src/modules/radar/public';
import { RadarService } from '../../src/modules/radar/radar.service';
import { RadarStatsService } from '../../src/modules/radar/stats.service';
import { SearchIndexer, SearchService } from '../../src/modules/search';
import { type TestApp, startApp } from './app';

const FIX = path.join(__dirname, '../fixtures/radar');
const host = `radar-pub-${Date.now().toString(36)}.ir`;
const base = `https://www.${host}`;
const sitemap = readFileSync(path.join(FIX, 'celebon.product-sitemap.xml'), 'utf8').replaceAll(
  'https://www.celebon.ir',
  base,
);
// The saved page says OutOfStock: one copy stays so (never shown), one is in stock.
const outOfStock = readFileSync(path.join(FIX, 'celebon.product.html'), 'utf8');
// The product photo the saved page names (one for both copies): a JPEG as far as sniffing goes.
const IMG = 'https://www.celebon.ir/wp-content/uploads/2023/07/1-22-scaled.jpg';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
const requested: string[] = [];
const ROUTES: Record<string, string | Buffer> = {
  [IMG]: JPEG,
  [`${base}/robots.txt`]: 'User-agent: *\n',
  [`${base}/sitemap.xml`]: sitemap,
  [`${base}/product/mens-t-shirt-4296/`]: outOfStock.replace(
    'schema.org/OutOfStock',
    'schema.org/InStock',
  ),
  [`${base}/product/mens-ploshirt-3990/`]: outOfStock,
};
const transport: RadarTransport = (url) => {
  requested.push(url);
  const body = ROUTES[url];
  const res: SafeResponse = {
    status: body === undefined ? 404 : 200,
    headers: {},
    body: Buffer.isBuffer(body) ? body : Buffer.from(body ?? ''),
  };
  return Promise.resolve(res);
};

let t: TestApp;
let db: PrismaClient;
let radar: RadarService;
let indexer: SearchIndexer;
let sourceId = '';
const rawStorage = new MemoryPrivateStorage();
const http = () => request(t.app.getHttpServer());
const search = async (q: string): Promise<SearchResponse> =>
  (await http().get('/v1/public/search').query({ q }).expect(200)).body as SearchResponse;
const ours = (r: SearchResponse): SearchHit[] =>
  r.items.filter((i) => i.kind === 'EXTERNAL' && i.shopSlug === host);

beforeAll(async () => {
  t = await startApp({
    RADAR_DELAY_MS: '1',
    OPENSEARCH_URL: inject('opensearchUrl'),
    OPENSEARCH_INDEX_PREFIX: 'itest-radar-pub',
  });
  db = createPrismaClient(inject('databaseUrl'));
  indexer = t.app.get(SearchIndexer);
  await indexer.ensureIndex();
  radar = new RadarService(
    t.app.get<Env>(ENV),
    t.app.get(PrismaService),
    t.app.get<RedisLike>(REDIS),
    t.app.get(AuditService),
    t.app.get(CategoriesService),
    transport,
    indexer,
    rawStorage,
    new MemoryPublicStorage(),
  );
  sourceId = (
    await db.radarSource.create({
      data: {
        name: 'فروشگاه بیرونی آزمایشی',
        domain: host,
        baseUrl: base,
        method: 'SITEMAP_JSONLD',
        productPattern: '^/product/[^/]+/?$',
        priceUnit: 'RIAL',
      },
    })
  ).id;
  const source = await db.radarSource.findUniqueOrThrow({ where: { id: sourceId } });
  await radar.run(source, 'MANUAL', null, () => Promise.resolve());
  await indexer.refresh();
});
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

describe('radar items in the public search (ADR 0050)', () => {
  it('an in-stock radar item is an EXTERNAL, unverified result with a counting link and its price time; an out-of-stock one is not shown', async () => {
    const hits = ours(await search('کاور مردانه'));
    expect(hits).toHaveLength(1);
    const hit = hits[0];
    const id = radarItemId(sourceId, `${base}/product/mens-t-shirt-4296/`);
    expect(hit).toMatchObject({
      productId: id,
      kind: 'EXTERNAL',
      verified: false,
      externalUrl: `/v1/public/go/${id}`,
      shopName: 'فروشگاه بیرونی آزمایشی',
      minPriceRial: '9048000',
      image: null,
    });
    expect(hit?.priceAt).toBeTruthy();
  });

  it('a product photo is fetched once, kept raw for the worker, and shown once its thumbnail is ready', async () => {
    const id = radarImageId(IMG);
    const row = await db.radarImage.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ sourceId, status: 'PENDING', rawKey: `radar/raw/${id}` });
    expect(await rawStorage.read(`radar/raw/${id}`)).toEqual(JPEG);
    expect(requested.filter((u) => u === IMG)).toHaveLength(1);
    const before = ours(await search('کاور مردانه'))[0];
    expect(before?.image).toBeNull();

    // The worker's part (apps/ai-worker radar_thumbs.py).
    await db.radarImage.update({
      where: { id },
      data: {
        status: 'READY',
        thumbKey: `radar/${id}/w400.webp`,
        width: 400,
        height: 533,
        rawKey: null,
        readyAt: new Date(),
      },
    });
    expect(await radar.publishNewThumbs()).toBe(true);
    expect(await radar.publishNewThumbs()).toBe(false);
    await indexer.refresh();
    const hit = ours(await search('کاور مردانه'))[0];
    const base = t.app.get<Env>(ENV).PUBLIC_MEDIA_BASE_URL.replace(/\/$/, '');
    expect(hit?.image).toMatchObject({
      w400: `${base}/radar/${id}/w400.webp`,
      width: 400,
      height: 533,
      aiGenerated: false,
    });

    // The next run marks the photo seen and does not fetch it again.
    const source = await db.radarSource.findUniqueOrThrow({ where: { id: sourceId } });
    await radar.run(source, 'SCHEDULE', null, () => Promise.resolve());
    expect(requested.filter((u) => u === IMG)).toHaveLength(1);
    await indexer.refresh();
    expect(ours(await search('کاور مردانه'))[0]?.image?.w400).toBe(`${base}/radar/${id}/w400.webp`);
  });

  it('platform-only views never show radar items (a platform-API key, the stylist)', async () => {
    const svc = t.app.get(SearchService);
    const scoped = await svc.search(
      { q: 'کاور مردانه', page: 1, limit: 24, sort: 'relevance', market: 'IR' } as never,
      { shopIds: ['no-such-shop'] },
    );
    expect(scoped.items).toHaveLength(0);
    const slot = await svc.stylistCandidates({
      categories: ['top', 'bottom', 'outer', 'accessory'],
      gender: 'MALE',
      size: null,
      maxRial: 10n ** 12n,
      limit: 200,
    });
    expect(slot.filter((h) => h.shopSlug === host)).toHaveLength(0);
  });

  it('the link counts one visit and sends the browser to the page with our referral tag', async () => {
    const id = radarItemId(sourceId, `${base}/product/mens-t-shirt-4296/`);
    const res = await http().get(`/v1/public/go/${id}`).expect(302);
    expect(res.headers.location).toBe(
      `${base}/product/mens-t-shirt-4296/?utm_source=stylist&utm_medium=referral`,
    );
    expect(res.headers['cache-control']).toBe('no-store');
    // A link preview is not a visit.
    await http().get(`/v1/public/go/${id}`).set('user-agent', 'TelegramBot (like TwitterBot)');
    const rows = await db.radarClick.findMany({ where: { sourceId } });
    expect(rows.map((r) => r.clicks)).toEqual([1]);
    const listed = (await radar.sources()).sources.find((s) => s.id === sourceId);
    expect(listed?.clicks30d).toBe(1);
  });

  it('ADR 0052: the browser reports the radar items of a logged search once; a click counts per item and search text; bots and unknown searches add nothing', async () => {
    const id = radarItemId(sourceId, `${base}/product/mens-t-shirt-4296/`);
    const r = await search('کاور مردانه');
    const hit = ours(r)[0];
    expect(hit).toBeTruthy();
    expect(r.logId).toBeTruthy();
    const logId = r.logId ?? '';
    const position = r.items.findIndex((i) => i.productId === id) + 1;
    const body = {
      logId,
      items: [
        { id, position },
        { id: 'rdr_unknown', position: 20 },
      ],
    };
    await http().post('/v1/public/radar/seen').send(body).expect(204);
    // A reload or a replay of the same search adds nothing.
    await http().post('/v1/public/radar/seen').send(body).expect(204);
    // A crawler, a search that was never logged, and a malformed report add nothing either.
    const other = (await search('کاور مردانه')).logId ?? '';
    await http()
      .post('/v1/public/radar/seen')
      .set('user-agent', 'Googlebot/2.1')
      .send({ ...body, logId: other })
      .expect(204);
    await http()
      .post('/v1/public/radar/seen')
      .send({ ...body, logId: '999999999999' })
      .expect(204);
    await http().post('/v1/public/radar/seen').send({ logId, items: [] }).expect(400);

    // The visit from that search names it: counted per item (the earlier visit had no search).
    await http().get(`/v1/public/go/${id}`).query({ l: logId, p: position }).expect(302);
    // A bad `l` still sends the browser on, without a search text.
    await http().get(`/v1/public/go/${id}`).query({ l: 'x' }).expect(302);

    const logged = await db.searchLog.findUniqueOrThrow({ where: { id: BigInt(logId) } });
    const items = await db.radarItemDay.findMany({ where: { sourceId } });
    expect(items).toEqual([
      expect.objectContaining({
        itemId: id,
        impressions: 1,
        positionSum: position,
        clicks: 3,
        title: expect.stringMatching(/\S/) as unknown,
      }),
    ]);
    const queries = await db.radarQueryDay.findMany({ where: { sourceId } });
    expect(queries).toEqual([
      expect.objectContaining({ query: logged.query, impressions: 1, clicks: 1 }),
    ]);
  });

  it('ADR 0052: counts past the retention are deleted', async () => {
    const stats = t.app.get(RadarStatsService);
    const old = new Date(Date.now() - 500 * 86_400_000);
    await db.radarQueryDay.create({ data: { day: old, sourceId, query: 'قدیمی', impressions: 1 } });
    await stats.purge();
    expect(await db.radarQueryDay.count({ where: { sourceId, query: 'قدیمی' } })).toBe(0);
    expect(await db.radarItemDay.count({ where: { sourceId } })).toBe(1);
  });

  it('an unknown or malformed id goes home, never to a URL from the request', async () => {
    expect((await http().get('/v1/public/go/rdr_unknown').expect(302)).headers.location).toBe('/');
    const evil = encodeURIComponent('https://evil.example');
    expect((await http().get(`/v1/public/go/${evil}`).expect(302)).headers.location).toBe('/');
  });

  it('an expired item disappears from the search even before the purge', async () => {
    const [doc] = (await radar.externalDocs()).get(sourceId) ?? [];
    expect(doc).toBeTruthy();
    if (!doc) return;
    await indexer.replaceExternal(sourceId, [
      { ...doc, expiresAt: new Date(Date.now() - 60_000).toISOString() },
    ]);
    await indexer.refresh();
    expect(ours(await search('کاور مردانه'))).toHaveLength(0);
    await radar.publish(sourceId);
    await indexer.refresh();
    expect(ours(await search('کاور مردانه'))).toHaveLength(1);
  });

  it('a disabled shop leaves the search at once', async () => {
    await db.radarSource.update({ where: { id: sourceId }, data: { enabled: false } });
    await radar.publish(sourceId);
    await indexer.refresh();
    expect(ours(await search('کاور مردانه'))).toHaveLength(0);
  });
});
