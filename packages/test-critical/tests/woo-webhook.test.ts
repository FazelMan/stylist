// Critical test — M1.10 acceptance and docs/04 (Webhook): an unsigned, wrongly signed or replayed
// delivery changes nothing; a duplicate delivery is applied once; an event older than what we
// stored is dropped; one shop's secret never reaches another shop's products. Real API, real
// Postgres, a fake WooCommerce site on 127.0.0.1.
import { randomUUID } from 'node:crypto';
import {
  type FakeWoo,
  type TestApi,
  signWooRequest,
  startFakeWoo,
  startTestApi,
} from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

const HOOK = '/v1/integrations/woocommerce/webhook';

let api: TestApi;
let db: PrismaClient;
let woo: FakeWoo;
let otherWoo: FakeWoo;

interface Shop {
  shopId: string;
  connectionId: string;
  secret: string;
}
let a: Shop;
let b: Shop;

async function shop(phone: string, slug: string, site: FakeWoo): Promise<Shop> {
  const { token } = await api.login(phone);
  const res = await fetch(`${api.baseUrl}/v1/shops`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: `فروشگاه ${slug}`, slug }),
  });
  expect(res.status).toBe(201);
  const shopId = ((await res.json()) as { id: string }).id;
  const conn = await api.wooConnect(shopId, { url: site.url, key: site.key, secret: site.secret });
  await db.wooCategoryMap.create({
    data: {
      shopId,
      connectionId: conn.connectionId,
      wooCategoryId: '15',
      wooName: 'تست',
      categoryId: 'crit.woo.top',
    },
  });
  return { shopId, ...conn };
}

async function deliver(
  s: Pick<Shop, 'connectionId' | 'secret'>,
  body: unknown,
  opts: { delivery?: string; timestamp?: number; signature?: string; rawBody?: string } = {},
): Promise<{ status: number; json: unknown }> {
  const raw = opts.rawBody ?? JSON.stringify(body);
  const timestamp = String(opts.timestamp ?? Math.floor(Date.now() / 1000));
  const delivery = opts.delivery ?? randomUUID();
  const signature =
    opts.signature ??
    signWooRequest(s.secret, {
      timestamp,
      method: 'POST',
      path: HOOK,
      delivery,
      body: Buffer.from(JSON.stringify(body)),
    });
  const res = await fetch(`${api.baseUrl}${HOOK}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-fai-connection': s.connectionId,
      'x-fai-timestamp': timestamp,
      'x-fai-delivery': delivery,
      'x-fai-signature': signature,
    },
    body: raw,
  });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null };
}

const product = (id: number, price: string, modified: string) => ({
  id,
  name: `پیراهن ${String(id)}`,
  regular_price: price,
  categories: [{ id: 15, name: 'تست' }],
  date_modified_gmt: modified,
});

const updated = (id: number, modified: string) => ({
  topic: 'product.updated',
  resourceId: String(id),
  dateModified: `${modified}Z`,
});

const priceOf = async (shopId: string, externalId: string) =>
  (
    await db.variant.findFirstOrThrow({
      where: { shopId, product: { externalId, source: 'WOOCOMMERCE' } },
    })
  ).priceRial;

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  await db.category.upsert({
    where: { id: 'crit.woo.top' },
    update: {},
    create: {
      id: 'crit.woo.top',
      nameFa: 'بالاتنه ووکامرس آزمایشی',
      garmentKind: 'TOP',
      consumerTryOnAllowed: true,
      measurementKeys: ['length', 'chest_flat'],
    },
  });
  woo = await startFakeWoo();
  otherWoo = await startFakeWoo();
  a = await shop('+989350000951', 'crit-woo-a', woo);
  b = await shop('+989350000952', 'crit-woo-b', otherWoo);
  woo.products.set(42, product(42, '1000000', '2026-12-01T10:00:00'));
  otherWoo.products.set(42, product(42, '7000000', '2026-12-01T10:00:00'));
  expect((await deliver(a, updated(42, '2026-12-01T10:00:00'))).json).toEqual({
    status: 'PROCESSED',
  });
  expect((await deliver(b, updated(42, '2026-12-01T10:00:00'))).json).toEqual({
    status: 'PROCESSED',
  });
});

afterAll(async () => {
  await woo.close();
  await otherWoo.close();
  await db.$disconnect();
  await api.close();
});

describe('webhook signature', () => {
  it('no signature, a wrong one, or a tampered body → 401 and nothing recorded', async () => {
    woo.products.set(42, product(42, '2000000', '2026-12-02T10:00:00'));
    const before = await db.webhookEvent.count({ where: { shopId: a.shopId } });
    const body = updated(42, '2026-12-02T10:00:00');
    expect((await deliver(a, body, { signature: '' })).status).toBe(401);
    expect((await deliver(a, body, { signature: 'a'.repeat(64) })).status).toBe(401);
    expect((await deliver({ ...a, secret: 'not-the-secret' }, body)).status).toBe(401);
    expect(
      (await deliver(a, body, { rawBody: JSON.stringify({ ...body, resourceId: '43' }) })).status,
    ).toBe(401);
    expect((await deliver({ ...a, connectionId: 'c'.repeat(25) }, body)).status).toBe(401);
    expect(await db.webhookEvent.count({ where: { shopId: a.shopId } })).toBe(before);
    expect(await priceOf(a.shopId, '42')).toBe(10_000_000n);
  });

  it('a timestamp more than 5 minutes old (or ahead) → 401', async () => {
    const body = updated(42, '2026-12-02T10:00:00');
    const now = Math.floor(Date.now() / 1000);
    expect((await deliver(a, body, { timestamp: now - 301 })).status).toBe(401);
    expect((await deliver(a, body, { timestamp: now + 301 })).status).toBe(401);
    expect(await priceOf(a.shopId, '42')).toBe(10_000_000n);
  });
});

describe('webhook idempotency and order', () => {
  it('the same delivery id is applied once', async () => {
    woo.products.set(42, product(42, '2000000', '2026-12-02T10:00:00'));
    const body = updated(42, '2026-12-02T10:00:00');
    expect((await deliver(a, body, { delivery: 'crit-dup-1' })).json).toEqual({
      status: 'PROCESSED',
    });
    expect(await priceOf(a.shopId, '42')).toBe(20_000_000n);
    // The site changes again, but a re-sent old delivery must not trigger another read.
    woo.products.set(42, product(42, '3000000', '2026-12-03T10:00:00'));
    const calls = woo.log.length;
    expect((await deliver(a, body, { delivery: 'crit-dup-1' })).json).toEqual({
      status: 'DUPLICATE',
    });
    expect(woo.log.length).toBe(calls);
    expect(await priceOf(a.shopId, '42')).toBe(20_000_000n);
    expect(
      await db.webhookEvent.count({ where: { shopId: a.shopId, deliveryId: 'crit-dup-1' } }),
    ).toBe(1);
  });

  it('an event older than (or as old as) the stored product is skipped', async () => {
    const calls = woo.log.length;
    const old = await deliver(a, updated(42, '2026-12-01T10:00:00'));
    expect(old.json).toEqual({ status: 'SKIPPED_STALE' });
    const same = await deliver(a, updated(42, '2026-12-02T10:00:00'));
    expect(same.json).toEqual({ status: 'SKIPPED_STALE' });
    expect(woo.log.length).toBe(calls);
    expect(await priceOf(a.shopId, '42')).toBe(20_000_000n);
  });
});

describe('webhook tenant isolation', () => {
  it("shop A's signed events never touch shop B's product with the same WooCommerce id", async () => {
    woo.products.set(42, product(42, '4000000', '2026-12-05T10:00:00'));
    expect((await deliver(a, updated(42, '2026-12-05T10:00:00'))).json).toEqual({
      status: 'PROCESSED',
    });
    expect(
      (await deliver(a, { topic: 'product.deleted', resourceId: '42', dateModified: null })).json,
    ).toEqual({
      status: 'PROCESSED',
    });
    expect(await priceOf(b.shopId, '42')).toBe(70_000_000n);
    const bProduct = await db.product.findFirstOrThrow({
      where: { shopId: b.shopId, externalId: '42' },
    });
    expect(bProduct.status).not.toBe('ARCHIVED');
    expect(await db.webhookEvent.count({ where: { shopId: b.shopId } })).toBe(1);
  });

  it("A's secret with B's connection id is refused", async () => {
    const res = await deliver(
      { connectionId: b.connectionId, secret: a.secret },
      updated(42, '2026-12-06T10:00:00'),
    );
    expect(res.status).toBe(401);
  });
});
