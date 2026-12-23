// docs/phases/phase-2-discovery.md M2.1: public search across shops against real Postgres (outbox
// triggers, RLS) and a real OpenSearch 3.10 (Persian analysis, synonyms, ranking, collapse).
import type {
  ClusterCandidate,
  ProductView,
  PublicCluster,
  SearchResponse,
} from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { FEATURES_KEY } from '../../src/infra/features.service';
import { SettingsService } from '../../src/infra/settings.service';
import type { SearchIndexer } from '../../src/modules/search';
import { type TestApp, startApp } from './app';
import { emptySearchIndex } from './search-isolation';

let t: TestApp;
let db: PrismaClient;
let indexer: SearchIndexer;
let seq = 0;
const nextPhone = () => `+98938${String(2_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface Seller {
  token: string;
  shopId: string;
  slug: string;
}

async function seller(slug: string, publish = true): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  const s = { token: owner.token, shopId: (res.body as { id: string }).id, slug };
  await http()
    .put(`/v1/shops/${s.shopId}/channels`)
    .set(bearer(s.token))
    .send({ channels: [{ type: 'WHATSAPP', value: '09121234567' }] })
    .expect(200);
  if (publish) await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(s.token)).expect(200);
  return s;
}

/** A product with variants and one published image with this pHash. */
async function product(
  s: Seller,
  p: {
    title: string;
    categoryId: string;
    priceRial: string;
    gender?: 'FEMALE' | 'MALE' | 'UNISEX';
    color?: string;
    size?: string;
    status?: 'DRAFT' | 'ACTIVE';
    phash?: string;
  },
): Promise<string> {
  const created = await http()
    .post(`/v1/shops/${s.shopId}/products`)
    .set(bearer(s.token))
    .send({ title: p.title, categoryId: p.categoryId, gender: p.gender ?? 'FEMALE' })
    .expect(201);
  const id = (created.body as ProductView).id;
  await http()
    .put(`/v1/shops/${s.shopId}/products/${id}/variants`)
    .set(bearer(s.token))
    .send({
      variants: [{ colorName: p.color ?? 'مشکی', size: p.size ?? 'M', priceRial: p.priceRial }],
    })
    .expect(200);
  {
    // The image pipeline is covered by the storefront tests; here a processed, published row.
    await db.media.create({
      data: {
        shopId: s.shopId,
        productId: id,
        kind: 'ORIGINAL',
        status: 'PUBLISHED',
        storageKey: `shops/${s.shopId}/media/${id}/original`,
        width: 600,
        height: 800,
        bytes: 1000,
        sha256: id,
        phash: p.phash ?? null,
      },
    });
  }
  if ((p.status ?? 'ACTIVE') === 'ACTIVE') {
    await http()
      .patch(`/v1/shops/${s.shopId}/products/${id}`)
      .set(bearer(s.token))
      .send({ status: 'ACTIVE' })
      .expect(200);
  }
  OURS.add(id);
  return id;
}

async function sync(): Promise<void> {
  while ((await indexer.drain()) > 0) {
    // drain the whole outbox
  }
  await indexer.refresh();
}

const search = async (query: Record<string, string>): Promise<SearchResponse> =>
  (await http().get('/v1/public/search').query(query).expect(200)).body as SearchResponse;
/** Products this file made: other integration files share the database and the outbox. */
const OURS = new Set<string>();
const ids = (r: SearchResponse) => r.items.map((i) => i.productId).filter((id) => OURS.has(id));

let a: Seller;
let b: Seller;
const P: Record<string, string> = {};

beforeAll(async () => {
  t = await startApp({
    OPENSEARCH_URL: inject('opensearchUrl'),
    OPENSEARCH_INDEX_PREFIX: 'itest-search',
    PUBLIC_MEDIA_BASE_URL: 'https://media.stylist.test/public-media',
  });
  db = createPrismaClient(inject('databaseUrl'));
  indexer = await emptySearchIndex(t.app, db);

  a = await seller('srch-a');
  b = await seller('srch-b');
  P.manteau = await product(a, {
    title: 'مانتو کتان اوورسایز',
    categoryId: 'outer.manteau',
    priceRial: '8500000',
    phash: 'a1b2c3d4e5f60718',
  });
  P.manteauB = await product(b, {
    title: 'مانتوی کتان اورسایز',
    categoryId: 'outer.manteau',
    priceRial: '7900000',
    phash: 'a1b2c3d4e5f60719',
  });
  P.expensive = await product(a, {
    title: 'مانتو مجلسی بلند',
    categoryId: 'outer.manteau',
    priceRial: '25000000',
  });
  P.jeans = await product(b, {
    title: 'شلوار جین راسته',
    categoryId: 'bottom.jeans',
    priceRial: '12000000',
    gender: 'MALE',
    color: 'آبی',
    size: 'L',
  });
  P.draft = await product(a, {
    title: 'مانتو پیش‌نویس',
    categoryId: 'outer.manteau',
    priceRial: '5000000',
    status: 'DRAFT',
  });
  P.noImage = await product(a, {
    title: 'مانتو بدون عکس',
    categoryId: 'outer.manteau',
    priceRial: '5000000',
  });
  // Its only image removed later (an admin takedown): no published image left.
  await db.media.updateMany({ where: { productId: P.noImage }, data: { status: 'REJECTED' } });
  const hidden = await seller('srch-hidden', false);
  P.hiddenShop = await product(hidden, {
    title: 'مانتو فروشگاه منتشرنشده',
    categoryId: 'outer.manteau',
    priceRial: '5000000',
  });
  await sync();
}, 180_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('Persian search (M2.1 tasks 1–4)', () => {
  it('normalizes Arabic letters and ZWNJ and expands clothing synonyms', async () => {
    expect(ids(await search({ q: 'مانتو' }))).toEqual(
      expect.arrayContaining([P.manteau, P.expensive]),
    );
    expect(ids(await search({ q: 'روپوش' }))).toContain(P.manteau);
    expect(ids(await search({ q: 'oversized' }))).toEqual(
      expect.arrayContaining([P.manteau, P.manteauB]),
    );
    expect(ids(await search({ q: 'شلوار‌جين' }))).toEqual([P.jeans]);
  });

  it('reads a price ceiling from the text', async () => {
    const r = await search({ q: 'مانتو زیر یک میلیون' });
    expect(r.parsed).toMatchObject({ category: 'outer.manteau', maxRial: '10000000' });
    expect(ids(r)).toEqual(expect.arrayContaining([P.manteau, P.manteauB]));
    expect(ids(r)).not.toContain(P.expensive);
  });

  it('filters gender (with unisex), color and size from the text', async () => {
    const r = await search({ q: 'جین مردانه آبی سایز L' });
    expect(r.parsed).toMatchObject({ gender: 'MALE', color: 'آبی', size: 'L' });
    expect(ids(r)).toEqual([P.jeans]);
    expect(ids(await search({ q: 'جین زنانه' }))).toEqual([]);
  });

  it('a word no product has never hides what was understood; the answer says so', async () => {
    const r = await search({ q: 'جین راحتکی مردانه سایز L' });
    expect(r.parsed).toMatchObject({ category: 'bottom.jeans', gender: 'MALE', size: 'L' });
    expect(ids(r)).toEqual([P.jeans]);
    expect(r.closest).toBe(true);
    // Logged as shown (clicks count), and marked: still an unmet demand for the seller insights.
    const row = await db.searchLog.findUniqueOrThrow({ where: { id: BigInt(r.logId ?? '0') } });
    expect(row.resultCount).toBe(r.total);
    expect(row.filters).toMatchObject({ closest: true });

    // Several unknown words, and a price that still holds.
    const cheap = await search({ q: 'مانتو که حالمو خوبتر کنه زیر یک میلیون' });
    expect(cheap.closest).toBe(true);
    expect(ids(cheap)).toEqual(expect.arrayContaining([P.manteau, P.manteauB]));
    expect(ids(cheap)).not.toContain(P.expensive);

    // An exact answer is not marked.
    expect((await search({ q: 'مانتو کتان' })).closest).toBe(false);
  });

  it('never answers a request for children with adults\u2019 clothes', async () => {
    for (const q of ['مانتو بچگانه', 'مانتو بچه', 'مانتو برای دختر ۵ ساله']) {
      const r = await search({ q });
      expect([ids(r), r.closest], q).toEqual([[], false]);
    }
  });

  it('finds a product by its model code even when the garment word names another category', async () => {
    const id = await product(a, {
      title: 'شومیز زنانه Q7397',
      categoryId: 'top.shirt',
      priceRial: '9000000',
    });
    await sync();
    const r = await search({ q: 'شومیز زنانه Q7397' });
    expect([ids(r), r.closest]).toEqual([[id], false]);
    // An unknown code: the closest products, said so.
    expect((await search({ q: 'مانتو Q9999' })).closest).toBe(true);
  });

  it('finds a garment by the shopper\u2019s word when the shop filed it in another category', async () => {
    const id = await product(a, {
      title: 'بلوز مردانه آستین بلند',
      categoryId: 'top.tshirt',
      priceRial: '9500000',
      gender: 'MALE',
      color: 'زرد',
    });
    const plain = await product(a, {
      title: 'تیشرت مردانه ساده',
      categoryId: 'top.tshirt',
      priceRial: '4500000',
      gender: 'MALE',
      color: 'زرد',
    });
    await sync();
    const r = await search({ q: 'بلوز مردانه زرد' });
    expect([ids(r), r.closest]).toEqual([[id], false]);
    // Also when another shop filed its blouse as one: both are shown, neither hides the other.
    const filed = await product(b, {
      title: 'بلوز مردانه یقه گرد',
      categoryId: 'top.blouse',
      priceRial: '8800000',
      gender: 'MALE',
      color: 'زرد',
    });
    await sync();
    expect(ids(await search({ q: 'بلوز مردانه زرد' })).sort()).toEqual([id, filed].sort());
    // The word must start the title, and a longer garment name is another garment.
    expect(ids(await search({ q: 'شلوار مردانه' }))).not.toContain(P.jeans);
    // The category filter on the page keeps the shopper's word.
    expect(ids(await search({ q: 'بلوز مردانه زرد', category: 'top.tshirt' }))).toEqual([id]);
    // With a word no product has: still blouses, said to be the closest.
    const loose = await search({ q: 'بلوز راحتکی مردانه زرد' });
    expect([ids(loose).sort(), loose.closest]).toEqual([[id, filed].sort(), true]);

    // A slip in the garment word is read as that garment, and the answer says so.
    const typo = await search({ q: 'تیشرط مردانه زرد' });
    expect(typo.corrected).toEqual([{ from: 'تیشرط', to: 'تیشرت' }]);
    expect(typo.parsed.category).toBe('top.tshirt');
    expect(ids(typo).sort()).toEqual([id, plain].sort());
    expect(r.corrected).toEqual([]);

    // The order named in the text; one chosen on the page wins.
    expect(ids(await search({ q: 'ارزون‌ترین تیشرت مردانه زرد' }))).toEqual([plain, id]);
    expect(ids(await search({ q: 'ارزون‌ترین تیشرت مردانه زرد', sort: 'price_desc' }))).toEqual([
      id,
      plain,
    ]);
    // Clothes in general: everything that passes the filters.
    const any = await search({ q: 'لباس مردانه زرد' });
    expect([ids(any).sort(), any.closest]).toEqual([[id, plain, filed].sort(), false]);
  });

  it('answers «لباس مجلسی» with marked products first, then party garments; the page says so', async () => {
    const skirt = await product(a, {
      title: 'دامن میدی کلوش',
      categoryId: 'bottom.skirt',
      priceRial: '9000000',
      color: 'بنفش',
    });
    await sync();
    const r = await search({ q: 'لباس مجلسی' });
    expect(ids(r).slice(0, 2)).toEqual([P.expensive, skirt]);
    expect(r.look).toEqual({ id: 'PARTY', word: 'مجلسی' });
    for (const q of ['لباس مجلسی بنفش', 'لباس مهمونی بنفش']) {
      expect(ids(await search({ q })), q).toEqual([skirt]);
    }
    expect((await search({ q: 'لباس مجلسی بچگانه بنفش' })).total).toBe(0);
  });

  // Owner, 1405/10/02: «یه استایل واسه مراسم خاکسپاری آقا» showed white suits and shorts.
  it('dresses a funeral in plain black, for the person asked about (ADR 0087)', async () => {
    const make = (title: string, categoryId: string, gender: 'MALE' | 'FEMALE', color: string) =>
      product(a, { title, categoryId, gender, color, priceRial: '9100000' });
    const shirt = await make('پیراهن آستین بلند ساده سوگ', 'top.shirt', 'MALE', 'مشکی');
    const pants = await make('شلوار پارچه‌ای راسته', 'bottom.trousers', 'MALE', 'مشکی');
    const wrong = [
      await make('پیراهن آستین بلند سفید', 'top.shirt', 'MALE', 'سفید'),
      await make('پیراهن آستین بلند دورنگ', 'top.shirt', 'MALE', 'مشکی-زرد'),
      await make('کت و شلوار دامادی', 'set.full', 'MALE', 'مشکی'),
      await make('شلوارک جیب‌دار', 'bottom.shorts', 'MALE', 'مشکی'),
      await make('هودی چاپی', 'top.sweatshirt', 'MALE', 'مشکی'),
    ];
    const manteau = await make('مانتو بلند ساده', 'outer.manteau', 'FEMALE', 'مشکی');
    await sync();
    const man = await search({ q: 'یه استایل واسه مراسم خاکسپاری آقا' });
    expect(ids(man).sort()).toEqual([shirt, pants].sort());
    expect([man.look, man.closest, man.parsed.gender]).toEqual([
      { id: 'MOURNING', word: 'خاکسپاری' },
      false,
      'MALE',
    ]);
    const woman = ids(await search({ q: 'یه استایل واسه مراسم خاکسپاری خانم' }));
    expect(woman).toContain(manteau);
    for (const id of [shirt, pants, ...wrong]) expect(woman).not.toContain(id);
    const both = ids(await search({ q: 'لباس ختم' })).sort();
    expect(both).toEqual([shirt, pants, ...woman].sort());
    // Pages of one list, and the shopper's own filters.
    const pages = both.map((_, i) => search({ q: 'لباس ختم', limit: '1', page: String(i + 1) }));
    expect((await Promise.all(pages)).flatMap(ids).sort()).toEqual(both);
    expect(ids(await search({ q: 'لباس ختم مردانه', category: 'top.shirt' }))).toEqual([shirt]);
    expect((await search({ q: 'لباس ختم زیر ۱۰۰ هزار تومن' })).total).toBe(0);
    // A garment named with the occasion stays that garment.
    expect(ids(await search({ q: 'شلوار ختم مردانه' }))).toEqual([pants]);
    // Never adults' clothes for a child.
    expect((await search({ q: 'لباس ختم بچگانه' })).total).toBe(0);
    await db.product.updateMany({ where: { id: { in: wrong } }, data: { status: 'ARCHIVED' } });
    await sync();
  });

  it('shows the photo in the color asked for, when the shop has one', async () => {
    const id = await product(a, {
      title: 'شومیز دو رنگ عکس‌دار',
      categoryId: 'top.blouse',
      priceRial: '9200000',
      color: 'بنفش',
    });
    const first = await db.media.findFirstOrThrow({ where: { productId: id } });
    await db.media.update({ where: { id: first.id }, data: { colorName: 'بنفش' } });
    const second = await db.media.create({
      data: {
        ...first,
        id: undefined,
        embedding: undefined,
        colorName: 'نارنجی',
        position: 5,
        storageKey: `${first.storageKey}-2`,
      },
    });
    const variant = await db.variant.findFirstOrThrow({ where: { productId: id } });
    await db.variant.create({
      data: {
        ...variant,
        id: undefined,
        colorName: 'نارنجی',
        sku: variant.sku ? `${variant.sku}-2` : null,
      },
    });
    await sync();
    const photo = async (q: string) =>
      (await search({ q })).items.find((i) => i.productId === id)?.image?.id;
    expect(await photo('شومیز نارنجی')).toBe(second.id);
    expect(await photo('شومیز بنفش')).toBe(first.id);
  });

  it('stays empty when only the gender was understood, or the filters match nothing', async () => {
    const bag = await search({ q: 'چمدانک مردانه' });
    expect([bag.total, bag.closest]).toEqual([0, false]);
    const none = await search({ q: 'جین راحتکی زنانه' });
    expect(ids(none)).toEqual([]);
  });

  it('sorts by price and returns facets', async () => {
    const r = await search({ q: '', category: 'outer', sort: 'price_asc' });
    const prices = r.items.map((i) => Number(i.minPriceRial));
    expect(prices).toEqual([...prices].sort((x, y) => x - y));
    expect(r.facets.categories.map((c) => c.value)).toContain('outer.manteau');
  });
});

describe('only public products are searchable (critical rule, M2.1)', () => {
  it('drafts, products without a published image and unpublished shops never appear', async () => {
    const all = ids(await search({ q: 'مانتو', limit: '48' }));
    expect(all).not.toContain(P.draft);
    expect(all).not.toContain(P.noImage);
    expect(all).not.toContain(P.hiddenShop);
  });

  it('archiving a product or unpublishing a shop removes its documents', async () => {
    const id = await product(a, {
      title: 'مانتو موقت',
      categoryId: 'outer.manteau',
      priceRial: '6000000',
    });
    await sync();
    expect(ids(await search({ q: 'موقت' }))).toEqual([id]);
    await http()
      .patch(`/v1/shops/${a.shopId}/products/${id}`)
      .set(bearer(a.token))
      .send({ status: 'ARCHIVED' })
      .expect(200);
    await sync();
    expect(ids(await search({ q: 'موقت' }))).toEqual([]);

    const c = await seller('srch-c');
    const cid = await product(c, {
      title: 'دامن پلیسه',
      categoryId: 'bottom.skirt',
      priceRial: '6000000',
    });
    await sync();
    expect(ids(await search({ q: 'پلیسه' }))).toEqual([cid]);
    await http().post(`/v1/shops/${c.shopId}/unpublish`).set(bearer(c.token)).expect(200);
    await sync();
    expect(ids(await search({ q: 'پلیسه' }))).toEqual([]);
  });

  it('every change is queued by a trigger, including stock changes', async () => {
    await db.searchOutbox.deleteMany({});
    await db.variant.updateMany({ where: { productId: P.jeans }, data: { stock: 0 } });
    expect(await db.searchOutbox.count({ where: { productId: P.jeans } })).toBe(1);
    await sync();
    expect(ids(await search({ q: 'جین' }))).toEqual([]);
    await db.variant.updateMany({ where: { productId: P.jeans }, data: { stock: null } });
    await sync();
    expect(ids(await search({ q: 'جین' }))).toEqual([P.jeans]);
  });
});

describe('cross-shop dedup and clusters (M2.1 task 6)', () => {
  it('suggests near-identical products, and an approved pair is one result with two offers', async () => {
    const admin = await t.admin(nextPhone(), 'SUPER_ADMIN');
    const scan = await http()
      .post('/v1/admin/search/clusters/scan')
      .set(bearer(admin.token))
      .set('Cookie', admin.cookie)
      .expect(200);
    // Other files' products may pair too (same fixture image); this pair is the one under test.
    expect((scan.body as { created: number }).created).toBeGreaterThanOrEqual(1);
    const list = await http()
      .get(`/v1/admin/search/clusters/candidates?productId=${P.manteau ?? ''}`)
      .set(bearer(admin.token))
      .set('Cookie', admin.cookie)
      .expect(200);
    const [cand] = (list.body as { items: ClusterCandidate[] }).items;
    expect(cand).toMatchObject({ hamming: 1, status: 'PENDING' });
    expect([cand?.a.productId, cand?.b.productId].sort()).toEqual([P.manteau, P.manteauB].sort());

    const decided = await http()
      .post(`/v1/admin/search/clusters/candidates/${cand?.id ?? ''}/decision`)
      .set(bearer(admin.token))
      .set('Cookie', admin.cookie)
      .send({ approve: true })
      .expect(200);
    expect((decided.body as ClusterCandidate).status).toBe('APPROVED');
    await http()
      .post(`/v1/admin/search/clusters/candidates/${cand?.id ?? ''}/decision`)
      .set(bearer(admin.token))
      .set('Cookie', admin.cookie)
      .send({ approve: false })
      .expect(409);
    expect(
      await db.auditLog.count({ where: { action: 'SEARCH_CLUSTER_DECIDED', targetId: cand?.id } }),
    ).toBe(1);
    await sync();

    const r = await search({ q: 'کتان اوورسایز' });
    const mine = r.items.filter((i) => OURS.has(i.productId));
    expect(mine).toHaveLength(1);
    const hit = mine[0];
    expect(hit?.clusterId).toBeTruthy();
    expect(hit?.offerCount).toBe(2);

    const page = (
      await http()
        .get(`/v1/public/clusters/${hit?.clusterId ?? ''}`)
        .expect(200)
    ).body as PublicCluster;
    expect(page.offers.map((o) => o.productId)).toEqual([P.manteauB, P.manteau]); // cheapest first
    expect(page.offers.map((o) => o.shopSlug)).toEqual(['srch-b', 'srch-a']);
    await http().get('/v1/public/clusters/nope').expect(404);
    expect(
      await db.auditLog.count({
        where: { action: 'SEARCH_CLUSTERS_SCANNED', actorUserId: admin.userId },
      }),
    ).toBe(1);
  });

  it('an approval whose product left search goes back to the queue', async () => {
    const admin = await t.admin(nextPhone(), 'SUPER_ADMIN');
    const gone = await db.productClusterCandidate.create({
      data: {
        productAId: P.manteau ?? '',
        productBId: 'not-indexed',
        hamming: 1,
        titleSimilarity: 1,
      },
    });
    await http()
      .post(`/v1/admin/search/clusters/candidates/${gone.id}/decision`)
      .set(bearer(admin.token))
      .set('Cookie', admin.cookie)
      .send({ approve: true })
      .expect(404);
    const row = await db.productClusterCandidate.findUniqueOrThrow({ where: { id: gone.id } });
    expect([row.status, row.reviewedById]).toEqual(['PENDING', null]);
  });
});

describe('search log without personal data (M2.1 task 9)', () => {
  it('stores the normalized query without phone numbers, and the first click', async () => {
    const r = await search({ q: 'مانتوي ۰۹۱۲۱۲۳۴۵۶۷' });
    expect(r.logId).toMatch(/^\d+$/);
    const row = await db.searchLog.findUniqueOrThrow({ where: { id: BigInt(r.logId ?? '0') } });
    expect(row.query).toBe('مانتوی #');
    const stored = JSON.stringify(row, (_, v: unknown) =>
      typeof v === 'bigint' ? v.toString() : v,
    );
    expect(stored).not.toMatch(/0912|127\.0\.0\.1|::1/);

    const found = await search({ q: 'مانتوي' });
    const first = found.items[0];
    expect(first).toBeDefined();
    // A click beyond the results is ignored; the first valid click is kept.
    const click = (position: number) =>
      http()
        .post('/v1/public/search/click')
        .send({ logId: found.logId, productId: first?.productId ?? 'x', position })
        .expect(204);
    await click(999);
    await click(1);
    await click(2);
    const clicked = await db.searchLog.findUniqueOrThrow({
      where: { id: BigInt(found.logId ?? '0') },
    });
    expect([clicked.clickedPosition, clicked.clickedProduct]).toEqual([1, first?.productId]);
    // A page after the first is not logged again.
    expect((await search({ q: 'مانتو', page: '2', limit: '1' })).logId).toBeNull();
  });

  it('deletes rows past the retention period', async () => {
    const old = await db.searchLog.create({
      data: {
        query: 'قدیمی',
        filters: {},
        resultCount: 0,
        tookMs: 1,
        at: new Date(Date.now() - 400 * 86_400_000),
      },
    });
    expect(await indexer.pruneLogs()).toBeGreaterThanOrEqual(1);
    expect(await db.searchLog.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await db.searchLog.count()).toBeGreaterThan(0); // recent rows stay
  });
});

describe('feature flag and admin', () => {
  it('the console reports status and rebuilds the index', async () => {
    const admin = await t.admin(nextPhone(), 'SUPER_ADMIN');
    const status = await http()
      .get('/v1/admin/search/status')
      .set(bearer(admin.token))
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(status.body).toMatchObject({ enabled: true, outboxPending: 0 });
    const rebuilt = await http()
      .post('/v1/admin/search/reindex')
      .set(bearer(admin.token))
      .set('Cookie', admin.cookie)
      .expect(200);
    expect((rebuilt.body as { documents: number }).documents).toBeGreaterThanOrEqual(4);
    // The clustered pair is one result after the rebuild too.
    const found = ids(await search({ q: 'روپوش' }));
    expect(found.filter((id) => id === P.manteau || id === P.manteauB)).toHaveLength(1);
  });

  it('console synonyms apply to the live index', async () => {
    const admin = await t.admin(nextPhone(), 'SUPER_ADMIN');
    expect(ids(await search({ q: 'زاکت' }))).toEqual([]);
    await http()
      .put('/v1/admin/search/synonyms')
      .set(bearer(admin.token))
      .set('Cookie', admin.cookie)
      .send({ extra: ['زاکت, شلوار جین'] })
      .expect(200);
    expect(ids(await search({ q: 'زاکت' }))).toEqual([P.jeans]);
    await http()
      .put('/v1/admin/search/synonyms')
      .set(bearer(admin.token))
      .set('Cookie', admin.cookie)
      .send({ extra: ['bad line without comma'] })
      .expect(400);
  });

  it('public search is a 404 while the flag is off', async () => {
    const app2 = await startApp({
      OPENSEARCH_URL: inject('opensearchUrl'),
      OPENSEARCH_INDEX_PREFIX: 'itest-search',
    });
    // startApp switches every feature on; the switch goes off after it, as an admin would do.
    const setPublicSearch = async (on: boolean) => {
      await db.$executeRaw`
        UPDATE settings SET value = jsonb_set(value, '{global,publicSearch}', to_jsonb(${on}::boolean))
        WHERE key = ${FEATURES_KEY}`;
      app2.app.get(SettingsService).invalidate(FEATURES_KEY);
    };
    try {
      await setPublicSearch(false);
      const res = await request(app2.app.getHttpServer()).get('/v1/public/search?q=x').expect(404);
      expect(res.body).toMatchObject({ error: { code: 'SEARCH_DISABLED' } });
    } finally {
      await setPublicSearch(true);
      await app2.app.close();
    }
  });
});
