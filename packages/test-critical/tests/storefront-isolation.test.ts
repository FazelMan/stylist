// Critical test — docs/04 §2 (Tenant) for the public storefront (phase-1 M1.4): the public
// endpoints have no shop membership, so they must never return another shop's products, images,
// variants or channels, nor a shop's DRAFT or ARCHIVED products. An order intent records no
// personal data (task 2) and cannot point at another shop's product or variant.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;

interface Fixture {
  shopId: string;
  slug: string;
  active: string;
  draft: string;
  archived: string;
  variant: string;
  media: string;
  secret: string;
}
let a: Fixture;
let b: Fixture;

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, json: text ? (JSON.parse(text) as unknown) : null };
}

/** A published shop with one ACTIVE, one DRAFT and one ARCHIVED product (written directly). */
async function shop(slug: string, phone: string): Promise<Fixture> {
  const secret = `secret-${slug}`;
  const s = await db.shop.create({ data: { slug, name: `فروشگاه ${slug}`, status: 'ACTIVE' } });
  await db.messengerChannel.create({
    data: { shopId: s.id, type: 'WHATSAPP', value: phone, enabled: true },
  });
  await db.messengerChannel.create({
    data: {
      shopId: s.id,
      type: 'TELEGRAM',
      value: `${slug.replace(/-/g, '_')}_hidden`,
      enabled: false,
    },
  });
  const make = async (status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED') => {
    const p = await db.product.create({
      data: {
        shopId: s.id,
        title: `${secret} ${status}`,
        categoryId: 'crit.storefront',
        gender: 'UNISEX',
        status,
      },
    });
    const v = await db.variant.create({
      data: {
        shopId: s.id,
        productId: p.id,
        colorName: `${secret}-color`,
        size: 'M',
        priceRial: 5_000_000n,
      },
    });
    const m = await db.media.create({
      data: {
        shopId: s.id,
        productId: p.id,
        kind: 'ORIGINAL',
        status: status === 'ACTIVE' ? 'PUBLISHED' : 'APPROVED',
        storageKey: `shops/${s.id}/media/x/original.jpg`,
        width: 800,
        height: 1000,
        bytes: 1,
        sha256: 'x',
      },
    });
    return { id: p.id, variant: v.id, media: m.id };
  };
  const active = await make('ACTIVE');
  const draft = await make('DRAFT');
  const archived = await make('ARCHIVED');
  return {
    shopId: s.id,
    slug,
    active: active.id,
    draft: draft.id,
    archived: archived.id,
    variant: active.variant,
    media: active.media,
    secret,
  };
}

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  await db.category.upsert({
    where: { id: 'crit.storefront' },
    update: {},
    create: {
      id: 'crit.storefront',
      nameFa: 'دسته آزمایشی ویترین',
      garmentKind: 'TOP',
      consumerTryOnAllowed: true,
      measurementKeys: ['length'],
    },
  });
  a = await shop('crit-sf-a', '989121111111');
  b = await shop('crit-sf-b', '989122222222');
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

/** Every id and text of shop `other`, and the non-public products of `self`. */
const forbidden = (self: Fixture, other: Fixture) => [
  other.shopId,
  other.active,
  other.draft,
  other.archived,
  other.variant,
  other.media,
  other.secret,
  other === b ? '989122222222' : '989121111111',
  self.draft,
  self.archived,
  `${self.secret} DRAFT`,
  `${self.secret} ARCHIVED`,
  `${self.slug.replace(/-/g, '_')}_hidden`,
];

describe('Public storefront isolation', () => {
  for (const [selfName, otherName] of [
    ['a', 'b'],
    ['b', 'a'],
  ] as const) {
    it(`shop ${selfName}'s public responses contain nothing of shop ${otherName}, and no drafts`, async () => {
      const self = selfName === 'a' ? a : b;
      const other = otherName === 'a' ? a : b;
      const bodies = [
        await call('GET', `/v1/public/shops/${self.slug}`),
        await call('GET', `/v1/public/shops/${self.slug}/products`),
        await call('GET', `/v1/public/shops/${self.slug}/products?sort=price_asc&limit=48`),
        await call('GET', `/v1/public/shops/${self.slug}/products/${self.active}`),
        await call('GET', `/v1/public/shops/${self.slug}/sitemap`),
      ];
      for (const r of bodies) expect(r.status).toBe(200);
      const all = bodies.map((r) => r.text).join('\n');
      expect(all).toContain(`${self.secret} ACTIVE`);
      for (const needle of forbidden(self, other)) {
        expect({ needle, leaked: all.includes(needle) }).toEqual({ needle, leaked: false });
      }
      // No shopId field and no private storage path or signature is exposed. (The shop's own id
      // appears only inside its public image paths, shops/<shopId>/p/..., by design.)
      expect(all).not.toContain('"shopId"');
      expect(all).not.toMatch(/shop-private|X-Amz/);
    });
  }

  it('another shop’s product, a draft and an archived product are 404 under a shop’s slug', async () => {
    for (const id of [b.active, b.draft, a.draft, a.archived]) {
      const r = await call('GET', `/v1/public/shops/${a.slug}/products/${id}`);
      expect({ id, status: r.status }).toEqual({ id, status: 404 });
    }
  });

  it('a DRAFT shop is not public at all', async () => {
    await db.shop.update({ where: { id: b.shopId }, data: { status: 'DRAFT' } });
    try {
      for (const path of ['', '/products', `/products/${b.active}`, '/sitemap']) {
        const r = await call('GET', `/v1/public/shops/${b.slug}${path}`);
        expect({ path, status: r.status }).toEqual({ path, status: 404 });
      }
    } finally {
      await db.shop.update({ where: { id: b.shopId }, data: { status: 'ACTIVE' } });
    }
  });
});

describe('Order intents', () => {
  it('cannot point at another shop’s product or variant, or a draft; nothing is written', async () => {
    const before = await db.orderIntent.count();
    const attempts = [
      { shopSlug: a.slug, productId: b.active, channel: 'WHATSAPP' },
      { shopSlug: a.slug, productId: a.draft, channel: 'WHATSAPP' },
      { shopSlug: a.slug, productId: a.archived, channel: 'WHATSAPP' },
      { shopSlug: a.slug, productId: a.active, variantId: b.variant, channel: 'WHATSAPP' },
      { shopSlug: a.slug, productId: a.active, channel: 'TELEGRAM' }, // disabled channel
    ];
    for (const body of attempts) {
      const r = await call('POST', '/v1/public/order-intents', body);
      expect({ body, ok: r.status < 300 }).toEqual({ body, ok: false });
    }
    expect(await db.orderIntent.count()).toBe(before);
  });

  it('stores no personal data: only the schema columns, no session, no IP, no phone', async () => {
    const r = await call('POST', '/v1/public/order-intents', {
      shopSlug: a.slug,
      productId: a.active,
      variantId: a.variant,
      channel: 'WHATSAPP',
      phone: '09129998877',
      name: 'خریدار',
      ip: '10.1.2.3',
    });
    expect(r.status).toBe(201);
    const id = (r.json as { id: string }).id;
    const columns = await db.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'order_intents'`;
    expect(columns.map((c) => c.column_name).sort()).toEqual(
      [
        // M2.3 (ADR 0022): the advisor's suggested size and confidence code; never the body.
        'adviceConfidence',
        'adviceSize',
        'afterTryOn',
        'channel',
        'createdAt',
        // M1.9 (Q220): a random link token and when it was answered; no personal data.
        'fitAnsweredAt',
        'fitToken',
        'id',
        // M2.8 (ADR 0027): the photo-order arm A/B only; not personal.
        'imageArm',
        'productId',
        // M2.9 (ADR 0028): the anonymous search log id of a click from public search.
        'searchLogId',
        'sessionId',
        'shopId',
        'variantId',
      ].sort(),
    );
    const row = await db.orderIntent.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      shopId: a.shopId,
      productId: a.active,
      variantId: a.variant,
      channel: 'WHATSAPP',
      sessionId: null,
      afterTryOn: false,
    });
    const text = JSON.stringify(row);
    for (const personal of ['09129998877', '9129998877', 'خریدار', '10.1.2.3', '127.0.0.1']) {
      expect(text).not.toContain(personal);
    }
  });
});
