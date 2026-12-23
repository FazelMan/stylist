// ADR 0050: radar items in the public search against real Postgres, Redis and OpenSearch. The
// shop's site is a fake transport serving a saved real page; no request leaves the test.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type {
  RadarPublicItem,
  SearchHit,
  SearchResponse,
  StylistResponse,
} from '@stylist/contracts';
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
import { RadarReportService } from '../../src/modules/radar/report.service';
import { RadarStatsService } from '../../src/modules/radar/stats.service';
import { type SearchIndexer, SearchService } from '../../src/modules/search';
import { type TestApp, startApp } from './app';
import { emptySearchIndex } from './search-isolation';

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
  indexer = await emptySearchIndex(t.app, db);
  // radar.test.ts may have met this same photo before (one row per photo address).
  await db.radarImage.deleteMany({ where: { id: radarImageId(IMG) } });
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

  it('platform-only views never show radar items (a platform-API key); ADR 0058: the stylist does', async () => {
    const svc = t.app.get(SearchService);
    const scoped = await svc.search(
      { q: 'کاور مردانه', page: 1, limit: 24, sort: 'relevance', market: 'IR' } as never,
      { shopIds: ['no-such-shop'] },
    );
    expect(scoped.items).toHaveLength(0);
    const slot = {
      categories: ['top', 'bottom', 'outer', 'accessory'],
      gender: 'MALE' as const,
      size: null,
      maxRial: 10n ** 12n,
      limit: 200,
    };
    expect((await svc.stylistCandidates(slot)).filter((h) => h.shopSlug === host)).toHaveLength(0);
    const withRadar = await svc.stylistCandidates({ ...slot, external: true });
    expect(withRadar.filter((h) => h.shopSlug === host && h.kind === 'EXTERNAL')).toHaveLength(1);
    const key = await svc.stylistCandidates({ ...slot, external: true, shopIds: ['no-such-shop'] });
    expect(key).toHaveLength(0);
  });

  it('ADR 0058: a stylist outfit may hold radar pieces, marked to buy on the brand site at their current price', async () => {
    const now = Date.now();
    const piece = (path: string, title: string, category: string, priceRial: bigint) => ({
      id: radarItemId(sourceId, `${base}${path}`),
      sourceId,
      url: `${base}${path}`,
      title,
      titleNorm: title,
      category,
      gender: 'MALE' as const,
      colors: ['سرمه‌ای'],
      sizes: ['l', 'xl'],
      priceRial,
      inStock: true,
      fetchedAt: new Date(now),
      expiresAt: new Date(now + 6 * 3_600_000),
    });
    const top = piece('/product/tee-1/', 'تیشرت نخی مردانه', 'top.tshirt', 8_000_000n);
    const bottom = piece('/product/chino-1/', 'شلوار کتان مردانه', 'bottom.trousers', 15_000_000n);
    await db.radarItem.createMany({ data: [top, bottom] });
    await radar.publish(sourceId);
    await indexer.refresh();
    const ask = async () =>
      (
        await http()
          .post('/v1/public/stylist')
          .send({ text: 'یه تیپ روزمره مردانه', need: { gender: 'MALE' } })
          .expect(200)
      ).body as StylistResponse;
    try {
      const body = await ask();
      const pieces = body.outfits.flatMap((o) => o.items).filter((i) => i.shopSlug === host);
      expect(pieces.length).toBeGreaterThan(0);
      // Other radar items of this brand (earlier tests) may join too: every shop's best is kept.
      expect(pieces.some((p) => [top.id, bottom.id].includes(p.productId))).toBe(true);
      for (const p of pieces) {
        expect(p.external?.goUrl).toBe(`/v1/public/go/${p.productId}`);
        if (p.productId === top.id) expect(p.priceRial).toBe('8000000');
        if (p.productId === bottom.id) expect(p.priceRial).toBe('15000000');
      }
      // The price changed on the brand's site after the search was written: no outfit shows the
      // old one (every piece is read again before an outfit is shown).
      await db.radarItem.update({ where: { id: top.id }, data: { priceRial: 9_000_000n } });
      const again = await ask();
      const old = again.outfits
        .flatMap((o) => o.items)
        .filter((i) => i.productId === top.id && i.priceRial === '8000000');
      expect(old).toHaveLength(0);
    } finally {
      await db.radarItem.deleteMany({ where: { id: { in: [top.id, bottom.id] } } });
      await radar.publish(sourceId);
      await indexer.refresh();
    }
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

  it('ADR 0053: the brand report sums its own counts, hides rare search texts, and shows the demand in its categories', async () => {
    const id = radarItemId(sourceId, `${base}/product/mens-t-shirt-4296/`);
    const item = await db.radarItem.findUniqueOrThrow({ where: { id } });
    expect(item.category).toBeTruthy();
    // Three public searches in the shop's category with one text: enough to be shown.
    await db.searchLog.createMany({
      data: [1, 2, 3].map(() => ({
        query: 'تیشرت نخی مردانه',
        filters: { category: item.category, market: 'IR' },
        resultCount: 5,
        tookMs: 10,
      })),
    });
    const report = await t.app.get(RadarReportService).report(sourceId, 30);
    const day = await db.radarItemDay.findFirstOrThrow({ where: { itemId: id } });
    const clicks = await db.radarClick.aggregate({ where: { sourceId }, _sum: { clicks: true } });
    expect(report.totals).toMatchObject({
      impressions: 1,
      clicks: clicks._sum.clicks,
      searches: 1,
      avgPosition: day.positionSum,
      prevImpressions: 0,
    });
    expect(report.daily).toHaveLength(30);
    expect(report.daily.at(-1)).toMatchObject({ impressions: 1 });
    expect(report.topItems).toEqual([
      expect.objectContaining({ itemId: id, impressions: 1, clicks: 3 }),
    ]);
    // One search made the shop's only text: hidden, counted.
    expect(report.topQueries).toEqual([]);
    expect(report.hiddenQueries).toBe(1);
    expect(report.demand.queries).toContainEqual({ query: 'تیشرت نخی مردانه', count: 3 });
    expect(report.demand.searches).toBeGreaterThanOrEqual(3);
    expect(report.catalog).toMatchObject({ live: 2, inSearch: 1, withPhoto: 2 });
    // Fewer than 3 priced items in any category: no price comparison.
    expect(report.prices).toEqual([]);
    expect(report.countingSince).toBe(report.to);
    // The console route needs a console session.
    await http().get(`/v1/admin/radar/sources/${sourceId}/report`).expect(401);
  });

  it('ADR 0053: prices are compared per category against the median of at least two other shops', async () => {
    const cat = 'women.outerwear';
    const now = new Date();
    const later = new Date(Date.now() + 3_600_000);
    const others = await Promise.all(
      ['a', 'b'].map((k) =>
        db.radarSource.create({
          data: {
            name: `دیگری ${k}`,
            domain: `other-${k}-${host}`,
            baseUrl: `https://other-${k}-${host}`,
            method: 'SITEMAP_JSONLD',
          },
        }),
      ),
    );
    const rows = (src: string, prices: number[]) =>
      prices.map((p, i) => ({
        sourceId: src,
        url: `https://x.example/${src}/${String(i)}`,
        title: 'پالتو',
        titleNorm: 'پالتو',
        category: cat,
        colors: [],
        sizes: [],
        priceRial: BigInt(p),
        inStock: true,
        fetchedAt: now,
        expiresAt: later,
      }));
    await db.radarItem.createMany({
      data: [
        ...rows(sourceId, [80_000_000, 90_000_000, 100_000_000]),
        ...rows(others[0]?.id ?? '', [100_000_000, 120_000_000]),
        ...rows(others[1]?.id ?? '', [110_000_000]),
      ],
    });
    const report = await t.app.get(RadarReportService).report(sourceId, 7);
    expect(report.prices).toEqual([
      expect.objectContaining({
        categoryId: cat,
        items: 3,
        shopMedianRial: '90000000',
        marketMedianRial: '110000000',
        marketShops: 2,
      }),
    ]);
    await db.radarItem.deleteMany({ where: { category: cat, title: 'پالتو' } });
    await db.radarSource.deleteMany({ where: { id: { in: others.map((o) => o.id) } } });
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

  it('ADR 0057: a radar item has its own public page with the same details; out of stock, expired or unknown items have none', async () => {
    const id = radarItemId(sourceId, `${base}/product/mens-t-shirt-4296/`);
    const res = await http().get(`/v1/public/radar/items/${id}`).expect(200);
    const body = res.body as RadarPublicItem;
    expect(body).toMatchObject({
      id,
      brand: { name: 'فروشگاه بیرونی آزمایشی', domain: host },
      priceRial: '9048000',
      goUrl: `/v1/public/go/${id}`,
      inStock: true,
    });
    // Our own copy (ADR 0051), never the brand's URL.
    expect(body.image?.w400).toMatch(new RegExp(`/radar/${radarImageId(IMG)}/w400\\.webp$`));
    expect(body.image?.w400).not.toContain(host);
    expect(Date.parse(body.expiresAt)).toBeGreaterThan(Date.now());
    const oos = radarItemId(sourceId, `${base}/product/mens-ploshirt-3990/`);
    const gone = await http().get(`/v1/public/radar/items/${oos}`).expect(404);
    expect((gone.body as { error: { code: string } }).error.code).toBe('RADAR_ITEM_NOT_FOUND');
    await http().get('/v1/public/radar/items/rdr_unknown').expect(404);
    await http()
      .get(`/v1/public/radar/items/${encodeURIComponent('a/b')}`)
      .expect(404);
    // A price older than the TTL is never shown as current.
    const row = await db.radarItem.findUniqueOrThrow({ where: { id } });
    await db.radarItem.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await http().get(`/v1/public/radar/items/${id}`).expect(404);
    await db.radarItem.update({ where: { id }, data: { expiresAt: row.expiresAt } });
  });

  it('ADR 0057: the home page shows the newest radar items next to the platform products', async () => {
    const home = (await http().get('/v1/public/search/home').expect(200)).body as {
      newest: SearchHit[];
    };
    expect(home.newest.some((h) => h.kind === 'EXTERNAL' && h.shopSlug === host)).toBe(true);
    // In turn per shop: no shop fills the row, however fresh all its items are.
    const perShop = new Map<string, number>();
    for (const h of home.newest) perShop.set(h.shopSlug, (perShop.get(h.shopSlug) ?? 0) + 1);
    expect(Math.max(...perShop.values())).toBeLessThanOrEqual(4);
  });

  it('a disabled shop leaves the search at once', async () => {
    await db.radarSource.update({ where: { id: sourceId }, data: { enabled: false } });
    await radar.publish(sourceId);
    await indexer.refresh();
    expect(ours(await search('کاور مردانه'))).toHaveLength(0);
    const id = radarItemId(sourceId, `${base}/product/mens-t-shirt-4296/`);
    await http().get(`/v1/public/radar/items/${id}`).expect(404);
  });
});
