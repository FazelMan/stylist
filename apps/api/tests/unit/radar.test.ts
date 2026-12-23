// ADR 0047: market radar. Real pages of the owner's shops, saved on 2026-12-14 and cut down to
// their <title> and JSON-LD (tests/fixtures/radar), served by a fake transport: no network.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CATEGORY_SEED } from '@stylist/db/seed-data';
import { describe, expect, it } from 'vitest';
import type { SafeResponse } from '../../src/common/safe-fetch';
import { SafeFetchError } from '../../src/common/safe-fetch';
import { type StoredItem, answer } from '../../src/modules/radar/answer';
import { type CrawlSource, crawl } from '../../src/modules/radar/crawler';
import {
  cleanTitle,
  isBotChallenge,
  productFromHtml,
  productsFromWooStore,
} from '../../src/modules/radar/extract';
import {
  PoliteClient,
  RadarFetchError,
  type RadarTransport,
  siteHosts,
} from '../../src/modules/radar/polite-client';
import { RADAR_USER_AGENT, parseRobots } from '../../src/modules/radar/robots';
import { newestFirst, parseSitemap } from '../../src/modules/radar/sitemap';
import { type ShopFacts, toItem, toRial } from '../../src/modules/radar/understand';

const FIX = path.join(__dirname, '../fixtures/radar');
const fixture = (name: string) => readFileSync(path.join(FIX, name), 'utf8');

const RIAL: ShopFacts = { priceUnit: 'RIAL', noPrice: false, defaultGender: null };
const TOMAN: ShopFacts = { priceUnit: 'TOMAN', noPrice: false, defaultGender: null };

// ---------- a fake site ----------

interface Served {
  status?: number;
  body?: string;
  headers?: Record<string, string>;
  error?: SafeFetchError;
}

/** Serves fixed answers by URL (404 otherwise) and records every request and every pause. */
function fakeSite(routes: Record<string, Served>) {
  const requested: string[] = [];
  const pauses: number[] = [];
  let clock = 0;
  const transport: RadarTransport = (url) => {
    requested.push(url);
    clock += 50; // each request takes 50 ms
    const r = routes[url] ?? { status: 404, body: 'not found' };
    if (r.error) return Promise.reject(r.error);
    const res: SafeResponse = {
      status: r.status ?? 200,
      headers: r.headers ?? {},
      body: Buffer.from(r.body ?? '', 'utf8'),
    };
    return Promise.resolve(res);
  };
  const client = (domain: string, delayMs = 1500) =>
    new PoliteClient(transport, siteHosts(domain), {
      delayMs,
      timeoutMs: 1000,
      sleep: (ms) => {
        pauses.push(ms);
        clock += ms;
        return Promise.resolve();
      },
      now: () => clock,
    });
  return { transport, requested, pauses, client };
}

const CELEBON: CrawlSource = {
  baseUrl: 'https://www.celebon.ir',
  method: 'SITEMAP_JSONLD',
  sitemapUrl: null,
  productPattern: '^/product/[^/]+/?$',
  maxItems: 300,
};

function celebonSite(extra: Record<string, Served> = {}) {
  const page = fixture('celebon.product.html');
  return fakeSite({
    'https://www.celebon.ir/robots.txt': { body: fixture('celebon.robots.txt') },
    'https://www.celebon.ir/sitemap.xml': { body: fixture('celebon.sitemap-index.xml') },
    'https://www.celebon.ir/product-sitemap1.xml': { body: fixture('celebon.product-sitemap.xml') },
    'https://www.celebon.ir/product/mens-t-shirt-4296/': { body: page },
    'https://www.celebon.ir/product/mens-ploshirt-3990/': { body: page },
    'https://www.celebon.ir/product/womens-scarf-4320/': { body: page },
    'https://www.celebon.ir/product/mens-t-shirt-3807/': { body: page },
    'https://www.celebon.ir/product/men-hoodie-4415/': { body: page },
    ...extra,
  });
}

// ---------- robots.txt ----------

describe('robots.txt (RFC 9309)', () => {
  it('reads the * group of a real file: products allowed, admin and filters disallowed', () => {
    const r = parseRobots(fixture('celebon.robots.txt'));
    expect(r.allowed('/product/mens-cover-4280/')).toBe(true);
    expect(r.allowed('/wp-admin/admin-ajax.php')).toBe(false);
    expect(r.allowed('/rn/blue/')).toBe(false);
  });

  it('wildcards and query strings (lc-man.com)', () => {
    const r = parseRobots(fixture('lcman.robots.txt'));
    expect(r.allowed('/product/208279/کت-تک-پشمی')).toBe(true);
    expect(r.allowed('/product/208279?color=2')).toBe(false);
    expect(r.allowed('/cart')).toBe(false);
    expect(r.sitemaps).toEqual(['https://www.lc-man.com/sitemap.xml']);
  });

  it('narianco forbids per_page, so the Store API is called without it', () => {
    const r = parseRobots(fixture('narianco.robots.txt'));
    expect(r.allowed('/wp-json/wc/store/v1/products?per_page=100')).toBe(false);
    expect(r.allowed('/wp-json/wc/store/v1/products?page=2')).toBe(true);
  });

  it('a group for other bots is not ours; the longest rule wins and Allow wins a tie', () => {
    const r = parseRobots(
      [
        'User-agent: ClaudeBot',
        'User-agent: GPTBot',
        'Allow: /',
        '',
        'User-agent: *',
        'Disallow: /products/detail*',
        'Allow: /products/detail/open',
        'Disallow: /x$',
        'Disallow: /tie',
        'Allow: /tie',
        'Crawl-delay: 4',
      ].join('\n'),
    );
    expect(r.allowed('/products/detail/12')).toBe(false);
    expect(r.allowed('/products/detail/open/1')).toBe(true);
    expect(r.allowed('/x')).toBe(false);
    expect(r.allowed('/x/y')).toBe(true);
    expect(r.allowed('/tie')).toBe(true);
    expect(r.crawlDelayS).toBe(4);
  });

  it('a group naming us is used instead of *', () => {
    const r = parseRobots('User-agent: *\nAllow: /\n\nUser-agent: StylistRadar\nDisallow: /\n');
    expect(r.allowed('/product/1')).toBe(false);
    expect(RADAR_USER_AGENT).toBe('StylistRadar/1.0');
  });

  it('an empty Disallow allows everything', () => {
    expect(parseRobots('User-agent: *\nDisallow:\n').allowed('/anything')).toBe(true);
  });
});

// ---------- sitemaps ----------

describe('sitemaps', () => {
  it('an index lists its children; a urlset its pages with lastmod', () => {
    const index = parseSitemap(fixture('celebon.sitemap-index.xml'));
    expect(index?.kind).toBe('index');
    expect(index?.entries.map((e) => e.loc)).toContain(
      'https://www.celebon.ir/product-sitemap1.xml',
    );
    const pages = parseSitemap(fixture('lcman.sitemap-1.xml'));
    expect(pages?.kind).toBe('urlset');
    expect(pages?.entries).toHaveLength(6);
    expect(pages?.entries[2]?.loc).toBe(
      'https://www.lc-man.com/product/208279/کت-تک-پشمی-راه-راه-کرم-79',
    );
  });

  it('newest first by lastmod', () => {
    const sorted = newestFirst(parseSitemap(fixture('celebon.product-sitemap.xml'))?.entries ?? []);
    expect(sorted.at(-1)?.loc).toBe('https://www.celebon.ir/product/men-hoodie-4415/');
  });

  it('not a sitemap: null', () => {
    expect(parseSitemap('<!DOCTYPE html><html></html>')).toBeNull();
  });
});

// ---------- product data of each shop ----------

describe('JSON-LD of real product pages', () => {
  it('celebon: Rank Math @graph, «خرید … | site» title, gender and category fields', () => {
    const p = productFromHtml(
      fixture('celebon.product.html'),
      'https://www.celebon.ir/product/mens-cover-4280/',
    );
    expect(p).toMatchObject({
      title: 'کاور مردانه کد 4280',
      price: { amount: 9048000n, currency: 'IRR' },
      inStock: false,
      imageUrl: 'https://www.celebon.ir/wp-content/uploads/2023/07/1-22-scaled.jpg',
    });
    expect(p?.hints.join(' ')).toContain('مردانه');
  });

  it('lc-man writes toman under «IRR»: the shop unit makes it rial', () => {
    const p = productFromHtml(
      fixture('lcman.product.html'),
      'https://www.lc-man.com/product/142904/x',
    );
    expect(p?.price).toEqual({ amount: 2800000n, currency: 'IRR' });
    expect(toRial(p?.price ?? null, TOMAN)).toBe(28000000n);
    expect(p?.title).toBe('کمربند چرم فلوتر قلاب دودی براق 3/1');
  });

  it('serge: offers as a list, in stock', () => {
    const p = productFromHtml(
      fixture('serge.product.html'),
      'https://www.sergestyle.com/product/x',
    );
    expect(p).toMatchObject({
      title: 'شلوار تریکو زنانه سرژه',
      price: { amount: 4989000n, currency: 'IRR' },
      inStock: true,
    });
    expect(toRial(p?.price ?? null, TOMAN)).toBe(49890000n);
  });

  it('patanjameh, nillmary and bodyspinner: rial as labelled', () => {
    for (const [file, amount] of [
      ['patanjameh.product.html', 8800000n],
      ['nillmary.product.html', 31000000n],
      ['bodyspinner.product.html', 98890000n],
    ] as const) {
      const p = productFromHtml(fixture(file), 'https://example.ir/p');
      expect(toRial(p?.price ?? null, RIAL), file).toBe(amount);
    }
  });

  it('sarak publishes a USD figure: no price, but the product is still read', () => {
    const p = productFromHtml(fixture('sarak.product.html'), 'https://sarak-co.com/product/x');
    expect(p?.title).toBe('بلوز دورس چاپدار مردانه مدل 4591');
    expect(p?.price?.currency).toBe('USD');
    expect(toRial(p?.price ?? null, RIAL)).toBeNull();
    expect(p?.inStock).toBe(false); // SoldOut
  });

  it('a page without Product JSON-LD: null', () => {
    expect(
      productFromHtml(
        '<html><script type="application/ld+json">{"@type":"WebSite"}</script></html>',
        'https://x.ir/',
      ),
    ).toBeNull();
  });

  it('ProductGroup variants give colors, sizes, the cheapest price and stock', () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'ProductGroup',
      name: 'مانتو کتان',
      hasVariant: [
        {
          '@type': 'Product',
          color: 'مشکی',
          size: 'L',
          offers: {
            price: '25000000',
            priceCurrency: 'IRR',
            availability: 'https://schema.org/OutOfStock',
          },
        },
        {
          '@type': 'Product',
          color: 'کرم',
          size: 'XL',
          offers: {
            price: '23000000',
            priceCurrency: 'IRR',
            availability: 'https://schema.org/InStock',
            priceSpecification: [
              { priceType: 'https://schema.org/StrikethroughPrice', price: '30000000' },
            ],
          },
        },
      ],
    })}</script>`;
    const p = productFromHtml(html, 'https://x.ir/p/1');
    expect(p).toMatchObject({
      colors: ['مشکی', 'کرم'],
      sizes: ['L', 'XL'],
      price: { amount: 23000000n },
      regular: { amount: 30000000n },
      inStock: true,
    });
  });

  it('cleanTitle', () => {
    expect(cleanTitle('خرید و قیمت شلوار جین | فروشگاه X')).toBe('شلوار جین');
    expect(cleanTitle('هودی &amp; سویشرت')).toBe('هودی & سویشرت');
  });

  it('a bot challenge page is recognised (never worked around)', () => {
    expect(isBotChallenge(200, '<section class="error-section error-section--waiting">')).toBe(
      true,
    );
    expect(isBotChallenge(200, fixture('celebon.product.html'))).toBe(false);
  });
});

describe('WooCommerce Store API (narianco)', () => {
  it('IRT prices become rial; colours and sizes from attributes; category as a hint', () => {
    const [p] = productsFromWooStore(JSON.parse(fixture('narianco.store-products.json')));
    expect(p).toMatchObject({
      title: 'جکت بامبر جیر پایین کش',
      url: 'https://narianco.com/product/2053180/',
      price: { amount: 18988000n, currency: 'IRT' },
      regular: null,
      inStock: true,
      hints: ['کت و جلیقه'],
    });
    expect(p?.colors).toContain('مشکی');
    expect(p?.sizes).toContain('L/XL');
    expect(toRial(p?.price ?? null, RIAL)).toBe(189880000n);
  });

  it('entries of another shape are skipped', () => {
    expect(productsFromWooStore([{ id: 1 }, 'x'])).toEqual([]);
  });
});

describe('toItem: one vocabulary with the question', () => {
  it('celebon cover: men from the shop’s gender field', () => {
    const raw = productFromHtml(
      fixture('celebon.product.html'),
      'https://www.celebon.ir/product/mens-cover-4280/',
    );
    if (!raw) throw new Error('no product');
    const item = toItem(raw, RIAL, CATEGORY_SEED);
    expect(item).toMatchObject({ gender: 'MALE', priceRial: 9048000n, inStock: false });
  });

  it('bodyspinner: «سوئي شرت» is a sweatshirt; /fa/man/ says men', () => {
    const url = 'https://bodyspinner.co/fa/man/%D8%B3%D9%88%D8%A6%D9%8A-%D8%B4%D8%B1%D8%AA/12092';
    const raw = productFromHtml(fixture('bodyspinner.product.html'), url);
    if (!raw) throw new Error('no product');
    expect(toItem(raw, RIAL, CATEGORY_SEED)).toMatchObject({
      category: 'top.sweatshirt',
      gender: 'MALE',
      priceRial: 98890000n,
    });
  });

  it('narianco bomber: a jacket, women by the shop default, colours understood', () => {
    const [raw] = productsFromWooStore(JSON.parse(fixture('narianco.store-products.json')));
    if (!raw) throw new Error('no product');
    const item = toItem(raw, { ...RIAL, defaultGender: 'FEMALE' }, CATEGORY_SEED);
    expect(item).toMatchObject({ category: 'outer.jacket', gender: 'FEMALE' });
    expect(item.colors).toEqual(expect.arrayContaining(['مشکی', 'زرشکی', 'سرمه‌ای']));
  });

  it('a shop without trustworthy prices stores none', () => {
    const raw = productFromHtml(
      fixture('patanjameh.product.html'),
      'https://patanjameh.ir/product/gi-1/pi-2',
    );
    if (!raw) throw new Error('no product');
    expect(toItem(raw, { ...RIAL, noPrice: true }, CATEGORY_SEED).priceRial).toBeNull();
  });
});

// ---------- the polite client and the crawl ----------

describe('polite crawl', () => {
  it('celebon: robots → sitemap index → product sitemap → pages, 1.5 s apart', async () => {
    const site = celebonSite();
    const client = site.client('celebon.ir');
    const r = await crawl(client, CELEBON);
    expect(r.status).toBe('OK');
    expect(r.products.map((p) => p.url)).toHaveLength(5);
    expect(site.requested[0]).toBe('https://www.celebon.ir/robots.txt');
    // «/shop/» is in the product sitemap but is not a product page.
    expect(site.requested).not.toContain('https://www.celebon.ir/shop/');
    // Every pause keeps the gap between two requests at 1.5 s at least.
    expect(site.pauses.length).toBe(site.requested.length - 1);
    for (const p of site.pauses) expect(p).toBeGreaterThanOrEqual(1450);
    expect(client.requests).toBe(site.requested.length);
  });

  it('maxItems caps the pages read', async () => {
    const site = celebonSite();
    const r = await crawl(site.client('celebon.ir'), { ...CELEBON, maxItems: 2 });
    expect(r.products).toHaveLength(2);
  });

  it('a page robots.txt forbids is never requested', async () => {
    const site = celebonSite({
      'https://www.celebon.ir/robots.txt': {
        body: `${fixture('celebon.robots.txt')}\nDisallow: /product/womens-*\n`,
      },
    });
    const r = await crawl(site.client('celebon.ir'), CELEBON);
    expect(r.skippedByRobots).toBe(1);
    expect(site.requested.some((u) => u.includes('womens-scarf'))).toBe(false);
  });

  it('Crawl-delay above ours is respected (capped at 30 s)', async () => {
    const site = celebonSite({
      'https://www.celebon.ir/robots.txt': { body: 'User-agent: *\nCrawl-delay: 5\n' },
    });
    await crawl(site.client('celebon.ir'), { ...CELEBON, maxItems: 2 });
    expect(Math.min(...site.pauses.slice(1))).toBeGreaterThanOrEqual(4950);
  });

  it('a missing page makes the run PARTIAL, not silent', async () => {
    const site = celebonSite({
      'https://www.celebon.ir/product/men-hoodie-4415/': { status: 500 },
    });
    const r = await crawl(site.client('celebon.ir'), CELEBON);
    expect(r).toMatchObject({ status: 'PARTIAL', failedPages: 1 });
    expect(r.products).toHaveLength(4);
  });

  it('robots.txt unreachable: the shop is not read at all', async () => {
    const site = celebonSite({
      'https://www.celebon.ir/robots.txt': { error: new SafeFetchError('TIMEOUT') },
    });
    const r = await crawl(site.client('celebon.ir'), CELEBON);
    expect(r).toMatchObject({ status: 'FAILED', errorCode: 'ROBOTS_UNAVAILABLE' });
    expect(site.requested).toHaveLength(1);
  });

  it('robots.txt 404 allows everything (RFC 9309)', async () => {
    const site = celebonSite({ 'https://www.celebon.ir/robots.txt': { status: 404 } });
    const r = await crawl(site.client('celebon.ir'), CELEBON);
    expect(r.status).toBe('OK');
  });

  it('a bot challenge stops the shop (salian)', async () => {
    const challenge =
      '<html><section class="error-section error-section--waiting"></section></html>';
    const site = fakeSite({
      'https://www.salian.com/robots.txt': { status: 200, body: challenge },
    });
    const r = await crawl(site.client('salian.com'), {
      ...CELEBON,
      baseUrl: 'https://www.salian.com',
    });
    expect(r).toMatchObject({ status: 'FAILED', errorCode: 'BOT_CHALLENGE' });
  });

  it('redirects are followed inside the shop only', async () => {
    const site = fakeSite({
      'https://celebon.ir/robots.txt': {
        status: 301,
        headers: { location: 'https://www.celebon.ir/robots.txt' },
      },
      'https://www.celebon.ir/robots.txt': { body: 'User-agent: *\nAllow: /\n' },
      'https://www.celebon.ir/elsewhere': {
        status: 302,
        headers: { location: 'https://evil.example/' },
      },
    });
    const client = site.client('celebon.ir');
    expect((await client.get('https://celebon.ir/robots.txt', 1000)).url).toBe(
      'https://www.celebon.ir/robots.txt',
    );
    await expect(client.get('https://www.celebon.ir/elsewhere', 1000)).rejects.toEqual(
      new RadarFetchError('REDIRECT_OFFSITE'),
    );
    expect(site.requested).not.toContain('https://evil.example/');
  });

  it('sitemap with only category pages: NO_PRODUCT_URLS', async () => {
    const site = fakeSite({
      'https://www.webpoosh.com/robots.txt': { body: 'User-agent: *\nAllow: /\n' },
      'https://www.webpoosh.com/sitemap.xml': {
        body: '<urlset><url><loc>https://www.webpoosh.com/pages/about</loc></url></urlset>',
      },
    });
    const r = await crawl(site.client('webpoosh.com'), {
      ...CELEBON,
      baseUrl: 'https://www.webpoosh.com',
      productPattern: null,
    });
    expect(r).toMatchObject({ status: 'FAILED', errorCode: 'NO_PRODUCT_URLS' });
  });

  it('bodyspinner: products told apart from category pages by the URL pattern', async () => {
    const page = fixture('bodyspinner.product.html');
    const sitemap = fixture('bodyspinner.sitemap.xml');
    const products = (parseSitemap(sitemap)?.entries ?? [])
      .map((e) => e.loc)
      .filter((u) => /\/\d+$/.test(u));
    const site = fakeSite({
      'https://bodyspinner.co/robots.txt': { body: fixture('bodyspinner.robots.txt') },
      'https://www.bodyspinner.co/sitemap.xml': { body: sitemap },
      ...Object.fromEntries(products.map((u) => [u, { body: page }])),
    });
    const r = await crawl(site.client('bodyspinner.co'), {
      ...CELEBON,
      baseUrl: 'https://bodyspinner.co',
      productPattern: '^/fa/[^/]+/[^/]+/[0-9]+$',
    });
    expect(r.status).toBe('OK');
    expect(r.products).toHaveLength(4);
  });

  it('narianco Store API: pages without per_page until an empty page', async () => {
    const api = 'https://narianco.com/wp-json/wc/store/v1/products';
    const site = fakeSite({
      'https://narianco.com/robots.txt': { body: fixture('narianco.robots.txt') },
      [`${api}?page=1`]: { body: fixture('narianco.store-products.json') },
      [`${api}?page=2`]: { body: '[]' },
    });
    const r = await crawl(site.client('narianco.com'), {
      ...CELEBON,
      baseUrl: 'https://narianco.com',
      method: 'WC_STORE_API',
      productPattern: null,
    });
    expect(r.status).toBe('OK');
    expect(r.products).toHaveLength(2);
    expect(site.requested.every((u) => !u.includes('per_page'))).toBe(true);
  });

  it('stops between two requests when asked (shutdown)', async () => {
    const site = celebonSite();
    let n = 0;
    const r = await crawl(site.client('celebon.ir'), CELEBON, () => (n += 1) > 2);
    expect(r.errorCode).toBe('INTERRUPTED');
    expect(r.products.length).toBeLessThan(5);
  });
});

// ---------- answering ----------

let id = 0;
function item(p: Partial<StoredItem> & { title: string; shopName: string }): StoredItem {
  id += 1;
  const raw = {
    url: `https://${p.shopName}.ir/product/${String(id)}`,
    title: p.title,
    hints: [],
    price: null,
    regular: null,
    inStock: null,
    imageUrl: null,
    colors: p.colors ?? [],
    sizes: p.sizes ?? [],
  };
  const understood = toItem(raw, { ...RIAL, defaultGender: p.gender ?? null }, CATEGORY_SEED);
  return {
    id: `i${String(id)}`,
    sourceId: `radar_${p.shopName}`,
    shopName: p.shopName,
    url: raw.url,
    title: p.title,
    titleNorm: understood.titleNorm,
    category: understood.category,
    gender: understood.gender,
    colors: understood.colors,
    sizes: p.sizes ?? [],
    priceRial: p.priceRial ?? null,
    regularRial: p.regularRial ?? null,
    inStock: p.inStock ?? true,
    fetchedAt: p.fetchedAt ?? new Date('2026-12-14T08:00:00Z'),
  };
}

const ITEMS: StoredItem[] = [
  item({
    shopName: 'lcman',
    title: 'شلوار جین مردانه راسته آبی',
    gender: 'MALE',
    priceRial: 32_000_000n,
  }),
  item({
    shopName: 'lcman',
    title: 'شلوار جین مردانه اسلیم مشکی',
    gender: 'MALE',
    priceRial: 29_500_000n,
    inStock: false,
  }),
  item({
    shopName: 'celebon',
    title: 'شلوار جین مردانه کد 4511',
    priceRial: 18_900_000n,
    regularRial: 27_000_000n,
  }),
  item({ shopName: 'celebon', title: 'شلوار جین زنانه بگ', priceRial: 15_000_000n }),
  item({
    shopName: 'serge',
    title: 'مانتو کتان زنانه مشکی',
    gender: 'FEMALE',
    priceRial: 17_900_000n,
    sizes: ['L', 'XL'],
  }),
  item({
    shopName: 'nillmary',
    title: 'مانتو بلند مشکی NILL',
    gender: 'FEMALE',
    priceRial: 31_000_000n,
  }),
  item({
    shopName: 'narianco',
    title: 'مانتو جلوباز کرم',
    gender: 'FEMALE',
    priceRial: 19_500_000n,
  }),
  item({ shopName: 'bodyspinner', title: 'هودی دورس مردانه', priceRial: 98_890_000n }),
  item({ shopName: 'celebon', title: 'هودی مردانه کد 4415', priceRial: 21_000_000n }),
  item({ shopName: 'sarak', title: 'هودی چاپدار زنانه', priceRial: null }),
];

describe('answering a question (rules only)', () => {
  it('«ارزون‌ترین شلوار جین مردانه»: men’s jeans of every shop, cheapest first', () => {
    const a = answer('ارزون‌ترین شلوار جین مردانه', ITEMS, CATEGORY_SEED);
    expect(a.understood).toMatchObject({
      category: 'bottom.jeans',
      gender: 'MALE',
      intents: ['CHEAPEST'],
    });
    expect(a.sort).toBe('PRICE_ASC');
    expect(a.items.map((i) => i.title)).toEqual([
      'شلوار جین مردانه کد 4511',
      'شلوار جین مردانه اسلیم مشکی',
      'شلوار جین مردانه راسته آبی',
    ]);
    expect(a.items[0]).toMatchObject({
      priceRial: '18900000',
      discountPercent: 30,
      shopName: 'celebon',
    });
  });

  it('«مانتو مشکی زیر ۲ میلیون کی داره؟»: price cap in toman, colour, grouped by shop', () => {
    const a = answer('مانتو مشکی زیر ۲ میلیون کی داره؟', ITEMS, CATEGORY_SEED);
    expect(a.understood).toMatchObject({
      category: 'outer.manteau',
      color: 'مشکی',
      maxRial: '20000000',
      intents: ['WHO_HAS'],
      words: [],
    });
    expect(a.items.map((i) => i.title)).toEqual(['مانتو کتان زنانه مشکی']);
    expect(a.byShop).toEqual([
      expect.objectContaining({ shopName: 'serge', count: 1, minRial: '17900000' }),
    ]);
  });

  it('«قیمت هودی‌ها رو مقایسه کن»: min, median and max per shop; no price is not a price', () => {
    const a = answer('قیمت هودی‌ها رو مقایسه کن', ITEMS, CATEGORY_SEED);
    expect(a.understood.intents).toEqual(['COMPARE']);
    expect(a.total).toBe(3);
    expect(a.byShop.map((s) => s.shopName)).toEqual(['celebon', 'bodyspinner', 'sarak']);
    expect(a.byShop[2]).toMatchObject({ minRial: null, medianRial: null, count: 1 });
  });

  it('Finglish and English questions read the same', () => {
    const fa = answer('ارزون‌ترین شلوار جین مردانه', ITEMS, CATEGORY_SEED);
    const fi = answer('arzoontarin shalvar jin mardoone', ITEMS, CATEGORY_SEED);
    const en = answer("cheapest men's jeans", ITEMS, CATEGORY_SEED);
    for (const a of [fi, en]) {
      expect(a.items.map((i) => i.id)).toEqual(fa.items.map((i) => i.id));
    }
  });

  it('free words narrow; when they find nothing they are dropped and said so', () => {
    expect(answer('مانتو کتان', ITEMS, CATEGORY_SEED).items.map((i) => i.title)).toEqual([
      'مانتو کتان زنانه مشکی',
    ]);
    const a = answer('مانتو ابریشمی', ITEMS, CATEGORY_SEED);
    expect(a.relaxedWords).toEqual(['ابریشمی']);
    expect(a.total).toBe(3);
  });

  it('discount and in-stock intents filter', () => {
    expect(answer('شلوار جین تخفیف دار', ITEMS, CATEGORY_SEED).items.map((i) => i.title)).toEqual([
      'شلوار جین مردانه کد 4511',
    ]);
    const stock = answer('شلوار جین مردانه موجود', ITEMS, CATEGORY_SEED);
    expect(stock.items.every((i) => i.inStock === true)).toBe(true);
    expect(stock.total).toBe(2);
  });

  it('size filter uses the sizes the site lists', () => {
    expect(answer('مانتو سایز XL', ITEMS, CATEGORY_SEED).items.map((i) => i.title)).toEqual([
      'مانتو کتان زنانه مشکی',
    ]);
  });

  it('nothing at all: an empty answer, never an error', () => {
    const a = answer('کفش ورزشی', ITEMS, CATEGORY_SEED);
    expect(a.total).toBe(0);
    expect(a.items).toEqual([]);
    expect(a.searched).toBe(ITEMS.length);
  });
});
