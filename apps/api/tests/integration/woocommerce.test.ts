// docs/phases/phase-1-mvp.md M1.10: WooCommerce connection, sync, webhook, plugin API and image
// push against real Postgres, Redis, MinIO and the real Python worker (FAKE_PROVIDER=1), with a
// fake WooCommerce site on 127.0.0.1 (no internet).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  WOO_HEADERS,
  type BatchView,
  type IdentityPackView,
  type StudioJobView,
} from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { RedisService } from '../../src/infra/redis.service';
import { CreditsService } from '../../src/modules/credits';
import { WooConnectionService, WooSyncService } from '../../src/modules/integrations/woocommerce';
import { sign } from '../../src/modules/integrations/woocommerce/woo-signature';
import { JobsDoneListener } from '../../src/modules/jobs';
import { type FakeWoo, type FakeWooProduct, startFakeWoo } from '../../src/testing-woo';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { buildXlsx } from '../helpers/xlsx';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

const BIG = readFileSync(path.join(__dirname, '../fixtures/garment-1200x1600.jpg'));

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98936${String(4_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const dbUrl = () => inject('databaseUrl');
const s3 = () => inject('s3Endpoint');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const idle = () => t.app.get(WooSyncService).idle();

async function until<T>(
  what: string,
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  timeoutMs = 60_000,
) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(v)}`);
    await sleep(150);
  }
}

interface Seller {
  token: string;
  shopId: string;
  userId: string;
}

async function newSeller(slug: string, credits = 0): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const shop = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  const shopId = (shop.body as { id: string }).id;
  if (credits > 0) {
    await t.app.get(CreditsService).adminGrant({
      owner: { shopId },
      direction: 'GRANT',
      amount: credits,
      reasonCode: 'TEST',
      reasonText: 'integration setup',
      idempotencyKey: `it-woo-${shopId}`,
      actorUserId: owner.userId,
    });
  }
  return { token: owner.token, shopId, userId: owner.userId };
}

interface Linked {
  seller: Seller;
  woo: FakeWoo;
  connectionId: string;
  secret: string;
}

/** Pairing code → wc-auth callback → handshake, as WooCommerce and the plugin would do it. */
async function connect(slug: string, credits = 0, woo?: FakeWoo): Promise<Linked> {
  const seller = await newSeller(slug, credits);
  const site = woo ?? (await startFakeWoo({ image: BIG }));
  const pairing = await http()
    .post(`/v1/shops/${seller.shopId}/integrations/woocommerce/pairing`)
    .set(bearer(seller.token))
    .expect(200);
  const { code } = pairing.body as { code: string };
  expect(code).toMatch(/^[A-Z0-9]{8}$/);
  await http()
    .post(`/v1/integrations/woocommerce/callback?site=${encodeURIComponent(site.url)}`)
    .send({
      key_id: 1,
      user_id: code,
      consumer_key: site.key,
      consumer_secret: site.secret,
      key_permissions: 'read_write',
    })
    .expect(200);
  await idle();
  const hs = site.handshake;
  if (!hs) throw new Error('no handshake');
  return { seller, woo: site, connectionId: hs.connectionId, secret: hs.secret };
}

/** A signed plugin call (Q193). */
function signed(
  l: Pick<Linked, 'connectionId' | 'secret'>,
  method: 'GET' | 'POST' | 'PUT',
  p: string,
  body?: unknown,
  extra: { delivery?: string; timestamp?: string; headers?: Record<string, string> } = {},
) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const timestamp = extra.timestamp ?? String(Math.floor(Date.now() / 1000));
  const delivery = extra.delivery ?? randomUUID();
  const signature = sign(l.secret, {
    timestamp,
    method,
    path: p,
    delivery,
    body: Buffer.from(raw),
  });
  const req = method === 'GET' ? http().get(p) : method === 'PUT' ? http().put(p) : http().post(p);
  req
    .set(WOO_HEADERS.connection, l.connectionId)
    .set(WOO_HEADERS.timestamp, timestamp)
    .set(WOO_HEADERS.delivery, delivery)
    .set(WOO_HEADERS.signature, signature);
  for (const [k, v] of Object.entries(extra.headers ?? {})) req.set(k, v);
  if (body !== undefined) req.set('content-type', 'application/json').send(raw);
  return req;
}

/** A signed plugin upload of raw file bytes (ADR 0076 size charts). */
function signedFile(l: Pick<Linked, 'connectionId' | 'secret'>, p: string, file: Buffer) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const delivery = randomUUID();
  const signature = sign(l.secret, { timestamp, method: 'POST', path: p, delivery, body: file });
  return http()
    .post(p)
    .set(WOO_HEADERS.connection, l.connectionId)
    .set(WOO_HEADERS.timestamp, timestamp)
    .set(WOO_HEADERS.delivery, delivery)
    .set(WOO_HEADERS.signature, signature)
    .set('content-type', 'application/octet-stream')
    .send(file);
}

const MEASURE = { length: 70, chest_flat: 52, shoulder: 44, sleeve_length: 60 };

function shirt(id: number, extra: Partial<FakeWooProduct> = {}): FakeWooProduct {
  return {
    id,
    name: `پیراهن ${id}`,
    type: 'simple',
    regular_price: '1250000',
    categories: [{ id: 15, name: 'پیراهن مردانه' }],
    images: [],
    date_modified_gmt: '2026-12-01T10:00:00',
    ...extra,
  };
}

async function mapShirts(l: Linked): Promise<void> {
  await signed(l, 'PUT', '/v1/integrations/woocommerce/plugin/categories', {
    maps: [{ wooCategoryId: '15', wooName: 'پیراهن مردانه', categoryId: 'top.shirt' }],
  }).expect(200);
}

async function fullSync(l: Linked) {
  await http()
    .post(`/v1/shops/${l.seller.shopId}/integrations/woocommerce/sync`)
    .set(bearer(l.seller.token))
    .expect(200);
  await idle();
  const runs = await http()
    .get(`/v1/shops/${l.seller.shopId}/integrations/woocommerce/sync-runs`)
    .set(bearer(l.seller.token))
    .expect(200);
  return (
    runs.body as { status: string; counts: Record<string, number>; error: string | null }[]
  )[0];
}

beforeAll(async () => {
  t = await startApp({
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: s3(),
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
    JOBS_LISTENER: 'true',
  });
  db = createPrismaClient(dbUrl());
  await until(
    'jobs_done listener',
    () => Promise.resolve(t.app.get(JobsDoneListener).listening),
    Boolean,
  );
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('connection (Q193)', () => {
  it('pairs, stores sealed keys, hands the plugin its secret and syncs once', async () => {
    const l = await connect('woo-conn');
    const view = await http()
      .get(`/v1/shops/${l.seller.shopId}/integrations/woocommerce`)
      .set(bearer(l.seller.token))
      .expect(200);
    expect(view.body).toMatchObject({
      connected: true,
      status: 'ACTIVE',
      currency: 'IRT',
      pluginVersion: '0.1.0',
    });
    expect(JSON.stringify(view.body)).not.toContain(l.woo.key);
    const row = await db.wooConnection.findUniqueOrThrow({ where: { shopId: l.seller.shopId } });
    expect(row.consumerKeyEnc).not.toContain(l.woo.key);
    expect(row.consumerKeyEnc.startsWith('v1:')).toBe(true);
    expect(l.woo.handshake?.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(await db.syncRun.count({ where: { shopId: l.seller.shopId, type: 'FULL' } })).toBe(1);
    expect(
      await db.analyticsEvent.count({ where: { shopId: l.seller.shopId, name: 'woo.connected' } }),
    ).toBe(1);
    await l.woo.close();
  });

  it('a pairing code works once, needs read_write, and only an OWNER makes one', async () => {
    const s = await newSeller('woo-pair');
    const woo = await startFakeWoo();
    const { code } = (
      await http()
        .post(`/v1/shops/${s.shopId}/integrations/woocommerce/pairing`)
        .set(bearer(s.token))
        .expect(200)
    ).body as { code: string };
    const cb = (body: Record<string, unknown>) =>
      http()
        .post(`/v1/integrations/woocommerce/callback?site=${encodeURIComponent(woo.url)}`)
        .send({
          key_id: 1,
          user_id: code,
          consumer_key: woo.key,
          consumer_secret: woo.secret,
          key_permissions: 'read_write',
          ...body,
        });
    expect((await cb({ key_permissions: 'read' })).body).toMatchObject({
      error: { code: 'WOO_PERMISSIONS_INVALID' },
    });
    // The code was spent by the refused call. (Shops start with a welcome grant of 30.)
    expect((await cb({})).body).toMatchObject({ error: { code: 'WOO_PAIRING_INVALID' } });
    expect((await cb({ user_id: 'ZZZZZZZZ' })).status).toBe(400);
    const editor = await t.login(nextPhone());
    await db.shopMember.create({
      data: { shopId: s.shopId, userId: editor.userId, role: 'EDITOR' },
    });
    await http()
      .post(`/v1/shops/${s.shopId}/integrations/woocommerce/pairing`)
      .set(bearer(editor.token))
      .expect(403);
    await woo.close();
  });

  it('wrong keys fail the connection without storing it', async () => {
    const s = await newSeller('woo-badkeys');
    const woo = await startFakeWoo();
    const { code } = (
      await http()
        .post(`/v1/shops/${s.shopId}/integrations/woocommerce/pairing`)
        .set(bearer(s.token))
        .expect(200)
    ).body as { code: string };
    const res = await http()
      .post(`/v1/integrations/woocommerce/callback?site=${encodeURIComponent(woo.url)}`)
      .send({
        key_id: 1,
        user_id: code,
        consumer_key: 'ck_wrong_0000000',
        consumer_secret: 'cs_wrong_0000000',
        key_permissions: 'read_write',
      })
      .expect(502);
    expect(res.body).toMatchObject({ error: { code: 'WOO_HANDSHAKE_FAILED' } });
    expect(await db.wooConnection.count({ where: { shopId: s.shopId } })).toBe(0);
    await woo.close();
  });
});

describe('full sync', () => {
  it('maps products through the category map, prices to rial, measurements and images', async () => {
    const woo = await startFakeWoo({ image: BIG });
    woo.products.set(
      101,
      shirt(101, {
        images: [
          { id: 1011, src: `${woo.url}/img/a.jpg` },
          { id: 1012, src: 'https://elsewhere.example/x.jpg' },
        ],
      }),
    );
    woo.products.set(102, {
      ...shirt(102, { type: 'variable', regular_price: '' }),
      attributes: [
        { id: 1, name: 'رنگ', options: ['مشکی', 'سفید'], variation: true },
        { id: 2, name: 'سایز', options: ['M', 'L'], variation: true },
      ],
    });
    woo.variations.set(102, [
      {
        id: 1021,
        regular_price: '990000',
        sale_price: '890000',
        attributes: [
          { id: 1, name: 'رنگ', option: 'مشکی' },
          { id: 2, name: 'سایز', option: 'M' },
        ],
        meta_data: [{ key: 'fai_measurements', value: JSON.stringify(MEASURE) }],
      },
      {
        id: 1022,
        regular_price: '990000',
        stock_status: 'outofstock',
        attributes: [
          { id: 1, name: 'رنگ', option: 'سفید' },
          { id: 2, name: 'سایز', option: 'L' },
        ],
        meta_data: [{ key: 'fai_measurements', value: { length: 999 } }],
      },
    ]);
    woo.products.set(103, shirt(103, { categories: [{ id: 99, name: 'ناشناخته' }] }));
    woo.products.set(104, shirt(104, { regular_price: '', price: '' }));
    const l = await connect('woo-sync', 0, woo);
    // Before the mapping nothing is imported (Q196: never guess a category).
    expect(await db.product.count({ where: { shopId: l.seller.shopId } })).toBe(0);
    await mapShirts(l);
    const run = await fullSync(l);
    expect(run).toMatchObject({ status: 'OK', error: null });
    expect(run?.counts).toMatchObject({
      seen: 4,
      created: 2,
      unmapped: 1,
      skippedInvalid: 1,
      imagesImported: 1,
      imagesFailed: 1,
    });

    const simple = await db.product.findFirstOrThrow({
      where: { shopId: l.seller.shopId, externalId: '101' },
      include: { variants: true },
    });
    expect(simple).toMatchObject({
      source: 'WOOCOMMERCE',
      categoryId: 'top.shirt',
      title: 'پیراهن 101',
    });
    expect(simple.variants[0]?.priceRial).toBe(12_500_000n);
    const variable = await db.product.findFirstOrThrow({
      where: { shopId: l.seller.shopId, externalId: '102' },
      include: { variants: { orderBy: { size: 'asc' } } },
    });
    expect(
      variable.variants.map((v) => [
        v.colorName,
        v.size,
        v.priceRial,
        v.compareAtRial,
        v.isAvailable,
      ]),
    ).toEqual([
      ['سفید', 'L', 9_900_000n, null, false],
      ['مشکی', 'M', 8_900_000n, 9_900_000n, true],
    ]);
    const measures = await db.garmentMeasurement.findMany({ where: { productId: variable.id } });
    expect(measures.map((m) => [m.size, m.key, m.source]).sort()).toEqual(
      Object.keys(MEASURE)
        .map((k) => ['M', k, 'MERCHANT_DECLARED'])
        .sort(),
    );
    const media = await db.media.findMany({ where: { productId: simple.id } });
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ externalId: '1011', kind: 'ORIGINAL', aiGenerated: false });
    await drainWorker(dbUrl(), s3());
    expect(
      (await db.media.findUniqueOrThrow({ where: { id: media[0]?.id ?? '' } })).status,
    ).not.toBe('PENDING');

    // A second sync does not import the same image again and skips unchanged products.
    const second = await fullSync(l);
    expect(second?.counts).toMatchObject({ created: 0, imagesImported: 0 });
    expect(await db.media.count({ where: { productId: simple.id } })).toBe(1);

    // Deleted in WooCommerce → soft delete (ARCHIVED), never a hard delete.
    woo.products.delete(103);
    woo.products.delete(101);
    const third = await fullSync(l);
    expect(third?.counts.archived).toBe(1);
    expect((await db.product.findUniqueOrThrow({ where: { id: simple.id } })).status).toBe(
      'ARCHIVED',
    );
    await woo.close();
  });

  it('respects 429 Retry-After and records a failed run with its code', async () => {
    const woo = await startFakeWoo();
    woo.products.set(201, shirt(201, { images: [] }));
    const l = await connect('woo-ratelimit', 0, woo);
    await mapShirts(l);
    woo.rateLimitNext = 2;
    expect(await fullSync(l)).toMatchObject({ status: 'OK' });
    woo.failWith = 500;
    const failed = await fullSync(l);
    expect(failed).toMatchObject({ status: 'FAILED', error: 'WOO_HTTP_ERROR' });
    expect(
      await db.analyticsEvent.count({
        where: { shopId: l.seller.shopId, name: 'woo.sync_failed' },
      }),
    ).toBeGreaterThan(0);
    // A failed listing never archives anything.
    expect(await db.product.count({ where: { shopId: l.seller.shopId, status: 'ARCHIVED' } })).toBe(
      0,
    );
    await woo.close();
  });

  it('refuses a store currency that is not IRT or IRR', async () => {
    const woo = await startFakeWoo({ currency: 'USD' });
    const l = await connect('woo-usd', 0, woo);
    const runs = await db.syncRun.findMany({ where: { shopId: l.seller.shopId } });
    expect(runs[0]).toMatchObject({ status: 'FAILED', error: 'CURRENCY_UNSUPPORTED' });
    await woo.close();
  });

  it('IRR prices are taken as they are', async () => {
    const woo = await startFakeWoo({ currency: 'IRR' });
    woo.products.set(301, shirt(301, { regular_price: '12500000', images: [] }));
    const l = await connect('woo-irr', 0, woo);
    await mapShirts(l);
    await fullSync(l);
    const v = await db.variant.findFirstOrThrow({ where: { shopId: l.seller.shopId } });
    expect(v.priceRial).toBe(12_500_000n);
    await woo.close();
  });

  it('a lock without a running run: young → refused (no second run), stale → taken over', async () => {
    const woo = await startFakeWoo();
    const l = await connect('woo-lock', 0, woo);
    const redis = t.app.get(RedisService).client;
    const lock = `woo:sync:${l.connectionId}`;
    const before = await db.syncRun.count({ where: { shopId: l.seller.shopId } });
    await redis.set(lock, String(Date.now()), 'EX', 7200);
    const busy = await http()
      .post(`/v1/shops/${l.seller.shopId}/integrations/woocommerce/sync`)
      .set(bearer(l.seller.token))
      .expect(409);
    expect((busy.body as { error: { code: string } }).error.code).toBe('WOO_SYNC_RUNNING');
    expect(await db.syncRun.count({ where: { shopId: l.seller.shopId } })).toBe(before);
    await redis.set(lock, String(Date.now() - 5 * 60_000), 'EX', 7200);
    expect(await fullSync(l)).toMatchObject({ status: 'OK' });
    expect(await db.syncRun.count({ where: { shopId: l.seller.shopId } })).toBe(before + 1);
    expect(await redis.get(lock)).toBeNull();
    await woo.close();
  });

  it('a run whose process died (lock no longer refreshed) is closed as INTERRUPTED and replaced', async () => {
    const woo = await startFakeWoo();
    const l = await connect('woo-dead', 0, woo);
    const redis = t.app.get(RedisService).client;
    const lock = `woo:sync:${l.connectionId}`;
    const dead = await db.syncRun.create({
      data: {
        shopId: l.seller.shopId,
        connectionId: l.connectionId,
        type: 'FULL',
        status: 'RUNNING',
        counts: {},
      },
    });
    // A live holder keeps its lock fresh: the running run is returned, nothing new starts.
    await redis.set(lock, String(Date.now()), 'EX', 7200);
    const live = await http()
      .post(`/v1/shops/${l.seller.shopId}/integrations/woocommerce/sync`)
      .set(bearer(l.seller.token))
      .expect(200);
    expect((live.body as { id: string }).id).toBe(dead.id);
    // The holder stopped refreshing it (restart during the sync): the run is closed, a new one runs.
    await redis.set(lock, String(Date.now() - 5 * 60_000), 'EX', 7200);
    expect(await fullSync(l)).toMatchObject({ status: 'OK' });
    expect(await db.syncRun.findUniqueOrThrow({ where: { id: dead.id } })).toMatchObject({
      status: 'FAILED',
      error: 'INTERRUPTED',
    });
    // With the lock gone (expired), reading the run list closes an old RUNNING run, so the
    // panel does not keep its sync button disabled behind a dead run.
    const orphan = await db.syncRun.create({
      data: {
        shopId: l.seller.shopId,
        connectionId: l.connectionId,
        type: 'FULL',
        status: 'RUNNING',
        counts: {},
      },
    });
    const list = await http()
      .get(`/v1/shops/${l.seller.shopId}/integrations/woocommerce/sync-runs`)
      .set(bearer(l.seller.token))
      .expect(200);
    expect((list.body as { id: string; status: string }[])[0]).toMatchObject({
      id: orphan.id,
      status: 'FAILED',
    });
    expect(await db.syncRun.findUniqueOrThrow({ where: { id: orphan.id } })).toMatchObject({
      error: 'INTERRUPTED',
    });
    await woo.close();
  });
});

describe('webhook (Q195)', () => {
  it('a price change arrives through the signed webhook; a duplicate and a stale event are ignored', async () => {
    const woo = await startFakeWoo();
    woo.products.set(401, shirt(401, { images: [] }));
    const l = await connect('woo-hook', 0, woo);
    await mapShirts(l);
    await fullSync(l);
    const started = Date.now();
    const p = woo.products.get(401);
    if (!p) throw new Error('no product');
    p.regular_price = '1500000';
    p.date_modified_gmt = '2026-12-02T10:00:00';
    const body = {
      topic: 'product.updated',
      resourceId: '401',
      dateModified: '2026-12-02T10:00:00Z',
    };
    const hook = '/v1/integrations/woocommerce/webhook';
    const first = await signed(l, 'POST', hook, body, { delivery: 'del-1' }).expect(200);
    expect(first.body).toEqual({ status: 'PROCESSED' });
    expect(Date.now() - started).toBeLessThan(120_000);
    const v = await db.variant.findFirstOrThrow({ where: { shopId: l.seller.shopId } });
    expect(v.priceRial).toBe(15_000_000n);
    expect((await signed(l, 'POST', hook, body, { delivery: 'del-1' }).expect(200)).body).toEqual({
      status: 'DUPLICATE',
    });
    const old = { ...body, dateModified: '2026-12-01T09:00:00Z' };
    expect((await signed(l, 'POST', hook, old, { delivery: 'del-2' }).expect(200)).body).toEqual({
      status: 'SKIPPED_STALE',
    });
    // Deleted → ARCHIVED.
    const del = { topic: 'product.deleted', resourceId: '401', dateModified: null };
    expect((await signed(l, 'POST', hook, del, { delivery: 'del-3' }).expect(200)).body).toEqual({
      status: 'PROCESSED',
    });
    expect((await db.product.findFirstOrThrow({ where: { shopId: l.seller.shopId } })).status).toBe(
      'ARCHIVED',
    );
    // A failure answers 502 so the plugin retries; the retry of a FAILED delivery is processed.
    woo.failWith = 500;
    const upd = {
      topic: 'product.updated',
      resourceId: '401',
      dateModified: '2026-12-03T10:00:00Z',
    };
    await signed(l, 'POST', hook, upd, { delivery: 'del-4' }).expect(502);
    woo.failWith = null;
    p.date_modified_gmt = '2026-12-03T10:00:00';
    expect((await signed(l, 'POST', hook, upd, { delivery: 'del-4' }).expect(200)).body).toEqual({
      status: 'PROCESSED',
    });
    await woo.close();
  });
});

describe('plugin API and photoshoot push', () => {
  it('status, category suggestions, signed-only access and replay refusal', async () => {
    const l = await connect('woo-plugin', 120);
    const st = await signed(l, 'GET', '/v1/integrations/woocommerce/plugin/status').expect(200);
    expect(st.body).toMatchObject({
      balance: 150,
      costs: { shot: 10, pack: 20 },
      connection: { status: 'ACTIVE' },
    });
    const sug = await signed(l, 'POST', '/v1/integrations/woocommerce/plugin/categories/suggest', {
      categories: [
        { id: '15', name: 'پیراهن' },
        { id: '16', name: 'xyz' },
      ],
    }).expect(200);
    const suggestions = (
      sug.body as { suggestions: { wooCategoryId: string; categoryId: string | null }[] }
    ).suggestions;
    expect(suggestions.find((s) => s.wooCategoryId === '16')?.categoryId).toBeNull();
    expect(suggestions.find((s) => s.wooCategoryId === '15')?.categoryId).toBeTruthy();
    // A non-leaf category cannot be mapped.
    await signed(l, 'PUT', '/v1/integrations/woocommerce/plugin/categories', {
      maps: [{ wooCategoryId: '15', wooName: 'x', categoryId: 'top' }],
    }).expect(400);
    // Unsigned, wrongly signed and replayed calls are refused.
    await http().get('/v1/integrations/woocommerce/plugin/status').expect(401);
    await signed(
      { ...l, secret: 'f'.repeat(64) },
      'GET',
      '/v1/integrations/woocommerce/plugin/status',
    ).expect(401);
    await signed(l, 'GET', '/v1/integrations/woocommerce/plugin/status', undefined, {
      delivery: 'r-1',
    }).expect(200);
    await signed(l, 'GET', '/v1/integrations/woocommerce/plugin/status', undefined, {
      delivery: 'r-1',
    }).expect(401);
    // After disconnect the secret no longer works.
    await http()
      .delete(`/v1/shops/${l.seller.shopId}/integrations/woocommerce`)
      .set(bearer(l.seller.token))
      .expect(200);
    await signed(l, 'GET', '/v1/integrations/woocommerce/plugin/status').expect(401);
    await l.woo.close();
  });

  it('size charts: the platform parses the plugin file, and the table comes back by sync (ADR 0076)', async () => {
    const woo = await startFakeWoo();
    const l = await connect('woo-chart', 0, woo);
    const _ = null;
    const file = buildXlsx([
      {
        name: 'Sheet1',
        grid: [
          ['کد کار: D580', _, 'نوع کار بالا تنه: بلوز زنانه (REGULAR)', _, _],
          ['سایز', 'A', 'B', 'C', _],
          [_, 'دور سینه', 'قد کار', 'عرض سر شانه', _],
          ['M', 88, 51, 36, _],
          ['L', 96, 54, 38, _],
        ],
      },
    ]);
    const parsePath = '/v1/integrations/woocommerce/plugin/size-charts/parse';
    const res = await signedFile(l, parsePath, file).expect(200);
    const body = res.body as {
      charts: {
        code: string;
        table: { part: string };
        flat: { size: string; key: string; valueCm: number }[];
      }[];
      issues: unknown[];
    };
    expect(body.issues).toEqual([]);
    expect(body.charts).toHaveLength(1);
    expect(body.charts[0]).toMatchObject({ code: 'D580', table: { part: 'TOP' } });
    expect(body.charts[0]?.flat).toContainEqual({ size: 'M', key: 'chest_flat', valueCm: 44 });
    // The signature covers the file bytes: a changed file is refused; so is no signature.
    const timestamp = String(Math.floor(Date.now() / 1000));
    const delivery = randomUUID();
    const signature = sign(l.secret, {
      timestamp,
      method: 'POST',
      path: parsePath,
      delivery,
      body: file,
    });
    await http()
      .post(parsePath)
      .set(WOO_HEADERS.connection, l.connectionId)
      .set(WOO_HEADERS.timestamp, timestamp)
      .set(WOO_HEADERS.delivery, delivery)
      .set(WOO_HEADERS.signature, signature)
      .set('content-type', 'application/octet-stream')
      .send(Buffer.concat([file, Buffer.from([0])]))
      .expect(401);
    await http()
      .post(parsePath)
      .set('content-type', 'application/octet-stream')
      .send(file)
      .expect(401);

    // The plugin writes the table as product meta; the sync stores it on the platform product.
    const chart = {
      tables: [body.charts[0]?.table],
      code: 'D580',
      updatedAt: '2026-12-20T10:00:00.000Z',
    };
    woo.products.set(601, {
      ...shirt(601, { name: 'بلوز زنانه D580' }),
      attributes: [{ id: 2, name: 'سایز', options: ['M'] }],
      meta_data: [
        { key: 'fai_size_chart', value: JSON.stringify(chart) },
        { key: 'fai_measurements', value: { chest_flat: 44, length: 51 } },
      ],
    });
    // Junk in the meta is ignored, never stored.
    woo.products.set(602, {
      ...shirt(602),
      attributes: [{ id: 2, name: 'سایز', options: ['M'] }],
      meta_data: [{ key: 'fai_size_chart', value: '{"tables":"x"}' }],
    });
    await mapShirts(l);
    expect((await fullSync(l))?.status).toBe('OK');
    const synced = await db.product.findFirstOrThrow({
      where: { shopId: l.seller.shopId, externalId: '601' },
    });
    expect(synced.sizeChart).toMatchObject({
      code: 'D580',
      tables: [{ part: 'TOP', fit: 'REGULAR' }],
    });
    const junk = await db.product.findFirstOrThrow({
      where: { shopId: l.seller.shopId, externalId: '602' },
    });
    expect(junk.sizeChart).toBeNull();
    await woo.close();
  });

  it('photoshoot from the product page, approved images pushed to the gallery, originals kept', async () => {
    const woo = await startFakeWoo({ image: BIG });
    woo.products.set(501, {
      ...shirt(501, { images: [{ id: 5011, src: `${woo.url}/img/front.jpg` }] }),
      sku: 'SH-501',
      attributes: [{ id: 2, name: 'سایز', options: ['M'] }],
      meta_data: [{ key: 'fai_measurements', value: MEASURE }],
    });
    const l = await connect('woo-shoot', 500, woo);
    await mapShirts(l);
    await fullSync(l);
    const product = await db.product.findFirstOrThrow({
      where: { shopId: l.seller.shopId, externalId: '501' },
    });
    const shoot = (photos: { role: string; attachmentId: string }[], key: string) =>
      signed(
        l,
        'POST',
        '/v1/integrations/woocommerce/plugin/photoshoot',
        {
          productId: '501',
          photos,
          spec: { knitType: 'PLAIN', thickness: 'MEDIUM', modelWearsSize: 'M' },
          identityPackId: pack.id,
          shotTypes: ['FRONT_FULL'],
        },
        { headers: { 'idempotency-key': key } },
      );
    // Not processed by the worker yet → the image is not usable.
    let pack = { id: 'none' } as IdentityPackView;
    expect((await shoot([{ role: 'FRONT', attachmentId: '5011' }], 'k0')).body).toMatchObject({
      error: { code: 'WOO_IMAGE_INVALID' },
    });
    await drainWorker(dbUrl(), s3());
    pack = await lockedPack(l.seller);
    expect((await shoot([{ role: 'FRONT', attachmentId: '9999' }], 'k1')).body).toMatchObject({
      error: { code: 'WOO_IMAGE_INVALID' },
    });
    const created = await shoot([{ role: 'FRONT', attachmentId: '5011' }], 'k2').expect(200);
    const { batchId, reviewUrl } = created.body as { batchId: string; reviewUrl: string };
    expect(reviewUrl).toContain(`/dashboard/photoshoot/batches/${batchId}`);
    // Same idempotency key → same batch.
    expect(
      (await shoot([{ role: 'FRONT', attachmentId: '5011' }], 'k2').expect(200)).body,
    ).toMatchObject({ batchId });
    await drainWorker(dbUrl(), s3());
    const batch = await until(
      'shots done',
      async () =>
        (
          await signed(
            l,
            'GET',
            `/v1/integrations/woocommerce/plugin/photoshoot/${batchId}`,
          ).expect(200)
        ).body as BatchView,
      (b) =>
        b.rows[0]?.shots.every((c) => c.status === 'SUCCEEDED' || c.status === 'NEEDS_REVIEW') ??
        false,
    );
    const cell = batch.rows[0]?.shots[0];
    const img = cell?.images[0];
    if (!cell || !img) throw new Error('no shot');
    const pub = await signed(
      l,
      'POST',
      `/v1/integrations/woocommerce/plugin/photoshoot/${batchId}/publish`,
      {
        approve: [{ jobId: cell.jobId, mediaIds: [img.mediaId] }],
        featuredShot: 'FRONT_FULL',
      },
    ).expect(200);
    expect(pub.body).toEqual({ published: 1, zipUrl: null });
    const wooProduct = woo.products.get(501);
    expect(woo.pushed.get(501)).toHaveLength(1);
    // New image first (featured), the original kept after it.
    expect(wooProduct?.images?.map((i) => i.id).slice(1)).toEqual([5011]);
    const pushed = await db.media.findUniqueOrThrow({ where: { id: img.mediaId } });
    expect(pushed).toMatchObject({
      status: 'PUBLISHED',
      aiGenerated: true,
      externalId: String(wooProduct?.images?.[0]?.id),
    });
    expect((await db.photoshootBatch.findUniqueOrThrow({ where: { id: batchId } })).status).toBe(
      'DONE',
    );
    // The next sync does not import the pushed image back.
    const before = await db.media.count({ where: { productId: product.id } });
    const again = await fullSync(l);
    expect(again?.counts.imagesImported).toBe(0);
    expect(await db.media.count({ where: { productId: product.id } })).toBe(before);
    // Nothing left to publish.
    await signed(l, 'POST', `/v1/integrations/woocommerce/plugin/photoshoot/${batchId}/publish`, {
      approve: [],
    }).expect(409);
    await woo.close();
  }, 180_000);
});

describe('studio image → WooCommerce gallery (ADR 0079)', () => {
  it('an approved image joins the gallery once, after the originals; the next sync keeps it out', async () => {
    const woo = await startFakeWoo({ image: BIG });
    woo.products.set(511, {
      ...shirt(511, { images: [{ id: 5111, src: `${woo.url}/img/front.jpg` }] }),
      attributes: [{ id: 2, name: 'سایز', options: ['M'] }],
      meta_data: [{ key: 'fai_measurements', value: MEASURE }],
    });
    const l = await connect('woo-studio', 500, woo);
    await mapShirts(l);
    await fullSync(l);
    await drainWorker(dbUrl(), s3());
    const product = await db.product.findFirstOrThrow({
      where: { shopId: l.seller.shopId, externalId: '511' },
    });
    const base = `/v1/shops/${l.seller.shopId}/studio/jobs`;
    const job = (
      await http()
        .post(base)
        .set(bearer(l.seller.token))
        .send({ tool: 'DRESS', productId: product.id, personaId: 'public-persona-m7' })
        .expect(201)
    ).body as StudioJobView;
    await drainWorker(dbUrl(), s3());
    await until(
      'studio output',
      async () =>
        (await http().get(`${base}/${job.id}`).set(bearer(l.seller.token)).expect(200))
          .body as StudioJobView,
      (v) => v.output !== null,
    );
    const publish = (key: string) =>
      http()
        .post(`${base}/${job.id}/publish-woo`)
        .set(bearer(l.seller.token))
        .set('Idempotency-Key', key)
        .send({});
    // Only an approved image goes to the shop's site.
    expect((await publish('w0').expect(409)).body).toMatchObject({
      error: { code: 'STUDIO_NOT_APPROVED' },
    });
    await http()
      .post(`${base}/${job.id}/approve`)
      .set(bearer(l.seller.token))
      .send({})
      .expect(200);
    const done = (await publish('w1').expect(200)).body as StudioJobView;
    expect(woo.pushed.get(511)).toHaveLength(1);
    const images = woo.products.get(511)?.images ?? [];
    // The original first, untouched; the new image after it.
    expect(images.map((i) => i.id)[0]).toBe(5111);
    expect(images).toHaveLength(2);
    expect(done.wooImageId).toBe(String(images[1]?.id));
    // A repeat, with another key too, sends nothing again.
    await publish('w2').expect(200);
    expect(woo.pushed.get(511)).toHaveLength(1);
    // The next sync does not import the pushed image back into the product.
    const before = await db.media.count({ where: { productId: product.id } });
    expect((await fullSync(l))?.counts.imagesImported).toBe(0);
    expect(await db.media.count({ where: { productId: product.id } })).toBe(before);
    await woo.close();
  }, 180_000);
});

describe('health (docs/04)', () => {
  it('three failed checks in a row → ERROR and one notice; a success recovers', async () => {
    const woo = await startFakeWoo();
    const l = await connect('woo-health', 0, woo);
    const conns = t.app.get(WooConnectionService);
    woo.failWith = 503;
    for (let i = 0; i < 4; i++) expect(await conns.checkHealth(l.seller.shopId)).toBe(false);
    const row = await db.wooConnection.findUniqueOrThrow({ where: { shopId: l.seller.shopId } });
    expect(row).toMatchObject({ status: 'ERROR', healthFailures: 4 });
    expect(
      await db.notification.count({
        where: { userId: l.seller.userId, kind: 'WOO_CONNECTION_ERROR' },
      }),
    ).toBe(1);
    woo.failWith = null;
    expect(await conns.checkHealth(l.seller.shopId)).toBe(true);
    expect(
      await db.wooConnection.findUniqueOrThrow({ where: { shopId: l.seller.shopId } }),
    ).toMatchObject({
      status: 'ACTIVE',
      healthFailures: 0,
    });
    await woo.close();
  });
});

describe('5000 products (M1.10 acceptance: < 30 minutes)', () => {
  it(
    'a full sync of 5000 products finishes well inside the budget',
    async () => {
      const woo = await startFakeWoo();
      for (let i = 1; i <= 5000; i++)
        woo.products.set(10_000 + i, shirt(10_000 + i, { images: [] }));
      const l = await connect('woo-5000', 0, woo);
      await mapShirts(l);
      const start = Date.now();
      const run = await fullSync(l);
      const ms = Date.now() - start;
      expect(run).toMatchObject({ status: 'OK' });
      expect(run?.counts.created).toBe(5000);
      // Locally this is a few minutes; the acceptance budget is 30 minutes against a real site.
      expect(ms).toBeLessThan(30 * 60_000);
      // eslint-disable-next-line no-console -- the measured time is the acceptance number
      console.info(`woo 5000-product sync: ${Math.round(ms / 1000)} s`);
      await woo.close();
    },
    30 * 60_000,
  );
});

async function lockedPack(s: Seller): Promise<IdentityPackView> {
  const created = await http()
    .post(`/v1/shops/${s.shopId}/identity-packs`)
    .set(bearer(s.token))
    .send({
      kind: 'SYNTHETIC',
      name: 'مدل برند',
      description: {
        gender: 'MALE',
        ageBand: '26_35',
        heightCm: 180,
        bodyShape: 'AVERAGE',
        skinTone: 'MEDIUM',
        hair: 'SHORT',
      },
    })
    .expect(201);
  const pack = created.body as IdentityPackView;
  await drainWorker(dbUrl(), s3());
  await until(
    'pack ready',
    async () =>
      (
        (await http().get(`/v1/shops/${s.shopId}/identity-packs`).set(bearer(s.token)).expect(200))
          .body as IdentityPackView[]
      ).find((p) => p.id === pack.id),
    (p) => p?.status === 'READY',
  );
  return (
    await http()
      .patch(`/v1/shops/${s.shopId}/identity-packs/${pack.id}`)
      .set(bearer(s.token))
      .send({ lock: true })
      .expect(200)
  ).body as IdentityPackView;
}

describe('M3.3 sales and return events from the plugin (ADR 0031)', () => {
  it('skipped without consent; with it, applied once per line; unknown products skipped', async () => {
    const l = await connect('woo-returns');
    const product = await db.product.create({
      data: {
        shopId: l.seller.shopId,
        title: 'شلوار جین زنانه',
        categoryId: 'bottom.jeans',
        gender: 'FEMALE',
        status: 'ACTIVE',
        source: 'WOOCOMMERCE',
        externalId: '501',
      },
    });
    const path = '/v1/integrations/woocommerce/plugin/sales-events';
    const events = {
      events: [
        { kind: 'SALE', lineId: '9001', wooProductId: '501', size: '38', quantity: 2 },
        {
          kind: 'RETURN',
          lineId: '9001',
          wooProductId: '501',
          size: '38',
          quantity: 1,
          reason: 'SMALL',
        },
        { kind: 'SALE', lineId: '9002', wooProductId: '999', size: null, quantity: 1 },
      ],
    };
    expect((await signed(l, 'POST', path, events).expect(200)).body).toEqual({
      accepted: 0,
      skipped: 3,
    });
    expect(await db.saleEvent.count({ where: { shopId: l.seller.shopId } })).toBe(0);

    await http()
      .patch(`/v1/shops/${l.seller.shopId}`)
      .set(bearer(l.seller.token))
      .send({ returnsConsent: true })
      .expect(200);
    expect((await signed(l, 'POST', path, events).expect(200)).body).toEqual({
      accepted: 2,
      skipped: 1,
    });
    // The plugin retries: nothing doubles.
    await signed(l, 'POST', path, events).expect(200);
    expect(await db.saleEvent.count({ where: { shopId: l.seller.shopId } })).toBe(1);
    const r = await db.returnEvent.findMany({ where: { shopId: l.seller.shopId } });
    expect(r).toEqual([
      expect.objectContaining({
        productId: product.id,
        size: '38',
        reason: 'SMALL',
        source: 'WOOCOMMERCE',
        externalLineId: '9001',
      }),
    ]);
    // Unsigned: refused.
    await http().post(path).send(events).expect(401);
  }, 120_000);
});
