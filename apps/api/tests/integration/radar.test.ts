// ADR 0047: market radar against real Postgres and Redis. The shop's site is a fake transport
// serving saved real pages (tests/fixtures/radar); no request leaves the test.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { RadarAnswer, RadarSources } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { SafeResponse } from '../../src/common/safe-fetch';
import { ENV, type Env } from '../../src/config/env';
import { PrismaService } from '../../src/infra/prisma.service';
import { REDIS, type RedisLike } from '../../src/infra/redis.service';
import type { RadarTransport } from '../../src/modules/radar/polite-client';
import { RadarService } from '../../src/modules/radar/radar.service';
import { AuditService } from '../../src/modules/audit';
import { CategoriesService } from '../../src/modules/catalog';
import { MemoryPrivateStorage, MemoryPublicStorage } from '../../src/modules/media';
import { SearchIndexer } from '../../src/modules/search';
import { type TestApp, startApp } from './app';

const FIX = path.join(__dirname, '../fixtures/radar');
const fixture = (name: string) => readFileSync(path.join(FIX, name), 'utf8');

let t: TestApp;
let db: PrismaClient;
let radar: RadarService;
let sup: { userId: string; token: string; cookie: string };
let support: { userId: string; token: string; cookie: string };
const requested: string[] = [];
const http = () => request(t.app.getHttpServer());
const as = (who: { token: string; cookie: string }) => ({
  authorization: `Bearer ${who.token}`,
  cookie: who.cookie,
});

const host = `radar-it-${Date.now().toString(36)}.ir`;
const base = `https://www.${host}`;
const page = fixture('celebon.product.html');
const sitemap = fixture('celebon.product-sitemap.xml').replaceAll('https://www.celebon.ir', base);
const ROUTES: Record<string, string> = {
  [`${base}/robots.txt`]: 'User-agent: *\nDisallow: /wp-admin/\n',
  [`${base}/sitemap.xml`]: sitemap,
  [`${base}/product/mens-t-shirt-4296/`]: page,
  [`${base}/product/mens-ploshirt-3990/`]: page,
  [`${base}/product/womens-scarf-4320/`]: page,
};
const transport: RadarTransport = (url) => {
  requested.push(url);
  const body = ROUTES[url];
  const res: SafeResponse = {
    status: body === undefined ? 404 : 200,
    headers: {},
    body: Buffer.from(body ?? ''),
  };
  return Promise.resolve(res);
};

let sourceId = '';

beforeAll(async () => {
  t = await startApp({ RADAR_DELAY_MS: '1' });
  db = createPrismaClient(inject('databaseUrl'));
  sup = await t.admin('+989129870001', 'SUPER_ADMIN');
  support = await t.admin('+989129870002', 'SUPPORT');
  // The app's own service with the fake site as its transport.
  radar = new RadarService(
    t.app.get<Env>(ENV),
    t.app.get(PrismaService),
    t.app.get<RedisLike>(REDIS),
    t.app.get(AuditService),
    t.app.get(CategoriesService),
    transport,
    t.app.get(SearchIndexer),
    new MemoryPrivateStorage(),
    new MemoryPublicStorage(),
  );
  sourceId = (
    await db.radarSource.create({
      data: {
        name: 'فروشگاه آزمایشی',
        domain: host,
        baseUrl: base,
        method: 'SITEMAP_JSONLD',
        productPattern: '^/product/[^/]+/?$',
        priceUnit: 'RIAL',
      },
    })
  ).id;
});
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

describe('market radar (ADR 0047)', () => {
  it('the migration lists the owner’s 17 shops; 8 are enabled, the others say why not', async () => {
    const rows = await db.radarSource.findMany({ where: { id: { startsWith: 'radar_' } } });
    expect(rows).toHaveLength(17);
    expect(rows.filter((r) => r.enabled)).toHaveLength(8);
    for (const r of rows.filter((x) => !x.enabled)) expect(r.note, r.id).toBeTruthy();
    expect(rows.find((r) => r.id === 'radar_lcman')?.priceUnit).toBe('TOMAN');
  });

  it('a run stores the items for the TTL, records the run and one audit entry', async () => {
    const source = await db.radarSource.findUniqueOrThrow({ where: { id: sourceId } });
    const before = new Date();
    const r = await radar.run(source, 'MANUAL', sup.userId, () => Promise.resolve());
    // Three pages served, two answer 404: the run says PARTIAL instead of hiding it.
    expect(r).toMatchObject({ status: 'PARTIAL', failedPages: 2 });
    const items = await db.radarItem.findMany({ where: { sourceId } });
    expect(items).toHaveLength(3);
    for (const i of items) {
      expect(i.priceRial).toBe(9048000n);
      expect(i.expiresAt.getTime() - i.fetchedAt.getTime()).toBe(6 * 3_600_000);
    }
    const run = await db.radarRun.findFirstOrThrow({ where: { sourceId } });
    expect(run).toMatchObject({ trigger: 'MANUAL', status: 'PARTIAL', itemCount: 3 });
    expect(run.pagesFetched).toBe(requested.length);
    const audit = await db.auditLog.findMany({
      where: { action: 'RADAR_REFRESHED', targetId: sourceId, createdAt: { gte: before } },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]?.actorUserId).toBe(sup.userId);
    const updated = await db.radarSource.findUniqueOrThrow({ where: { id: sourceId } });
    expect(updated).toMatchObject({ lastStatus: 'PARTIAL', lastItemCount: 3 });
  });

  it('a failed run keeps the last good items until they expire', async () => {
    const source = await db.radarSource.findUniqueOrThrow({ where: { id: sourceId } });
    await radar.run({ ...source, baseUrl: `https://nothing.${host}` }, 'SCHEDULE', null, () =>
      Promise.resolve(),
    );
    expect(await db.radarItem.count({ where: { sourceId } })).toBe(3);
  });

  it('SUPPORT reads and asks; the answer covers fresh items only', async () => {
    const list = (await http().get('/v1/admin/radar/sources').set(as(support)).expect(200))
      .body as RadarSources;
    expect(list.ttlHours).toBe(6);
    expect(list.sources.find((s) => s.id === sourceId)?.liveItems).toBe(3);
    const ask = async () =>
      (
        await http()
          .get('/v1/admin/radar/ask')
          .query({ q: 'کاور مردانه' })
          .set(as(support))
          .expect(200)
      ).body as RadarAnswer;
    const a = await ask();
    expect(a.items.filter((i) => i.sourceId === sourceId)).toHaveLength(3);
    expect(a.items[0]).toMatchObject({ priceRial: '9048000', shopName: 'فروشگاه آزمایشی' });
    // Six hours later the same items are gone from the answer and purged.
    await db.radarItem.updateMany({
      where: { sourceId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await ask()).items.filter((i) => i.sourceId === sourceId)).toHaveLength(0);
    await radar.purgeExpired();
    expect(await db.radarItem.count({ where: { sourceId } })).toBe(0);
  });

  it('SUPPORT cannot refresh or change the list; a disabled shop cannot be refreshed', async () => {
    await http()
      .post('/v1/admin/radar/refresh')
      .set(as(support))
      .send({ sourceId })
      .expect(403);
    await http()
      .patch(`/v1/admin/radar/sources/${sourceId}`)
      .set(as(support))
      .send({ enabled: false })
      .expect(403);
    const disabled = await db.radarSource.findFirstOrThrow({ where: { id: 'radar_salian' } });
    const res = await http()
      .post('/v1/admin/radar/refresh')
      .set(as(sup))
      .send({ sourceId: disabled.id });
    expect(res.status).toBe(400);
  });

  it('SUPER_ADMIN changes a shop; a bad pattern or another domain is refused', async () => {
    const res = await http()
      .patch(`/v1/admin/radar/sources/${sourceId}`)
      .set(as(sup))
      .send({ maxItems: 40, priceUnit: 'TOMAN' })
      .expect(200);
    expect(res.body).toMatchObject({ maxItems: 40, priceUnit: 'TOMAN' });
    await http()
      .patch(`/v1/admin/radar/sources/${sourceId}`)
      .set(as(sup))
      .send({ productPattern: '(a+)+$' })
      .expect(400);
    await http()
      .patch(`/v1/admin/radar/sources/${sourceId}`)
      .set(as(sup))
      .send({ baseUrl: 'https://evil.example' })
      .expect(400);
  });

  it('the scheduler picks shops older than the TTL only', async () => {
    const now = new Date();
    await db.radarSource.update({
      where: { id: sourceId },
      data: { lastRunAt: now, lastStatus: 'OK' },
    });
    // Every other enabled shop counts as just refreshed, so nothing reaches a real site.
    await db.radarSource.updateMany({
      where: { id: { not: sourceId } },
      data: { lastRunAt: now, lastStatus: 'OK' },
    });
    expect(await radar.runDue(new Date(now.getTime() + 60_000))).toEqual([]);
    const later = new Date(now.getTime() + 6 * 3_600_000 + 1000);
    await db.radarSource.updateMany({
      where: { id: { not: sourceId } },
      data: { lastRunAt: later },
    });
    expect(await radar.runDue(later)).toEqual([sourceId]);
    await radar.idle();
    expect(await db.radarItem.count({ where: { sourceId } })).toBe(3);
  });
});
