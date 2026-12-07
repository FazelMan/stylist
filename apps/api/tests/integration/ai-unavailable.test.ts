// docs/phases/phase-1-mvp.md M1.12 task 5: «AI در دسترس نیست». The real worker runs with every
// provider route timing out (as when its outbound network is cut). After that the studio and
// try-on refuse new jobs with a clear message and no credit; the storefront and ordering work.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AiStatus, StudioJobView } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { drainWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

const JPEG = readFileSync(path.join(__dirname, '../fixtures/garment-1200x1600.jpg'));

let t: TestApp;
let db: PrismaClient;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  t = await startApp({
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: inject('s3Endpoint'),
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
    AI_UNAVAILABLE_MIN_FAILURES: '2',
    AI_UNAVAILABLE_MIN_SHOPS: '1',
  });
  db = createPrismaClient(inject('databaseUrl'));
}, 120_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('M1.12 «AI در دسترس نیست»', () => {
  it('providers unreachable → studio and try-on refuse without a charge; shop and orders work', async () => {
    const owner = await t.login('+989369990001');
    const slug = 'ai-down-shop';
    const shopId = (
      (
        await http()
          .post('/v1/shops')
          .set(bearer(owner.token))
          .send({ name: 'فروشگاه قطعی', slug })
          .expect(201)
      ).body as { id: string }
    ).id;
    const base = `/v1/shops/${shopId}`;
    await http()
      .put(`${base}/channels`)
      .set(bearer(owner.token))
      .send({ channels: [{ type: 'WHATSAPP', value: '09121234567' }] })
      .expect(200);
    await http().post(`${base}/publish`).set(bearer(owner.token)).expect(200);
    await http().patch(base).set(bearer(owner.token)).send({ tryOnEnabled: true }).expect(200);
    const productId = (
      (
        await http()
          .post(`${base}/products`)
          .set(bearer(owner.token))
          .send({ title: 'پیراهن قطعی', categoryId: 'top.shirt', gender: 'FEMALE' })
          .expect(201)
      ).body as { id: string }
    ).id;
    await http()
      .put(`${base}/products/${productId}/variants`)
      .set(bearer(owner.token))
      .send({
        variants: [{ colorName: 'قرمز', size: 'M', priceRial: '12500000', sku: 'R-M' }],
      })
      .expect(200);
    const signed = (
      await http()
        .post(`${base}/media/upload-url`)
        .set(bearer(owner.token))
        .send({ contentType: 'image/jpeg', bytes: JPEG.length, productId })
        .expect(201)
    ).body as { uploadUrl: string; headers: Record<string, string>; mediaId: string };
    expect(
      (await fetch(signed.uploadUrl, { method: 'PUT', headers: signed.headers, body: JPEG }))
        .status,
    ).toBe(200);
    await http()
      .post(`${base}/media/${signed.mediaId}/complete`)
      .set(bearer(owner.token))
      .expect(200);
    await drainWorker(inject('databaseUrl'), inject('s3Endpoint'));
    await http()
      .patch(`${base}/products/${productId}`)
      .set(bearer(owner.token))
      .send({ status: 'ACTIVE' })
      .expect(200);

    // Two studio jobs while the outbound network is "cut": every route times out.
    const dress = { tool: 'DRESS', productId, personaId: 'public-persona-f3' };
    for (let i = 0; i < 2; i++) {
      const job = (
        await http()
          .post(`${base}/studio/jobs`)
          .set(bearer(owner.token))
          .set('Idempotency-Key', `ai-down-${String(i)}`)
          .send(dress)
          .expect(201)
      ).body as StudioJobView;
      expect(job.status).toBe('QUEUED');
    }
    const script = path.join(mkdtempSync(path.join(tmpdir(), 'ai-down-')), 'script.yaml');
    writeFileSync(script, '"*": timeout\n');
    await drainWorker(inject('databaseUrl'), inject('s3Endpoint'), {
      FAKE_PROVIDER_SCRIPT: script,
    });
    const failed = await db.job.findMany({
      where: { shopId, type: 'STUDIO_DRESS' },
      select: { status: true, errorCode: true },
    });
    expect(failed).toEqual([
      { status: 'FAILED', errorCode: 'PROVIDER_TIMEOUT' },
      { status: 'FAILED', errorCode: 'PROVIDER_TIMEOUT' },
    ]);

    // The status turns (the API remembers it for at most 15 s).
    const end = Date.now() + 30_000;
    let status: AiStatus = { available: true, reason: null };
    while (status.available && Date.now() < end) {
      status = (await http().get('/v1/public/ai-status').expect(200)).body as AiStatus;
      if (status.available) await sleep(1000);
    }
    expect(status).toEqual({ available: false, reason: 'PROVIDERS_DOWN' });

    // docs/04 §9: every API response carries the strict headers (no HSTS outside production).
    const headers = (await http().get('/v1/public/ai-status').expect(200)).headers;
    expect(headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    });
    expect(headers['strict-transport-security']).toBeUndefined();

    // A new studio job is refused before any reservation.
    const wallet = () => db.creditAccount.findFirstOrThrow({ where: { shopId } });
    const before = await wallet();
    const refused = await http()
      .post(`${base}/studio/jobs`)
      .set(bearer(owner.token))
      .send(dress)
      .expect(503);
    expect((refused.body as { error: { code: string; message: string } }).error).toMatchObject({
      code: 'AI_UNAVAILABLE',
      message: expect.stringContaining('ویترین و سفارش‌ها عادی کار می‌کنند') as unknown,
    });
    const after = await wallet();
    expect({ b: after.balance, r: after.reserved }).toEqual({
      b: before.balance,
      r: before.reserved,
    });

    // The try-on button is hidden; the storefront and ordering work as usual.
    expect(
      (await http().get(`/v1/public/tryon/availability/${slug}/${productId}`).expect(200)).body,
    ).toMatchObject({ available: false, aiDown: true });
    await http().get(`/v1/public/shops/${slug}`).expect(200);
    await http().get(`/v1/public/shops/${slug}/products/${productId}`).expect(200);
    await http()
      .post('/v1/public/order-intents')
      .send({ shopSlug: slug, productId, variantId: null, channel: 'WHATSAPP', afterTryOn: false })
      .expect(201);
  }, 240_000);

  it('the platform switch `ai.disabled` turns AI off and back on (operator CLI, Q232)', async () => {
    const waitFor = async (reason: AiStatus['reason']) => {
      const end = Date.now() + 30_000;
      for (;;) {
        const status = (await http().get('/v1/public/ai-status').expect(200)).body as AiStatus;
        if (status.reason === reason || Date.now() > end) return status;
        await sleep(1000);
      }
    };
    await db.setting.upsert({
      where: { key: 'ai.disabled' },
      create: { key: 'ai.disabled', value: true },
      update: { value: true },
    });
    expect(await waitFor('DISABLED')).toEqual({ available: false, reason: 'DISABLED' });
    await db.setting.update({ where: { key: 'ai.disabled' }, data: { value: false } });
    // Back on, but the providers of the first test are still down.
    expect(await waitFor('PROVIDERS_DOWN')).toEqual({ available: false, reason: 'PROVIDERS_DOWN' });
  }, 90_000);
});
