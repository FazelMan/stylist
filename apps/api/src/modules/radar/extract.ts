import { z } from 'zod';

/**
 * Public product data as a site publishes it (ADR 0047): schema.org Product / ProductGroup in
 * JSON-LD, or the WooCommerce Store API. Amounts stay as the site wrote them; ./enrich.ts turns
 * them into rial with the shop's checked unit.
 */
export interface RawPrice {
  /** Integer amount in `currency` (minor units already applied). */
  amount: bigint;
  currency: string;
}

export interface RawProduct {
  url: string;
  title: string;
  /** Words the site gives about the product besides its title (category path, gender field). */
  hints: string[];
  price: RawPrice | null;
  regular: RawPrice | null;
  inStock: boolean | null;
  imageUrl: string | null;
  colors: string[];
  sizes: string[];
}

type Json = unknown;

const HTML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#039;': "'",
  '&#47;': '/',
  '&nbsp;': ' ',
};

export function decodeEntities(s: string): string {
  return s
    .replace(/&(?:amp|lt|gt|quot|nbsp|#0?39|#47);/g, (e) => HTML_ENTITIES[e] ?? e)
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)));
}

const asObj = (v: Json): Record<string, Json> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Json>) : null;
const asArr = (v: Json): Json[] =>
  Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
const asStr = (v: Json): string | null =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null;

function types(o: Record<string, Json>): string[] {
  return asArr(o['@type']).flatMap((t) => (typeof t === 'string' ? [t] : []));
}

/** Product and ProductGroup nodes anywhere in a JSON-LD document (`@graph`, arrays). */
function productNodes(doc: Json, out: Record<string, Json>[], depth = 0): void {
  if (depth > 6) return;
  if (Array.isArray(doc)) {
    for (const d of doc) productNodes(d, out, depth + 1);
    return;
  }
  const o = asObj(doc);
  if (!o) return;
  const t = types(o);
  if (t.includes('Product') || t.includes('ProductGroup')) {
    out.push(o);
    return;
  }
  if (o['@graph'] !== undefined) productNodes(o['@graph'], out, depth + 1);
}

/** JSON.parse that survives the raw control characters some sites leave inside strings. */
function parseLoose(raw: string): Json {
  try {
    return JSON.parse(raw) as Json;
  } catch {
    try {
      const clean = Array.from(raw, (ch) => (ch.charCodeAt(0) < 32 ? ' ' : ch)).join('');
      return JSON.parse(clean) as Json;
    } catch {
      return null;
    }
  }
}

/** Decimal text («2800000», «2,800,000», «4.66», 98890000) as an integer, or null. */
export function amountOf(v: Json): bigint | null {
  const s = asStr(v)?.replace(/[,\s٬]/g, '');
  if (!s || !/^\d+(?:\.\d+)?$/.test(s)) return null;
  const whole = s.split('.')[0] ?? '';
  const n = BigInt(whole);
  return n > 0n ? n : null;
}

const IN_STOCK = /InStock|InStoreOnly|LimitedAvailability|OnlineOnly|PreOrder|BackOrder/i;
const OUT_OF_STOCK = /OutOfStock|SoldOut|Discontinued/i;

function availability(v: Json): boolean | null {
  const s = asStr(v);
  if (!s) return null;
  if (OUT_OF_STOCK.test(s)) return false;
  if (IN_STOCK.test(s)) return true;
  return null;
}

function imageOf(v: Json): string | null {
  for (const x of asArr(v)) {
    const s = asStr(x);
    if (s) return s;
    const o = asObj(x);
    const u = o ? (asStr(o.url) ?? asStr(o.contentUrl) ?? asStr(o['@id'])) : null;
    if (u) return u;
  }
  return null;
}

interface OfferRead {
  price: RawPrice | null;
  regular: RawPrice | null;
  inStock: boolean | null;
}

function readOffer(o: Record<string, Json>): OfferRead {
  const currency = (asStr(o.priceCurrency) ?? '').toUpperCase();
  const amount = amountOf(o.price) ?? amountOf(o.lowPrice);
  let regular: RawPrice | null = null;
  for (const spec of asArr(o.priceSpecification)) {
    const s = asObj(spec);
    if (!s || !/Strikethrough|ListPrice/i.test(asStr(s.priceType) ?? '')) continue;
    const a = amountOf(s.price);
    if (a) regular = { amount: a, currency: (asStr(s.priceCurrency) ?? currency).toUpperCase() };
  }
  return {
    price: amount ? { amount, currency } : null,
    regular,
    inStock: availability(o.availability),
  };
}

function offersOf(node: Record<string, Json>): OfferRead[] {
  return asArr(node.offers).flatMap((x) => {
    const o = asObj(x);
    if (!o) return [];
    // AggregateOffer may carry its own offers list.
    const inner = asArr(o.offers).flatMap((y) => {
      const p = asObj(y);
      return p ? [readOffer(p)] : [];
    });
    return inner.length > 0 ? inner : [readOffer(o)];
  });
}

const cheapest = (prices: RawPrice[]): RawPrice | null =>
  prices.reduce<RawPrice | null>((m, p) => (m === null || p.amount < m.amount ? p : m), null);

/** «خرید کاور مردانه کد 4280 | فروشگاه اینترنتی سله بن» → «کاور مردانه کد 4280». */
export function cleanTitle(raw: string): string {
  const s = decodeEntities(raw).replace(/\s+/g, ' ').trim();
  const first = s.split(/\s+[|｜]\s+/)[0] ?? s;
  return first.replace(/^خرید\s+(?:و\s+قیمت\s+)?/, '').trim() || s;
}

/** Gender, category and similar fields a site adds (WooCommerce attributes, Rank Math). */
function propertyHints(node: Record<string, Json>): string[] {
  const out: string[] = [];
  for (const p of asArr(node.additionalProperty)) {
    const o = asObj(p);
    const name = asStr(o?.name) ?? '';
    const value = asStr(o?.value);
    if (value && /jns|jens|gender|جنس|tipl|type|نوع|category|دسته/i.test(name)) out.push(value);
  }
  const category = asStr(node.category);
  if (category) out.push(decodeEntities(category).replace(/[>/]/g, ' '));
  return out;
}

function variantsOf(node: Record<string, Json>): Record<string, Json>[] {
  return asArr(node.hasVariant).flatMap((v) => {
    const o = asObj(v);
    return o ? [o] : [];
  });
}

/** The product of a page from its JSON-LD (the first Product or ProductGroup with a name). */
export function productFromHtml(html: string, pageUrl: string): RawProduct | null {
  const nodes: Record<string, Json>[] = [];
  // «type ="application/ld+json"» (lc-man.com) has a space before «=».
  const re = /<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) productNodes(parseLoose(m[1] ?? ''), nodes);
  for (const node of nodes) {
    const name = asStr(node.name);
    if (!name) continue;
    const variants = variantsOf(node);
    const offers = [...offersOf(node), ...variants.flatMap(offersOf)];
    const prices = offers.flatMap((o) => (o.price ? [o.price] : []));
    const stock = offers.map((o) => o.inStock).filter((s): s is boolean => s !== null);
    const colors = [node, ...variants].flatMap((v) =>
      asArr(v.color).flatMap((c) => asStr(c) ?? []),
    );
    const sizes = [node, ...variants].flatMap((v) => asArr(v.size).flatMap((c) => asStr(c) ?? []));
    const price = cheapest(prices);
    const regular = offers.find((o) => o.regular && o.price === price)?.regular ?? null;
    return {
      url: pageUrl,
      title: cleanTitle(name),
      hints: propertyHints(node),
      price,
      regular: regular && price && regular.amount > price.amount ? regular : null,
      inStock: stock.length === 0 ? null : stock.some(Boolean),
      imageUrl: imageOf(node.image) ?? variants.map((v) => imageOf(v.image)).find(Boolean) ?? null,
      colors: [...new Set(colors)],
      sizes: [...new Set(sizes)],
    };
  }
  return null;
}

// ---------- WooCommerce Store API (/wp-json/wc/store/v1/products) ----------

const wooTerm = z.object({ name: z.string() }).loose();
const wooProduct = z
  .object({
    name: z.string(),
    permalink: z.string(),
    prices: z
      .object({
        price: z.string(),
        regular_price: z.string(),
        currency_code: z.string(),
        currency_minor_unit: z.number().int().min(0).max(4),
      })
      .loose(),
    is_in_stock: z.boolean().optional(),
    images: z.array(z.object({ src: z.string() }).loose()).default([]),
    categories: z.array(wooTerm).default([]),
    attributes: z
      .array(z.object({ name: z.string(), terms: z.array(wooTerm).default([]) }).loose())
      .default([]),
  })
  .loose();
export const wooProductsSchema = z.array(z.unknown());

const COLOR_ATTR = /رنگ|طرح|color|colour|rang/i;
const SIZE_ATTR = /سایز|اندازه|size/i;

function wooAmount(raw: string, minor: number): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = BigInt(raw) / 10n ** BigInt(minor);
  return n > 0n ? n : null;
}

/** One page of the Store API; entries that do not have the documented shape are skipped. */
export function productsFromWooStore(body: unknown): RawProduct[] {
  return wooProductsSchema.parse(body).flatMap((entry) => {
    const r = wooProduct.safeParse(entry);
    if (!r.success) return [];
    const p = r.data;
    const currency = p.prices.currency_code.toUpperCase();
    const amount = wooAmount(p.prices.price, p.prices.currency_minor_unit);
    const regularAmount = wooAmount(p.prices.regular_price, p.prices.currency_minor_unit);
    const terms = (re: RegExp) =>
      p.attributes.filter((a) => re.test(a.name)).flatMap((a) => a.terms.map((t) => t.name));
    return [
      {
        url: p.permalink,
        title: cleanTitle(p.name),
        hints: p.categories.map((c) => decodeEntities(c.name)),
        price: amount ? { amount, currency } : null,
        regular:
          regularAmount && amount && regularAmount > amount
            ? { amount: regularAmount, currency }
            : null,
        inStock: p.is_in_stock ?? null,
        imageUrl: p.images[0]?.src ?? null,
        colors: terms(COLOR_ATTR),
        sizes: terms(SIZE_ATTR).map((s) => s.toUpperCase()),
      },
    ];
  });
}

/** A bot-challenge page (ArvanCloud, Cloudflare) instead of content: never worked around. */
export function isBotChallenge(status: number, body: string): boolean {
  if (status !== 403 && status !== 503 && status !== 429 && status !== 200) return false;
  return /error-section--waiting|cf-browser-verification|challenge-platform|__arvan|ArvanCloud|cdn-cgi\/challenge/i.test(
    body.slice(0, 20_000),
  );
}
