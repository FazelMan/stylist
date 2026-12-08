// Critical test — phase-2 M2.1 (public search, ADR 0020) and CLAUDE.md «رتبه‌بندی پولی ممنوع»:
// 1. A product that is not public (DRAFT, ARCHIVED, no published image, nothing orderable, or in a
//    shop that is a draft or suspended) is never in the index, in search results or on a cluster
//    page, whichever path changed it.
// 2. The ranking reads only relevance and quality fields; no paid or sponsored field exists in the
//    index or in any query the API sends.
import {
  FILTER_FIELDS,
  RANKING_FIELDS,
  RANKING_SCRIPT,
  TEXT_FIELDS,
  type TestApi,
  buildKnnBody,
  buildSearchBody,
  fieldsOf,
  indexBody,
  startTestApi,
} from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;

// M2.9 adds referral fees (CPC, commission): never a ranking or index field either.
const PAID =
  /sponsor|paid|promot|advert|ads?\b|plan|credit|billing|payment|bid|boostShop|referral|cpc|commission/i;

interface Seeded {
  publicIds: string[];
  hiddenIds: string[];
}

async function call(path: string): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${api.baseUrl}${path}`);
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null };
}

async function shop(slug: string, status: 'ACTIVE' | 'DRAFT' | 'SUSPENDED') {
  return db.shop.create({ data: { slug, name: `فروشگاه ${slug}`, status } });
}

/** A product written directly (every path ends in the same tables and triggers). */
async function product(
  shopId: string,
  title: string,
  o: {
    status?: 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
    media?: 'PUBLISHED' | 'PENDING' | 'REJECTED' | null;
    available?: boolean;
  } = {},
): Promise<string> {
  const p = await db.product.create({
    data: {
      shopId,
      title,
      categoryId: 'outer.manteau',
      gender: 'FEMALE',
      status: o.status ?? 'ACTIVE',
    },
  });
  await db.variant.create({
    data: {
      productId: p.id,
      shopId,
      colorName: 'مشکی',
      size: 'M',
      priceRial: 9_000_000n,
      isAvailable: o.available ?? true,
    },
  });
  const media = o.media === undefined ? 'PUBLISHED' : o.media;
  if (media) {
    await db.media.create({
      data: {
        shopId,
        productId: p.id,
        kind: 'ORIGINAL',
        status: media,
        storageKey: `shops/${shopId}/media/${p.id}/original`,
        width: 600,
        height: 800,
        bytes: 1000,
        sha256: p.id,
      },
    });
  }
  return p.id;
}

async function allIndexedIds(): Promise<string[]> {
  const res = await call('/v1/public/search?q=&limit=48');
  expect(res.status).toBe(200);
  const items = (res.json as { items: { productId: string }[] }).items;
  // Other critical files share this database and may leave public products of their own shops;
  // count only this file's products (public and hidden), which is what the rule is about.
  const mine = new Set([...seeded.publicIds, ...seeded.hiddenIds]);
  return items.map((i) => i.productId).filter((id) => mine.has(id));
}

let seeded: Seeded;

beforeAll(async () => {
  api = await startTestApi({
    databaseUrl: inject('databaseUrl'),
    redisUrl: inject('redisUrl'),
    env: { OPENSEARCH_URL: inject('opensearchUrl'), OPENSEARCH_INDEX_PREFIX: 'crit-search' },
  });
  db = createPrismaClient(inject('databaseUrl'));
  // Other critical tests save console flags in the shared database; search is on here.
  await db.setting.deleteMany({ where: { key: 'features' } });
  await api.search.ensureIndex();
  // The critical database has no seed: the two taxonomy rows these products use.
  for (const c of [
    { id: 'outer', nameFa: 'رویی', parentId: null },
    { id: 'outer.manteau', nameFa: 'مانتو', parentId: 'outer' },
  ]) {
    await db.category.upsert({
      where: { id: c.id },
      update: {},
      create: {
        ...c,
        garmentKind: 'OUTERWEAR',
        consumerTryOnAllowed: true,
        measurementKeys: ['length'],
      },
    });
  }
  const live = await shop('crit-search-live', 'ACTIVE');
  const draftShop = await shop('crit-search-draft', 'DRAFT');
  const suspended = await shop('crit-search-suspended', 'SUSPENDED');
  seeded = {
    publicIds: [await product(live.id, 'مانتو عمومی')],
    hiddenIds: [
      await product(live.id, 'مانتو پیش نویس', { status: 'DRAFT' }),
      await product(live.id, 'مانتو بایگانی', { status: 'ARCHIVED' }),
      await product(live.id, 'مانتو بی عکس', { media: null }),
      await product(live.id, 'مانتو عکس بررسی نشده', { media: 'PENDING' }),
      await product(live.id, 'مانتو عکس رد شده', { media: 'REJECTED' }),
      await product(live.id, 'مانتو ناموجود', { available: false }),
      await product(draftShop.id, 'مانتو فروشگاه پیش نویس'),
      await product(suspended.id, 'مانتو فروشگاه تعلیق'),
    ],
  };
  await api.search.sync();
}, 240_000);

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('only public products are ever searchable', () => {
  it('the index holds exactly the public product', async () => {
    const ids = await allIndexedIds();
    expect(ids).toEqual(seeded.publicIds);
    for (const q of ['مانتو', 'پیش نویس', 'تعلیق', 'ناموجود', 'بایگانی']) {
      const res = await call(`/v1/public/search?q=${encodeURIComponent(q)}`);
      const found = (res.json as { items: { productId: string }[] }).items.map((i) => i.productId);
      expect(found.filter((id) => seeded.hiddenIds.includes(id))).toEqual([]);
    }
  });

  it('a product that stops being public leaves the index (archive, image removal, stock, shop)', async () => {
    const [id] = seeded.publicIds;
    if (!id) throw new Error('no public product');
    const live = await db.product.findUniqueOrThrow({ where: { id }, select: { shopId: true } });

    await db.product.update({ where: { id }, data: { status: 'ARCHIVED' } });
    await api.search.sync();
    expect(await allIndexedIds()).toEqual([]);
    await db.product.update({ where: { id }, data: { status: 'ACTIVE' } });
    await api.search.sync();
    expect(await allIndexedIds()).toEqual([id]);

    await db.media.updateMany({ where: { productId: id }, data: { status: 'REJECTED' } });
    await api.search.sync();
    expect(await allIndexedIds()).toEqual([]);
    await db.media.updateMany({ where: { productId: id }, data: { status: 'PUBLISHED' } });
    await api.search.sync();
    expect(await allIndexedIds()).toEqual([id]);

    await db.variant.updateMany({ where: { productId: id }, data: { stock: 0 } });
    await api.search.sync();
    expect(await allIndexedIds()).toEqual([]);
    await db.variant.updateMany({ where: { productId: id }, data: { stock: null } });
    await api.search.sync();

    await db.shop.update({ where: { id: live.shopId }, data: { status: 'SUSPENDED' } });
    await api.search.sync();
    expect(await allIndexedIds()).toEqual([]);
    await db.shop.update({ where: { id: live.shopId }, data: { status: 'ACTIVE' } });
    await api.search.sync();
    expect(await allIndexedIds()).toEqual([id]);
  });

  it('a cluster page shows only public offers, and none at all is a 404', async () => {
    const [pub] = seeded.publicIds;
    const [hidden] = seeded.hiddenIds;
    if (!pub || !hidden) throw new Error('fixtures missing');
    const rows = await db.product.findMany({
      where: { id: { in: [pub, hidden] } },
      select: { id: true, shopId: true },
    });
    const cluster = await db.productCluster.create({
      data: { title: 'مانتو', categoryId: 'outer.manteau' },
    });
    for (const r of rows) {
      await db.productClusterMember.create({
        data: { clusterId: cluster.id, productId: r.id, shopId: r.shopId },
      });
    }
    const page = await call(`/v1/public/clusters/${cluster.id}`);
    expect(page.status).toBe(200);
    const offers = (page.json as { offers: { productId: string }[] }).offers;
    expect(offers.map((o) => o.productId)).toEqual([pub]);

    const onlyHidden = await db.productCluster.create({
      data: { title: 'x', categoryId: 'outer.manteau' },
    });
    const h = rows.find((r) => r.id === hidden);
    await db.productClusterMember.update({
      where: { clusterId_productId: { clusterId: cluster.id, productId: hidden } },
      data: { clusterId: onlyHidden.id },
    });
    expect(h).toBeDefined();
    expect((await call(`/v1/public/clusters/${onlyHidden.id}`)).status).toBe(404);
  });
});

describe('no paid field in ranking (CLAUDE.md ممنوعیت‌ها)', () => {
  it('the ranking reads only freshness, shop score and data health', () => {
    expect([...RANKING_FIELDS].sort()).toEqual(['healthScore', 'shopScore', 'updatedAt']);
    const script = [...RANKING_SCRIPT.matchAll(/doc\['([^']+)'\]/g)].map((m) => m[1]);
    expect([...new Set(script)].sort()).toEqual(['healthScore', 'shopScore', 'updatedAt']);
  });

  it('the index mapping has no paid or sponsored field', async () => {
    const declared = Object.keys(
      (indexBody([]) as { mappings: { properties: Record<string, unknown> } }).mappings.properties,
    );
    expect(declared.filter((f) => PAID.test(f))).toEqual([]);
    const live = JSON.stringify(await api.search.mapping());
    expect(live).not.toMatch(PAID);
  });

  it('every query the API sends reads only text, filter and quality fields', async () => {
    api.search.bodies.length = 0;
    for (const q of [
      '?q=مانتو',
      '?q=مانتو زیر یک میلیون&sort=price_asc',
      '?q=&category=outer&gender=FEMALE&color=مشکی&size=M&fit=OVERSIZED&min=1000&max=99999999',
      '?q=جین&sort=newest',
    ]) {
      expect((await call(`/v1/public/search${encodeURI(q)}`)).status).toBe(200);
    }
    expect((await call('/v1/public/search/home')).status).toBe(200);
    expect(api.search.bodies.length).toBeGreaterThanOrEqual(5);
    const allowed = new Set<string>([
      ...RANKING_FIELDS,
      ...FILTER_FIELDS,
      ...TEXT_FIELDS.map((f) => f.replace(/\^[\d.]+$/, '')),
      'createdAt',
    ]);
    for (const body of api.search.bodies) {
      const used = [...fieldsOf(body)];
      expect(used.filter((f) => !allowed.has(f))).toEqual([]);
      expect(JSON.stringify(body)).not.toMatch(PAID);
    }
    // The same builder with every option set.
    const full = buildSearchBody(
      {
        text: 'x',
        category: 'outer',
        gender: 'FEMALE',
        color: 'مشکی',
        size: 'M',
        fit: 'SLIM',
        fitStrict: true,
        minRial: 1n,
        maxRial: 2n,
      },
      { sort: 'relevance', from: 0, size: 1, now: new Date(), facets: true },
    );
    expect([...fieldsOf(full)].filter((f) => !allowed.has(f))).toEqual([]);
    // Visual search (M2.2): the image vector orders, the rest only filters; the same check.
    const knn = buildKnnBody(
      [0.1, 0.2],
      {
        category: 'outer',
        gender: 'FEMALE',
        color: 'مشکی',
        size: 'M',
        minRial: 1n,
        maxRial: 3n,
        cheaperThan: 2n,
        excludeCollapseKey: 'x',
      },
      { k: 10, from: 0, size: 5, minScore: 0.9, sort: 'price_asc' },
    );
    const knnFields = [...fieldsOf(knn)];
    expect(knnFields).toContain('imageVector');
    expect(knnFields.filter((f) => !allowed.has(f) && f !== 'imageVector')).toEqual([]);
    expect(JSON.stringify(knn)).not.toMatch(PAID);
  });
});
