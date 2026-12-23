// docs/phases/phase-3-intelligence.md M3.1 (ADR 0029): the multi-shop stylist against real
// Postgres and OpenSearch. Two shops sell a men's office wardrobe; the stylist asks for a missing
// budget, then answers with outfits whose totals (items + one shipping per shop) fit the budget,
// in the shopper's size, from in-stock variants only; «عوضش کن» and «این را دارم» work; P95 < 8 s.
import { DEFAULT_PLAN, type ProductView, type StylistResponse } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { SettingsService } from '../../src/infra/settings.service';
import { CreditsService } from '../../src/modules/credits';
import type { SearchIndexer } from '../../src/modules/search';
import { type TestApp, startApp } from './app';
import { emptySearchIndex } from './search-isolation';

let t: TestApp;
let db: PrismaClient;
let indexer: SearchIndexer;
let seq = 0;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const OURS = new Set<string>();

async function seller(slug: string) {
  const owner = await t.login(`+98938${String(5_000_000 + ++seq).slice(-7)}`);
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  const s = { token: owner.token, shopId: (res.body as { id: string }).id };
  await http()
    .put(`/v1/shops/${s.shopId}/channels`)
    .set(bearer(s.token))
    .send({ channels: [{ type: 'WHATSAPP', value: '09121234567' }] })
    .expect(200);
  await http().post(`/v1/shops/${s.shopId}/publish`).set(bearer(s.token)).expect(200);
  return s;
}

async function product(
  s: { token: string; shopId: string },
  title: string,
  categoryId: string,
  variants: { colorName: string; size: string; priceRial: string; stock?: number }[],
) {
  const id = (
    (
      await http()
        .post(`/v1/shops/${s.shopId}/products`)
        .set(bearer(s.token))
        .send({ title, categoryId, gender: 'MALE' })
        .expect(201)
    ).body as ProductView
  ).id;
  await http()
    .put(`/v1/shops/${s.shopId}/products/${id}/variants`)
    .set(bearer(s.token))
    .send({ variants })
    .expect(200);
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
    },
  });
  await http()
    .patch(`/v1/shops/${s.shopId}/products/${id}`)
    .set(bearer(s.token))
    .send({ status: 'ACTIVE' })
    .expect(200);
  OURS.add(id);
  return id;
}

const ask = async (body: object): Promise<StylistResponse> =>
  (await http().post('/v1/public/stylist').send(body).expect(200)).body as StylistResponse;

const P: Record<string, string> = {};

beforeAll(async () => {
  t = await startApp({
    OPENSEARCH_URL: inject('opensearchUrl'),
    OPENSEARCH_INDEX_PREFIX: 'itest-stylist',
  });
  db = createPrismaClient(inject('databaseUrl'));
  // This file asks more than the default 30 a minute from one address (the P95 run alone is 20).
  const config = {
    shippingRial: DEFAULT_PLAN.shippingRial.toString(),
    lambda: DEFAULT_PLAN.lambda,
    retrieve: 30,
    perMinutePerIp: 120,
  };
  await db.setting.upsert({
    where: { key: 'stylist.config' },
    create: { key: 'stylist.config', value: config },
    update: { value: config },
  });
  indexer = await emptySearchIndex(t.app, db);
  const a = await seller('styl-a');
  const b = await seller('styl-b');
  P.shirtA = await product(a, 'پیراهن مردانه آکسفورد', 'top.shirt', [
    { colorName: 'سفید', size: 'L', priceRial: '14500000' },
    { colorName: 'آبی روشن', size: 'L', priceRial: '14500000' },
    { colorName: 'سفید', size: 'M', priceRial: '14500000' },
  ]);
  P.shirtB = await product(b, 'پیراهن مردانه کتان', 'top.shirt', [
    { colorName: 'سرمه‌ای', size: 'L', priceRial: '9800000' },
  ]);
  P.trousersA = await product(a, 'شلوار پارچه‌ای مردانه کلاسیک', 'bottom.trousers', [
    { colorName: 'طوسی', size: '42', priceRial: '16500000' },
    { colorName: 'مشکی', size: '44', priceRial: '16500000' },
  ]);
  P.trousersB = await product(b, 'شلوار کتان مردانه', 'bottom.trousers', [
    { colorName: 'کرم', size: '42', priceRial: '11200000' },
    { colorName: 'مشکی', size: '42', priceRial: '11200000', stock: 0 },
  ]);
  P.jacketA = await product(a, 'کت تک مردانه', 'outer.jacket', [
    { colorName: 'سرمه‌ای', size: 'L', priceRial: '38000000' },
  ]);
  while ((await indexer.drain()) > 0) {
    // the whole outbox
  }
  await indexer.refresh();
}, 180_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('M3.1 multi-shop stylist', () => {
  // Owner, 1405/09/22: only the text is required; nothing else is asked.
  it('asks only for the text; without a budget it answers with no price limit', async () => {
    const empty = await ask({ text: '   ' });
    expect(empty.question).toBe('TEXT');
    expect(empty.outfits).toEqual([]);
    const r = await ask({ text: 'یه ست مردانه برای اداره می‌خوام', need: { sizes: { TOP: 'L' } } });
    expect(r.question).toBeNull();
    expect(r.need).toMatchObject({ occasion: 'OFFICE', gender: 'MALE', budgetRial: null });
    expect(r.outfits.length).toBeGreaterThan(0);
    for (const o of r.outfits) {
      expect(o.facts.map((f) => f.code)).not.toContain('WITHIN_BUDGET');
      for (const i of o.items) expect(OURS.has(i.productId)).toBe(true);
    }
  });

  it("no occasion and no gender: everyday outfits, men's when only men's exist", async () => {
    const r = await ask({ text: 'یه استایل جذاب و ترند میخوام', need: { sizes: { TOP: 'L' } } });
    expect(r.question).toBeNull();
    expect(r.need.occasion).toBeNull();
    expect(r.need.gender).toBeNull();
    // Only men's products in this test catalog: the women's plan is empty, the men's one is not.
    expect(r.outfits.length + (r.empty ? 1 : 0)).toBeGreaterThan(0);
  });

  // Owner, 1405/09/23: «یه شال دخترونه میخوام» got outfits without a shawl.
  it('a named piece is in every outfit; a piece no shop has is NO_PRODUCTS', async () => {
    const jacket = await ask({ text: 'یه کت مردونه برای اداره', need: { sizes: { TOP: 'L' } } });
    expect(jacket.need).toMatchObject({ gender: 'MALE', items: ['outer.jacket'] });
    expect(jacket.outfits.length).toBeGreaterThan(0);
    for (const o of jacket.outfits) {
      expect(o.items.map((x) => x.productId)).toContain(P.jacketA);
    }
    const scarf = await ask({ text: 'یه شال مردونه میخوام' });
    expect(scarf.need.items).toEqual(['acc.scarf']);
    expect(scarf.outfits).toEqual([]);
    expect(scarf.empty).toBe('NO_PRODUCTS');
  });

  // Owner, 1405/09/23: «کلا هرچی مینویسم نتیجه‌ای نداره».
  it('an occasion no shop can dress falls back to the nearest one, and says so', async () => {
    // No men's T-shirt or sweatshirt here: SPORT cannot be dressed, CASUAL (a shirt) can.
    const r = await ask({ text: 'یه ست ورزشی مردونه', need: { sizes: { TOP: 'L' } } });
    expect(r.need.occasion).toBe('SPORT');
    expect(r.outfits.length).toBeGreaterThan(0);
    expect(r.fallback).toEqual({ occasion: 'CASUAL', itemOnly: false });
    const asked = await ask({ text: 'یه ست مردانه برای اداره', need: { sizes: { TOP: 'L' } } });
    expect(asked.fallback).toBeNull();
  });

  it('a named piece with a budget: the budget goes to that piece when no full outfit fits', async () => {
    const budget = 15_000_000n; // ۱٫۵ میلیون تومان: a shirt, never shirt and trousers
    const r = await ask({ text: 'یه پیرهن مردونه زیر یک و نیم میلیون' });
    expect(r.need).toMatchObject({ items: ['top.shirt'], budgetRial: budget.toString() });
    expect(r.itemNames).toEqual(['پیراهن']);
    expect(r.outfits.length).toBeGreaterThan(0);
    expect(r.fallback).toEqual({ occasion: null, itemOnly: true });
    for (const o of r.outfits) {
      expect(BigInt(o.totalRial) <= budget).toBe(true);
      expect(o.items.some((i) => i.productId === P.shirtA || i.productId === P.shirtB)).toBe(true);
    }
  });

  it('the named piece comes in the color asked for, in Persian, Finglish or English', async () => {
    for (const text of ['یه پیراهن مردونه سفید', 'pirhan mardoone sefid', "white men's shirt"]) {
      const r = await ask({ text, need: { sizes: { TOP: 'L' } } });
      expect(r.need).toMatchObject({ gender: 'MALE', items: ['top.shirt'], colors: ['سفید'] });
      expect(r.outfits.length).toBeGreaterThan(0);
      for (const o of r.outfits) {
        const top = o.items.find((i) => i.slot === 'TOP');
        expect(top?.productId).toBe(P.shirtA);
        expect(top?.color).toBe('سفید');
        expect(top?.choices?.map((choice) => choice.size).sort()).toEqual(['L', 'M']);
        expect(top?.choices).toContainEqual({
          variantId: top?.variantId,
          size: 'L',
          priceRial: top?.priceRial,
        });
      }
    }
  });

  it('does not silently replace an explicitly required color when it is unavailable', async () => {
    const red = await ask({ text: 'پیراهن مردانه فقط قرمز میخوام' });
    expect(red.need.colors).toContain('قرمز');
    expect(red.outfits).toHaveLength(0);
    const white = await ask({ text: 'پیراهن مردانه فقط سفید میخوام' });
    expect(white.outfits.length).toBeGreaterThan(0);
    for (const o of white.outfits)
      expect(o.items.find((i) => i.slot === 'TOP')?.color).toBe('سفید');
  });

  it('answers within the budget, in the size, from stock, with facts', async () => {
    const budget = 50_000_000n; // ۵ میلیون تومان
    const r = await ask({
      text: 'ست مردانه برای اداره تا ۵ میلیون تومن',
      need: { sizes: { TOP: 'L', BOTTOM: '42' } },
    });
    expect(r.question).toBeNull();
    expect(r.need.budgetRial).toBe(budget.toString());
    expect(r.outfits.length).toBeGreaterThan(0);
    for (const o of r.outfits) {
      const items = o.items.reduce((a, i) => a + BigInt(i.priceRial), 0n);
      expect(BigInt(o.totalRial)).toBe(items + BigInt(o.shippingRial));
      expect(BigInt(o.totalRial) <= budget).toBe(true);
      for (const i of o.items) {
        expect(OURS.has(i.productId)).toBe(true);
        if (i.slot === 'TOP' || i.slot === 'OUTER') expect(i.size).toBe('L');
        if (i.slot === 'BOTTOM') expect(i.size).toBe('42');
        // The black trousers of shop B are out of stock.
        expect(!(i.productId === P.trousersB && i.color === 'مشکی')).toBe(true);
      }
      expect(o.facts.map((f) => f.code)).toContain('WITHIN_BUDGET');
      expect(o.facts.map((f) => f.code)).toContain('YOUR_SIZE');
    }
    const single = r.outfits.find((o) => o.kind === 'SINGLE_SHOP');
    if (single) expect(new Set(single.items.map((i) => i.shopSlug)).size).toBe(1);
  });

  it('«عوضش کن» excludes a piece; «… دارم» leaves its slot out', async () => {
    const first = await ask({ text: 'ست مردانه اداری تا ۵ میلیون', need: { sizes: { TOP: 'L' } } });
    const top = first.outfits[0]?.items.find((i) => i.slot === 'TOP')?.productId;
    expect(top).toBeDefined();
    const swapped = await ask({
      text: 'ست مردانه اداری تا ۵ میلیون',
      need: { sizes: { TOP: 'L' }, exclude: [top ?? ''] },
    });
    for (const o of swapped.outfits) expect(o.items.map((i) => i.productId)).not.toContain(top);
    const owned = await ask({ text: 'ست مردانه اداری تا ۵ میلیون، شلوار مشکی دارم' });
    expect(owned.need.owned).toContain('BOTTOM');
    for (const o of owned.outfits) expect(o.items.map((i) => i.slot)).not.toContain('BOTTOM');
  });

  it('a budget below any outfit says so', async () => {
    const r = await ask({ text: 'ست مردانه اداری تا ۵۰۰ هزار تومن' });
    expect(r.outfits).toEqual([]);
    expect(r.empty).toBe('NOTHING_FITS');
  });

  it('P95 of the answer stays under 8 seconds', async () => {
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const started = Date.now();
      await ask({
        text: `ست مردانه برای اداره تا ${String(4 + (i % 3))} میلیون`,
        need: { sizes: { TOP: 'L' } },
      });
      times.push(Date.now() - started);
    }
    times.sort((x, y) => x - y);
    expect(times[Math.ceil(times.length * 0.95) - 1]).toBeLessThan(8_000);
  });

  // Owner, 1405/09/24: «یه استایل جاگر و یه هودی خفن پسرونه میخوام». Both pieces, the jogger as a
  // jogger (not the cheaper dress trousers), across two shops in one outfit.
  it('two named pieces with their style words, from two shops in one outfit', async () => {
    const c = await seller('styl-c');
    const d = await seller('styl-d');
    const jogger = await product(d, 'شلوار جاگر مردانه نخی', 'bottom.trousers', [
      { colorName: 'مشکی', size: '42', priceRial: '13000000' },
    ]);
    const hoodie = await product(c, 'هودی مردانه کلاه‌دار', 'top.sweatshirt', [
      { colorName: 'طوسی', size: 'L', priceRial: '12000000' },
    ]);
    while ((await indexer.drain()) > 0) {
      // the whole outbox
    }
    await indexer.refresh();
    const r = await ask({ text: 'یه استایل جاگر و یه هودی خفن پسرونه میخوام' });
    expect(r.need).toMatchObject({
      gender: 'MALE',
      styles: { 'bottom.trousers': 'جاگر', 'top.sweatshirt': 'هودی' },
    });
    expect([...r.need.items].sort()).toEqual(['bottom.trousers', 'top.sweatshirt']);
    expect(r.outfits.length).toBeGreaterThan(0);
    for (const o of r.outfits) {
      const ids = o.items.map((x) => x.productId);
      expect(ids).toContain(jogger);
      expect(ids).toContain(hoodie);
      expect(ids).not.toContain(P.trousersB);
      expect(o.shopCount).toBe(new Set(o.items.map((x) => x.shopSlug)).size);
    }
    expect(r.outfits.some((o) => o.shopCount >= 2)).toBe(true);
  });
});

it('buyer AI: explicit price, no double charge, no charge for cache, failure or no outfits', async () => {
  const { token, userId } = await t.login('+989380090017');
  const settings = t.app.get(SettingsService);
  const credits = t.app.get(CreditsService);
  const owner = { userId };
  const text = 'ست مردانه برای اداره';
  const send = (key: string, price = 1, word = text) =>
    http()
      .post('/v1/public/stylist/expert')
      .set(bearer(token))
      .set('Idempotency-Key', key)
      .send({ text: word, credits: price });
  const run = async (key: string, word: string, fail = false, child = false) => {
    const pending = send(key, 1, word).then((r) => r);
    await expect
      .poll(async () =>
        db.job.findFirst({
          where: { createdByUserId: userId, type: 'STYLIST_PARSE', status: 'QUEUED' },
        }),
      )
      .toBeTruthy();
    expect((await credits.find(owner))?.reserved).toBe(1);
    await db.job.updateMany({
      where: { createdByUserId: userId, type: 'STYLIST_PARSE', status: 'QUEUED' },
      data: {
        finishedAt: new Date(),
        status: fail ? 'FAILED' : 'SUCCEEDED',
        qc: {
          stylist: {
            gender: 'MALE',
            forChild: child,
            occasion: 'OFFICE',
            pieces: [],
            colors: [],
            avoidColors: [],
            modest: false,
            owned: [],
            vibe: 'کلاسیک',
          },
        },
      },
    });
    return pending;
  };
  await settings.set('stylist.expert', { enabled: true, waitMs: 4500, cacheHours: 1 });
  try {
    await http().post('/v1/public/stylist/expert').send({ text, credits: 1 }).expect(401);
    await send('changed', 2).expect(400);
    const low = await send('low');
    expect(low.body).toMatchObject({ error: { code: 'CREDITS_INSUFFICIENT' } });
    await credits.adminGrant({
      owner,
      direction: 'GRANT',
      amount: 5,
      reasonCode: 'TEST',
      reasonText: 'integration',
      idempotencyKey: 'buyer-expert-' + userId,
      actorUserId: userId,
    });
    const first = await run('one', text);
    expect(first.body).toMatchObject({ charged: 1 });
    expect((await send('one')).body).toEqual(first.body);
    expect((await send('cached')).body).toMatchObject({ charged: 0 });
    expect((await run('failed', 'برای دفتر لباس مردانه', true)).body).toMatchObject({ charged: 0 });
    expect((await run('empty', 'برای مهمانی فردا', false, true)).body).toMatchObject({
      charged: 0,
    });
    expect(await credits.find(owner)).toMatchObject({ balance: 4, reserved: 0 });
  } finally {
    await settings.set('stylist.expert', { enabled: false, waitMs: 7000, cacheHours: 24 });
  }
});
it('anchors a chosen piece and colour within the original stock and size checks', async () => {
  const r = await ask({
    text: 'ست مردانه برای اداره',
    need: { anchor: { slot: 'TOP', productId: P.shirtA, color: 'سفید' }, sizes: { TOP: 'L' } },
  });
  expect(r.outfits.length).toBeGreaterThan(0);
  for (const o of r.outfits)
    expect(o.items.find((x) => x.slot === 'TOP')).toMatchObject({
      productId: P.shirtA,
      color: 'سفید',
      size: 'L',
    });
});
it('link voting contains only public references and each buyer has one changeable vote', async () => {
  const { token } = await t.login('+989380090018');
  const url = '/v1/public/stylist/polls';
  const body = {
    looks: [[{ slug: 'styl-a', productId: P.shirtA }], [{ slug: 'styl-b', productId: P.shirtB }]],
  };
  await http().post(url).send(body).expect(401);
  await http()
    .post(url)
    .set(bearer(token))
    .send({ ...body, photo: 'no' })
    .expect(400);
  const { id } = (await http().post(url).set(bearer(token)).send(body).expect(201)).body as {
    id: string;
  };
  const poll = url + '/' + id;
  const choose = (index: number) => http().post(poll).set(bearer(token)).send({ index });
  await choose(2).expect(400);
  await choose(1).expect(201);
  await choose(1).expect(201);
  expect((await http().get(poll)).body).toEqual({ ...body, votes: [0, 1] });
  expect((await choose(0)).body).toEqual({ ...body, votes: [1, 0] });
});
