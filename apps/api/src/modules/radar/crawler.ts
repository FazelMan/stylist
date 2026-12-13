import type { RadarErrorCode, RadarStatus } from '@stylist/contracts';
import {
  type RawProduct,
  isBotChallenge,
  productFromHtml,
  productsFromWooStore,
} from './extract';
import { type Page, type PoliteClient, RadarFetchError } from './polite-client';
import { ALLOW_ALL, type Robots, parseRobots } from './robots';
import { type SitemapEntry, newestFirst, parseSitemap } from './sitemap';

export interface CrawlSource {
  baseUrl: string;
  method: 'SITEMAP_JSONLD' | 'WC_STORE_API';
  sitemapUrl: string | null;
  productPattern: string | null;
  maxItems: number;
}

export interface CrawlResult {
  status: Exclude<RadarStatus, 'RUNNING'>;
  errorCode: RadarErrorCode | null;
  products: RawProduct[];
  skippedByRobots: number;
  failedPages: number;
}

const KB = 1024;
const ROBOTS_BYTES = 512 * KB;
const SITEMAP_BYTES = 20 * KB * KB;
const PAGE_BYTES = 5 * KB * KB;
/** Sitemap files read per run (an index and its product children). */
const MAX_SITEMAPS = 8;
/** Consecutive failed pages after which the site is left alone for this run. */
const MAX_FAILURES_IN_A_ROW = 5;
/** Store API pages hold 10 products when per_page is not sent (narianco's robots forbids it). */
const WOO_PAGE = 10;

const pathOf = (url: string) => {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
};

const codeOf = (err: unknown): RadarErrorCode =>
  err instanceof RadarFetchError ? err.code : 'NETWORK';

async function readRobots(client: PoliteClient, baseUrl: string): Promise<Robots | RadarErrorCode> {
  let page: Page;
  try {
    page = await client.get(`${baseUrl}/robots.txt`, ROBOTS_BYTES);
  } catch {
    return 'ROBOTS_UNAVAILABLE';
  }
  if (isBotChallenge(page.status, page.body)) return 'BOT_CHALLENGE';
  if (page.status === 200) return parseRobots(page.body);
  if (page.status >= 400 && page.status < 500) return ALLOW_ALL;
  return 'ROBOTS_UNAVAILABLE';
}

function productMatcher(pattern: string | null): (url: string) => boolean {
  const re = pattern ? new RegExp(pattern) : /\/products?\//i;
  return (url) => {
    try {
      const u = new URL(url);
      return re.test(`${safeDecode(u.pathname)}${safeDecode(u.search)}`) || re.test(pathOf(url));
    } catch {
      return false;
    }
  };
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Product URLs of the shop's sitemaps, newest first, all on the shop's own hosts. */
async function sitemapUrls(
  client: PoliteClient,
  robots: Robots,
  source: CrawlSource,
): Promise<SitemapEntry[] | RadarErrorCode> {
  const roots = source.sitemapUrl
    ? [source.sitemapUrl]
    : robots.sitemaps.length > 0
      ? robots.sitemaps
      : [`${source.baseUrl}/sitemap.xml`];
  const queue = roots.filter((u) => client.onSite(u));
  const isProduct = productMatcher(source.productPattern);
  const found = new Map<string, SitemapEntry>();
  let read = 0;
  let challenged = false;
  while (queue.length > 0 && read < MAX_SITEMAPS) {
    const url = queue.shift() ?? '';
    if (!robots.allowed(pathOf(url))) continue;
    let page: Page;
    try {
      page = await client.get(url, SITEMAP_BYTES);
    } catch {
      continue;
    }
    read++;
    if (isBotChallenge(page.status, page.body)) challenged = true;
    if (page.status !== 200) continue;
    const map = parseSitemap(page.body);
    if (!map) continue;
    if (map.kind === 'index') {
      const children = map.entries.map((e) => e.loc).filter((u) => client.onSite(u));
      // Product sitemaps first; others only if nothing else is there.
      const products = children.filter((u) => /product|kala|mahsol/i.test(u));
      queue.unshift(...(products.length > 0 ? products : children));
      continue;
    }
    for (const e of map.entries) {
      if (client.onSite(e.loc) && isProduct(e.loc) && !found.has(e.loc)) found.set(e.loc, e);
    }
  }
  if (found.size === 0) {
    if (challenged) return 'BOT_CHALLENGE';
    return read === 0 ? 'SITEMAP_UNAVAILABLE' : 'NO_PRODUCT_URLS';
  }
  return newestFirst([...found.values()]);
}

function finish(
  products: RawProduct[],
  failedPages: number,
  skippedByRobots: number,
  stopCode: RadarErrorCode | null,
): CrawlResult {
  if (products.length === 0) {
    return {
      status: 'FAILED',
      errorCode: stopCode ?? 'NO_PRODUCT_DATA',
      products,
      skippedByRobots,
      failedPages,
    };
  }
  const partial = failedPages > 0 || stopCode !== null;
  return {
    status: partial ? 'PARTIAL' : 'OK',
    errorCode: stopCode,
    products,
    skippedByRobots,
    failedPages,
  };
}

async function crawlSitemap(
  client: PoliteClient,
  robots: Robots,
  source: CrawlSource,
  shouldStop: () => boolean,
): Promise<CrawlResult> {
  const entries = await sitemapUrls(client, robots, source);
  if (typeof entries === 'string') return finish([], 0, 0, entries);
  const products: RawProduct[] = [];
  let skippedByRobots = 0;
  let failedPages = 0;
  let inARow = 0;
  let stopCode: RadarErrorCode | null = null;
  for (const entry of entries) {
    if (products.length + failedPages >= source.maxItems) break;
    if (shouldStop()) {
      stopCode = 'INTERRUPTED';
      break;
    }
    if (!robots.allowed(pathOf(entry.loc))) {
      skippedByRobots++;
      continue;
    }
    let page: Page;
    try {
      page = await client.get(entry.loc, PAGE_BYTES);
    } catch (err) {
      failedPages++;
      if (++inARow >= MAX_FAILURES_IN_A_ROW) {
        stopCode = codeOf(err);
        break;
      }
      continue;
    }
    if (isBotChallenge(page.status, page.body)) {
      stopCode = 'BOT_CHALLENGE';
      break;
    }
    const product = page.status === 200 ? productFromHtml(page.body, entry.loc) : null;
    if (!product) {
      failedPages++;
      if (++inARow >= MAX_FAILURES_IN_A_ROW) {
        stopCode = page.status === 200 ? 'NO_PRODUCT_DATA' : 'HTTP_ERROR';
        break;
      }
      continue;
    }
    inARow = 0;
    products.push(product);
  }
  return finish(products, failedPages, skippedByRobots, stopCode);
}

async function crawlWooStore(
  client: PoliteClient,
  robots: Robots,
  source: CrawlSource,
  shouldStop: () => boolean,
): Promise<CrawlResult> {
  const products: RawProduct[] = [];
  let failedPages = 0;
  let stopCode: RadarErrorCode | null = null;
  const pages = Math.ceil(source.maxItems / WOO_PAGE);
  for (let n = 1; n <= pages && products.length < source.maxItems; n++) {
    const url = `${source.baseUrl}/wp-json/wc/store/v1/products?page=${String(n)}`;
    if (!robots.allowed(pathOf(url))) return finish(products, failedPages, 1, 'ROBOTS_DISALLOWED');
    if (shouldStop()) {
      stopCode = 'INTERRUPTED';
      break;
    }
    let page: Page;
    try {
      page = await client.get(url, PAGE_BYTES);
    } catch (err) {
      failedPages++;
      stopCode = codeOf(err);
      break;
    }
    if (isBotChallenge(page.status, page.body)) {
      stopCode = 'BOT_CHALLENGE';
      break;
    }
    // Past the last page the Store API answers 400 (rest_post_invalid_page_number) or [].
    if (page.status === 400 && n > 1) break;
    if (page.status !== 200) {
      failedPages++;
      stopCode = 'HTTP_ERROR';
      break;
    }
    let batch: RawProduct[];
    try {
      batch = productsFromWooStore(JSON.parse(page.body));
    } catch {
      failedPages++;
      stopCode = 'NO_PRODUCT_DATA';
      break;
    }
    if (batch.length === 0) break;
    products.push(...batch.slice(0, source.maxItems - products.length));
  }
  return finish(products, failedPages, 0, stopCode);
}

/** One refresh of one shop: robots.txt first, then its sitemap pages or its Store API. */
export async function crawl(
  client: PoliteClient,
  source: CrawlSource,
  shouldStop: () => boolean = () => false,
): Promise<CrawlResult> {
  const robots = await readRobots(client, source.baseUrl);
  if (typeof robots === 'string') return finish([], 0, 0, robots);
  client.slowDown(robots.crawlDelayS);
  return source.method === 'WC_STORE_API'
    ? crawlWooStore(client, robots, source, shouldStop)
    : crawlSitemap(client, robots, source, shouldStop);
}
