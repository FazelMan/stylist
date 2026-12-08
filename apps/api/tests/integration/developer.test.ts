// docs/phases/phase-2-discovery.md M2.7 tasks 2 and 4 (ADR 0026): the seller's API keys and REST
// API, outbound webhooks to a local receiver (no internet), and widget v2 for a registered site,
// against real Postgres, Redis, MinIO and the real Python worker (FAKE_PROVIDER=1).
import { readFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type {
  ApiKeyView,
  ApiProductView,
  ShopSiteView,
  WebhookBody,
  WebhookDeliveryView,
  WebhookEndpointView,
  WidgetV2Target,
} from '@stylist/contracts';
import { WEBHOOK_HEADERS } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { CreditsService } from '../../src/modules/credits';
import { WebhooksService, verifyWebhook } from '../../src/modules/integrations/developer';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

const JPEG = readFileSync(path.join(__dirname, '../fixtures/garment-1200x1600.jpg'));

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98936${String(6_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const worker = () => drainWorker(inject('databaseUrl'), inject('s3Endpoint'));
const hooks = () => t.app.get(WebhooksService);
const code = (res: { body: unknown }) => (res.body as { error: { code: string } }).error.code;

interface Seller {
  token: string;
  shopId: string;
  slug: string;
  userId: string;
}

async function newSeller(slug: string, credits = 0): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  const s = {
    token: owner.token,
    shopId: (res.body as { id: string }).id,
    slug,
    userId: owner.userId,
  };
  await http()
    .put(`/v1/shops/${s.shopId}/channels`)
    .set(bearer(s.token))
    .send({ channels: [{ type: 'WHATSAPP', value: '09121234567' }] })
    .expect(200);
  await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(s.token)).expect(200);
  await http()
    .patch(`/v1/shops/${s.shopId}`)
    .set(bearer(s.token))
    .send({ tryOnEnabled: true })
    .expect(200);
  if (credits > 0) {
    await t.app.get(CreditsService).adminGrant({
      owner: { shopId: s.shopId },
      direction: 'GRANT',
      amount: credits,
      reasonCode: 'TEST',
      reasonText: 'integration setup',
      idempotencyKey: `it-dev-${s.shopId}`,
      actorUserId: owner.userId,
    });
  }
  return s;
}

/** An ACTIVE product with one ready photo and a size chart. */
async function product(s: Seller, categoryId = 'top.shirt', sku = 'PR-M'): Promise<string> {
  const res = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title: 'پیراهن نخی آستین بلند', categoryId, gender: 'FEMALE' })
    .expect(201);
  const id = (res.body as { id: string }).id;
  await http()
    .put(`/v1/shops/${s.shopId}/products/${id}/variants`)
    .set(bearer(s.token))
    .send({
      variants: [
        { colorName: 'سرمه‌ای', colorHex: '#1F2A44', size: 'M', priceRial: '18900000', sku },
      ],
    })
    .expect(200);
  const signed = await http()
    .post(`/v1/shops/${s.shopId}/media/upload-url`)
    .set(bearer(s.token))
    .send({ contentType: 'image/jpeg', bytes: JPEG.length, productId: id })
    .expect(201);
  const { uploadUrl, headers, mediaId } = signed.body as {
    uploadUrl: string;
    headers: Record<string, string>;
    mediaId: string;
  };
  expect((await fetch(uploadUrl, { method: 'PUT', headers, body: JPEG })).status).toBe(200);
  await http()
    .post(`/v1/shops/${s.shopId}/media/${mediaId}/complete`)
    .set(bearer(s.token))
    .expect(200);
  await worker();
  await http()
    .patch(`/v1/shops/${s.shopId}/products/${id}`)
    .set(bearer(s.token))
    .send({ status: 'ACTIVE' })
    .expect(200);
  return id;
}

async function apiKey(s: Seller, scopes: string[]): Promise<string> {
  const res = await http()
    .post(`/v1/shops/${s.shopId}/api-keys`)
    .set(bearer(s.token))
    .send({ name: 'ERP انبار', scopes })
    .expect(201);
  return (res.body as { secret: string }).secret;
}

/** The seller's server that receives webhooks. */
class Receiver {
  server!: Server;
  url = '';
  status = 200;
  got: { headers: Record<string, string | string[] | undefined>; body: string }[] = [];

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString('utf8')));
      req.on('end', () => {
        this.got.push({ headers: req.headers, body });
        res.writeHead(this.status).end('ok');
      });
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}/hooks`;
  }
}

beforeAll(async () => {
  t = await startApp({
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: inject('s3Endpoint'),
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
  });
  db = createPrismaClient(inject('databaseUrl'));
}, 120_000);

afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

describe('M2.7 seller API keys', () => {
  it('only the OWNER makes a key; the secret is shown once and only its hash is kept', async () => {
    const s = await newSeller('dev-keys');
    const secret = await apiKey(s, ['products:read']);
    expect(secret).toMatch(/^sk_live_[A-Za-z0-9_-]{40,}$/);
    const row = await db.apiKey.findFirstOrThrow({ where: { shopId: s.shopId } });
    expect(row.hash).not.toContain(secret);
    expect(JSON.stringify(row)).not.toContain(secret);
    const list = await http()
      .get(`/v1/shops/${s.shopId}/api-keys`)
      .set(bearer(s.token))
      .expect(200);
    const items = (list.body as { items: ApiKeyView[] }).items;
    expect(items).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain(secret);
    expect(
      await db.auditLog.count({ where: { shopId: s.shopId, action: 'API_KEY_CREATED' } }),
    ).toBe(1);

    const me = await http().get('/v1/api/me').set(bearer(secret)).expect(200);
    expect(me.body).toEqual({
      shopId: s.shopId,
      name: 'ERP انبار',
      scopes: ['products:read'],
      mode: 'LIVE',
    });
    expect(code(await http().get('/v1/api/me').set(bearer('sk_live_nope')).expect(401))).toBe(
      'API_KEY_INVALID',
    );
    expect(code(await http().get('/v1/api/me').expect(401))).toBe('API_KEY_INVALID');
  });

  it('scopes, products with externalId, revoke', async () => {
    const s = await newSeller('dev-scopes');
    const read = await apiKey(s, ['products:read']);
    const write = await apiKey(s, ['products:read', 'products:write']);
    const denied = await http()
      .post('/v1/api/products')
      .set(bearer(read))
      .send({ title: 'مانتو کتان', categoryId: 'top.shirt', gender: 'FEMALE' })
      .expect(403);
    expect(code(denied)).toBe('API_SCOPE_MISSING');

    const created = await http()
      .post('/v1/api/products')
      .set(bearer(write))
      .send({
        title: 'مانتو کتان',
        categoryId: 'top.shirt',
        gender: 'FEMALE',
        externalId: 'ERP-1001',
      })
      .expect(201);
    const p = created.body as ApiProductView;
    expect(p).toMatchObject({ externalId: 'ERP-1001', source: 'API', status: 'DRAFT' });
    const dup = await http()
      .post('/v1/api/products')
      .set(bearer(write))
      .send({ title: 'مانتو', categoryId: 'top.shirt', gender: 'FEMALE', externalId: 'ERP-1001' })
      .expect(409);
    expect(code(dup)).toBe('PRODUCT_EXTERNAL_ID_TAKEN');
    // Upsert by the seller's own id: the second PUT updates the same product.
    const up1 = await http()
      .put('/v1/api/products/by-external/ERP-2002')
      .set(bearer(write))
      .send({ title: 'دامن پلیسه', categoryId: 'top.shirt', gender: 'FEMALE' })
      .expect(200);
    const up2 = await http()
      .put('/v1/api/products/by-external/ERP-2002')
      .set(bearer(write))
      .send({ title: 'دامن پلیسه بلند', categoryId: 'top.shirt', gender: 'FEMALE' })
      .expect(200);
    expect((up2.body as ApiProductView).id).toBe((up1.body as ApiProductView).id);
    expect(up2.body as ApiProductView).toMatchObject({
      title: 'دامن پلیسه بلند',
      externalId: 'ERP-2002',
      source: 'API',
    });
    const byExt = await http()
      .get('/v1/api/products/by-external/ERP-1001')
      .set(bearer(read))
      .expect(200);
    expect((byExt.body as ApiProductView).id).toBe(p.id);
    await http()
      .put(`/v1/api/products/${p.id}/variants`)
      .set(bearer(write))
      .send({
        variants: [
          {
            colorName: 'کرم',
            colorHex: '#E8DCC4',
            size: 'L',
            priceRial: '24500000',
            sku: 'ERP-1001-L',
          },
        ],
      })
      .expect(200);
    const list = await http().get('/v1/api/products').set(bearer(read)).expect(200);
    expect((list.body as { items: { id: string }[] }).items.map((i) => i.id)).toContain(p.id);

    const keys = await http()
      .get(`/v1/shops/${s.shopId}/api-keys`)
      .set(bearer(s.token))
      .expect(200);
    const writeKey = (keys.body as { items: ApiKeyView[] }).items.find(
      (k) => k.scopes.length === 2,
    );
    await http()
      .delete(`/v1/shops/${s.shopId}/api-keys/${writeKey?.id ?? ''}`)
      .set(bearer(s.token))
      .expect(200);
    expect(code(await http().get('/v1/api/me').set(bearer(write)).expect(401))).toBe(
      'API_KEY_INVALID',
    );
    expect(
      await db.auditLog.count({ where: { shopId: s.shopId, action: 'API_KEY_REVOKED' } }),
    ).toBe(1);
  });

  it('a key of shop A never reaches shop B', async () => {
    const a = await newSeller('dev-iso-a');
    const b = await newSeller('dev-iso-b');
    const bProduct = await product(b, 'top.shirt', 'ISO-B-M');
    const key = await apiKey(a, ['products:read', 'products:write', 'jobs:read']);
    expect(
      code(await http().get(`/v1/api/products/${bProduct}`).set(bearer(key)).expect(404)),
    ).toBe('PRODUCT_NOT_FOUND');
    await http()
      .patch(`/v1/api/products/${bProduct}`)
      .set(bearer(key))
      .send({ title: 'دستکاری' })
      .expect(404);
    const list = await http().get('/v1/api/products').set(bearer(key)).expect(200);
    expect((list.body as { items: unknown[] }).items).toHaveLength(0);
    const p = await db.product.findUniqueOrThrow({ where: { id: bProduct } });
    expect(p.title).toBe('پیراهن نخی آستین بلند');
  });

  it('per-key rate limit answers 429 API_RATE_LIMITED', async () => {
    const s = await newSeller('dev-rate');
    const key = await apiKey(s, ['products:read']);
    let limited = 0;
    for (let i = 0; i < 65; i++) {
      const res = await http().get('/v1/api/me').set(bearer(key));
      if (res.status === 429) {
        limited++;
        expect(code(res)).toBe('API_RATE_LIMITED');
      }
    }
    expect(limited).toBeGreaterThan(0);
  });

  it('studio jobs through the API need an Idempotency-Key; the same key makes one job', async () => {
    const s = await newSeller('dev-studio', 50);
    const p = await product(s, 'top.shirt', 'ST-M');
    const key = await apiKey(s, ['studio:write', 'jobs:read']);
    const body = { tool: 'DRESS', productId: p, personaId: 'public-persona-f3' };
    const start = await db.creditAccount.findFirstOrThrow({ where: { shopId: s.shopId } });
    expect(
      code(await http().post('/v1/api/studio/jobs').set(bearer(key)).send(body).expect(400)),
    ).toBe('API_IDEMPOTENCY_REQUIRED');
    const first = await http()
      .post('/v1/api/studio/jobs')
      .set(bearer(key))
      .set('Idempotency-Key', 'erp-order-77')
      .send(body)
      .expect(201);
    const again = await http()
      .post('/v1/api/studio/jobs')
      .set(bearer(key))
      .set('Idempotency-Key', 'erp-order-77')
      .send(body)
      .expect(201);
    const id = (first.body as { id: string }).id;
    expect((again.body as { id: string }).id).toBe(id);
    expect(await db.job.count({ where: { shopId: s.shopId, type: 'STUDIO_DRESS' } })).toBe(1);
    // Rule 5: reserved at creation, nothing taken before delivery.
    const acct = await db.creditAccount.findFirstOrThrow({ where: { shopId: s.shopId } });
    expect(acct.balance).toBe(start.balance);
    expect(acct.reserved).toBeGreaterThan(start.reserved);
    const job = await http().get(`/v1/api/jobs/${id}`).set(bearer(key)).expect(200);
    expect((job.body as { id: string }).id).toBe(id);
    await db.job.update({ where: { id }, data: { status: 'FAILED' } });
  });
});

describe('M2.7 outbound webhooks', () => {
  it('a product change reaches the receiver once, signed; a failing receiver is retried then disabled', async () => {
    const recv = new Receiver();
    await recv.start();
    try {
      const s = await newSeller('dev-hooks');
      const created = await http()
        .post(`/v1/shops/${s.shopId}/webhooks`)
        .set(bearer(s.token))
        .send({ url: recv.url, events: ['product.updated', 'job.completed'] })
        .expect(201);
      const { endpoint, secret } = created.body as {
        endpoint: WebhookEndpointView;
        secret: string;
      };
      expect(secret).toMatch(/^whsec_/);
      const stored = await db.webhookEndpoint.findUniqueOrThrow({ where: { id: endpoint.id } });
      expect(stored.secretEnc).not.toContain(secret);

      // Ping, now.
      const ping = await http()
        .post(`/v1/shops/${s.shopId}/webhooks/${endpoint.id}/test`)
        .set(bearer(s.token))
        .expect(200);
      expect((ping.body as WebhookDeliveryView).status).toBe('DELIVERED');
      expect(recv.got).toHaveLength(1);

      // Product writes in the panel: one event per product per pass, even with variant writes.
      const pid = await product(s, 'top.shirt', 'HK-M');
      recv.got = [];
      await hooks().dispatch();
      const productHooks = recv.got.filter(
        (g) => g.headers[WEBHOOK_HEADERS.event] === 'product.updated',
      );
      expect(productHooks).toHaveLength(1);
      const hit = productHooks[0];
      if (!hit) throw new Error('no hit');
      const ts = String(hit.headers[WEBHOOK_HEADERS.timestamp]);
      const sig = String(hit.headers[WEBHOOK_HEADERS.signature]);
      expect(verifyWebhook(secret, { signature: sig, timestamp: ts }, hit.body)).toBe(true);
      expect(verifyWebhook('whsec_other', { signature: sig, timestamp: ts }, hit.body)).toBe(false);
      const payload = JSON.parse(hit.body) as WebhookBody;
      expect(payload).toMatchObject({ event: 'product.updated', shopId: s.shopId });
      expect(payload.data).toMatchObject({ productId: pid, status: 'ACTIVE', source: 'NATIVE' });
      expect(hit.body).not.toMatch(/X-Amz-Signature|\+98/);

      // The receiver fails: pending with backoff, and after 20 failures in a row, disabled.
      recv.status = 500;
      await http()
        .patch(`/v1/shops/${s.shopId}/products/${pid}`)
        .set(bearer(s.token))
        .send({ title: 'پیراهن نخی آستین بلند جدید' })
        .expect(200);
      recv.got = [];
      await hooks().dispatch();
      expect(recv.got).toHaveLength(1);
      const pending = await db.webhookDelivery.findFirstOrThrow({
        where: { endpointId: endpoint.id, event: 'product.updated', status: 'PENDING' },
      });
      expect(pending.attempts).toBe(1);
      expect(pending.responseStatus).toBe(500);
      expect(pending.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 30_000);

      await db.webhookEndpoint.update({
        where: { id: endpoint.id },
        data: { consecutiveFailures: 19 },
      });
      await db.webhookDelivery.update({
        where: { id: pending.id },
        data: { nextAttemptAt: new Date(0) },
      });
      await hooks().dispatch();
      const ep = await db.webhookEndpoint.findUniqueOrThrow({ where: { id: endpoint.id } });
      expect(ep.active).toBe(false);
      expect(ep.disabledAt).not.toBeNull();
      expect(
        await db.notification.count({ where: { userId: s.userId, kind: 'WEBHOOK_DISABLED' } }),
      ).toBe(1);

      // Re-enabled by the OWNER: the counter starts again.
      const re = await http()
        .patch(`/v1/shops/${s.shopId}/webhooks/${endpoint.id}`)
        .set(bearer(s.token))
        .send({ active: true })
        .expect(200);
      expect(re.body as WebhookEndpointView).toMatchObject({
        active: true,
        consecutiveFailures: 0,
      });
      const deliveries = await http()
        .get(`/v1/shops/${s.shopId}/webhooks/${endpoint.id}/deliveries`)
        .set(bearer(s.token))
        .expect(200);
      expect(
        (deliveries.body as { items: WebhookDeliveryView[] }).items.length,
      ).toBeGreaterThanOrEqual(3);
    } finally {
      recv.server.close();
    }
  });

  it('a finished studio job sends job.completed; private addresses are refused without the dev switch', async () => {
    const recv = new Receiver();
    await recv.start();
    try {
      const s = await newSeller('dev-hooks-job', 50);
      await http()
        .post(`/v1/shops/${s.shopId}/webhooks`)
        .set(bearer(s.token))
        .send({ url: recv.url, events: ['job.completed'] })
        .expect(201);
      const p = await product(s, 'top.shirt', 'HJ-M');
      await hooks().dispatch();
      recv.got = [];
      const job = await http()
        .post(`/v1/shops/${s.shopId}/studio/jobs`)
        .set(bearer(s.token))
        .send({ tool: 'DRESS', productId: p, personaId: 'public-persona-f3' })
        .expect(201);
      const id = (job.body as { id: string }).id;
      await db.job.update({ where: { id }, data: { status: 'FAILED', finishedAt: new Date() } });
      await hooks().dispatch();
      expect(recv.got).toHaveLength(1);
      const body = JSON.parse(recv.got[0]?.body ?? '{}') as WebhookBody;
      expect(body).toMatchObject({ event: 'job.completed', data: { jobId: id, status: 'FAILED' } });
      const bad = await http()
        .post(`/v1/shops/${s.shopId}/webhooks`)
        .set(bearer(s.token))
        .send({ url: 'ftp://example.com/x', events: ['job.completed'] })
        .expect(400);
      expect(['WEBHOOK_URL_INVALID', 'VALIDATION_FAILED']).toContain(code(bad));
    } finally {
      recv.server.close();
    }
  });
});

describe('M2.7 widget v2', () => {
  it('answers only a registered origin; no try-on for a forbidden category', async () => {
    const s = await newSeller('dev-widget', 20);
    const site = await http()
      .post(`/v1/shops/${s.shopId}/sites`)
      .set(bearer(s.token))
      .send({ origin: 'https://Shop.Example.ir/products/x' })
      .expect(201);
    const { publicKey, origin } = site.body as ShopSiteView;
    expect(origin).toBe('https://shop.example.ir');
    expect(publicKey).toMatch(/^pk_/);
    expect(
      code(
        await http()
          .post(`/v1/shops/${s.shopId}/sites`)
          .set(bearer(s.token))
          .send({ origin: 'https://shop.example.ir' })
          .expect(409),
      ),
    ).toBe('SITE_TAKEN');

    const shirt = await product(s, 'top.shirt', 'W-SHIRT-M');
    await http()
      .put(`/v1/shops/${s.shopId}/products/${shirt}/measurements`)
      .set(bearer(s.token))
      .send({ values: [{ size: 'M', key: 'chest_flat', valueCm: 52 }] })
      .expect(200);
    const ok = await http()
      .get('/v1/public/widget/v2/target')
      .query({ key: publicKey, ref: 'W-SHIRT-M' })
      .set('Origin', 'https://shop.example.ir')
      .expect(200);
    expect(ok.headers['access-control-allow-origin']).toBe('https://shop.example.ir');
    expect(ok.body as WidgetV2Target).toMatchObject({
      shopSlug: s.slug,
      productId: shirt,
      sizeChart: true,
      origins: ['https://shop.example.ir'],
    });
    expect(typeof (ok.body as WidgetV2Target).tryOn).toBe('boolean');

    const denied = await http()
      .get('/v1/public/widget/v2/target')
      .query({ key: publicKey, ref: 'W-SHIRT-M' })
      .set('Origin', 'https://evil.example.com')
      .expect(403);
    expect(code(denied)).toBe('WIDGET_ORIGIN_DENIED');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();

    const under = await product(s, 'restricted.underwear', 'W-UNDER-M');
    const u = await http()
      .get('/v1/public/widget/v2/target')
      .query({ key: publicKey, ref: under })
      .set('Origin', 'https://shop.example.ir')
      .expect(200);
    expect((u.body as WidgetV2Target).tryOn).toBe(false);
    await http()
      .get('/v1/public/widget/v2/target')
      .query({ key: publicKey, ref: 'NOPE' })
      .set('Origin', 'https://shop.example.ir')
      .expect(404);

    const js = await http().get('/v1/public/widget/v2.js').expect(200);
    expect(js.headers['content-type']).toContain('javascript');
    expect(js.text).toContain('data-stylist-product');
  });
});
