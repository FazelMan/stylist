// Critical test — M2.7 (ADR 0026), CLAUDE.md rule 3 (tenant isolation), Idempotency and
// «ممنوعیت‌ها»:
// - an API key of shop A never reads or writes shop B's products (the shop comes from the key);
// - a revoked key is refused;
// - a studio job through the API is refused without Idempotency-Key, and no job is made;
// - widget v2 answers only a registered origin, and never offers a try-on for a forbidden
//   category (underwear, swimwear, sleepwear) or a kids product.
import { createHash } from 'node:crypto';
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let n = 0;

const CATEGORIES = [
  { id: 'crit.w2.shirt', allowed: true },
  { id: 'crit.w2.underwear', allowed: false },
  { id: 'crit.w2.swim', allowed: false },
  { id: 'crit.w2.sleep', allowed: false },
  { id: 'kids.crit.w2.tshirt', allowed: false },
];

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  for (const c of CATEGORIES) {
    await db.category.upsert({
      where: { id: c.id },
      update: {},
      create: {
        id: c.id,
        nameFa: c.id,
        garmentKind: 'TOP',
        consumerTryOnAllowed: c.allowed,
        measurementKeys: ['length'],
      },
    });
  }
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

async function shop() {
  const s = await db.shop.create({
    data: {
      slug: `crit-int-${String(++n)}-${String(Date.now())}`,
      name: 'یکپارچگی',
      status: 'ACTIVE',
      tryOnEnabled: true,
    },
  });
  await api.fund({ shopId: s.id }, 50);
  return s;
}

const product = (shopId: string, categoryId: string, ageGroup: 'ADULT' | 'KIDS' = 'ADULT') =>
  db.product.create({
    data: { shopId, title: 'محصول', categoryId, gender: 'FEMALE', status: 'ACTIVE', ageGroup },
  });

async function key(shopId: string, scopes: string[], revoked = false): Promise<string> {
  const secret = `sk_live_crit${String(++n)}${'x'.repeat(30)}`;
  await db.apiKey.create({
    data: {
      shopId,
      name: 'crit',
      prefix: secret.slice(0, 14),
      hash: createHash('sha256').update(secret).digest('hex'),
      scopes,
      createdByUserId: 'crit-owner',
      revokedAt: revoked ? new Date() : null,
    },
  });
  return secret;
}

const call = (path: string, secret: string, init: RequestInit = {}) =>
  fetch(`${api.baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${secret}`,
      ...(init.headers as Record<string, string> | undefined),
    },
  });

describe('seller API keys are bound to their shop', () => {
  it('a key of shop A never reads or changes shop B', async () => {
    const a = await shop();
    const b = await shop();
    const mine = await product(a.id, 'crit.w2.shirt');
    const theirs = await product(b.id, 'crit.w2.shirt');
    const k = await key(a.id, ['products:read', 'products:write', 'jobs:read', 'studio:write']);

    expect((await call(`/v1/api/products/${mine.id}`, k)).status).toBe(200);
    expect((await call(`/v1/api/products/${theirs.id}`, k)).status).toBe(404);
    const patch = await call(`/v1/api/products/${theirs.id}`, k, {
      method: 'PATCH',
      body: JSON.stringify({ title: 'دستکاری' }),
    });
    expect(patch.status).toBe(404);
    const del = await call(`/v1/api/products/${theirs.id}`, k, { method: 'DELETE' });
    expect(del.status).toBe(404);
    const list = (await (await call('/v1/api/products', k)).json()) as { items: { id: string }[] };
    expect(list.items.map((i) => i.id)).toEqual([mine.id]);
    const after = await db.product.findUniqueOrThrow({ where: { id: theirs.id } });
    expect({ title: after.title, status: after.status }).toEqual({
      title: 'محصول',
      status: 'ACTIVE',
    });

    // A job of shop B by its id: not found.
    const { id: jobB } = await api.createAiJob(b.id, {
      type: 'STUDIO_DRESS',
      input: {
        refs: [{ mediaId: 'm', role: 'GARMENT' }],
        structured: { category: 'crit.w2.shirt' },
      },
      idempotencyKey: `crit-int-${String(n)}`,
    });
    expect((await call(`/v1/api/jobs/${jobB}`, k)).status).toBe(404);
    await api.cancelJob(b.id, jobB);
  });

  it('a revoked key and a key without the scope are refused', async () => {
    const a = await shop();
    const revoked = await key(a.id, ['products:read'], true);
    expect((await call('/v1/api/me', revoked)).status).toBe(401);
    const readOnly = await key(a.id, ['products:read']);
    const res = await call('/v1/api/products', readOnly, {
      method: 'POST',
      body: JSON.stringify({ title: 'x', categoryId: 'crit.w2.shirt', gender: 'FEMALE' }),
    });
    expect(res.status).toBe(403);
    expect(await db.product.count({ where: { shopId: a.id } })).toBe(0);
  });

  it('a studio job through the API needs an Idempotency-Key; without one nothing is reserved', async () => {
    const a = await shop();
    const p = await product(a.id, 'crit.w2.shirt');
    const k = await key(a.id, ['studio:write']);
    const before = await db.creditAccount.findFirstOrThrow({ where: { shopId: a.id } });
    const res = await call('/v1/api/studio/jobs', k, {
      method: 'POST',
      body: JSON.stringify({ tool: 'DRESS', productId: p.id, personaId: 'public-persona-f3' }),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'API_IDEMPOTENCY_REQUIRED',
    );
    expect(await db.job.count({ where: { shopId: a.id } })).toBe(0);
    const after = await db.creditAccount.findFirstOrThrow({ where: { shopId: a.id } });
    expect({ balance: after.balance, reserved: after.reserved }).toEqual({
      balance: before.balance,
      reserved: before.reserved,
    });
  });
});

describe('widget v2', () => {
  it('only a registered origin; never a try-on for forbidden categories or kids', async () => {
    const s = await shop();
    const site = await db.shopSite.create({
      data: {
        shopId: s.id,
        origin: 'https://crit-shop.example.ir',
        publicKey: `pk_crit${String(++n)}abcdefghij`,
      },
    });
    const target = (ref: string, origin = 'https://crit-shop.example.ir') =>
      fetch(
        `${api.baseUrl}/v1/public/widget/v2/target?key=${site.publicKey}&ref=${encodeURIComponent(ref)}`,
        { headers: { Origin: origin } },
      );
    const shirt = await product(s.id, 'crit.w2.shirt');
    expect((await target(shirt.id, 'https://other.example.com')).status).toBe(403);
    expect((await target(shirt.id)).status).toBe(200);

    const forbidden = [
      await product(s.id, 'crit.w2.underwear'),
      await product(s.id, 'crit.w2.swim'),
      await product(s.id, 'crit.w2.sleep'),
      await product(s.id, 'kids.crit.w2.tshirt'),
      await product(s.id, 'crit.w2.shirt', 'KIDS'),
    ];
    for (const p of forbidden) {
      const res = await target(p.id);
      expect(res.status).toBe(200);
      expect(((await res.json()) as { tryOn: boolean }).tryOn).toBe(false);
    }
  });
});
