import { createHash } from 'node:crypto';
import {
  ATTRIBUTE_KEYS,
  type AttributeKey,
  MAX_VARIANTS,
  MEASUREMENT_KEYS,
  type MeasurementKey,
  type VariantInput,
  attributeValueSchemas,
  toAsciiDigits,
  variantInputSchema,
  variantKey,
} from '@stylist/contracts';
import type { ExternalProduct } from '../../catalog';
import type { FeedItem } from './feed-parser';

/*
 * Feed items → catalog products (M2.7, ADR 0026). Items of one `item_group_id` are one product
 * whose variants are their color and size. Prices to rial without a float (rule 4). Nothing is
 * guessed: an unknown currency, size or attribute value is dropped and counted.
 */

export const SINGLE_COLOR = 'یک‌رنگ';
export const FREE_SIZE = 'FREE';
export const MAX_IMAGES = 10;

export type FeedCurrency = 'IRR' | 'IRT';

/**
 * A Merchant price ("1290000 IRR", "IRT 129,000", "129000 تومان") in rial; null when it has no
 * amount or names another currency. A price without a unit is in the feed's default currency.
 */
export function feedPriceToRial(raw: string | null, fallback: FeedCurrency): bigint | null {
  if (!raw) return null;
  const s = toAsciiDigits(raw).trim();
  let currency: FeedCurrency | null = fallback;
  const code = /\b([A-Za-z]{3})\b/.exec(s)?.[1]?.toUpperCase();
  if (/تومان|toman/i.test(s)) currency = 'IRT';
  else if (/ریال|rial/i.test(s)) currency = 'IRR';
  else if (code) currency = code === 'IRR' ? 'IRR' : code === 'IRT' ? 'IRT' : null;
  if (currency === null) return null;
  const amount = /(\d[\d,٬،]*)(?:\.(\d{1,6}))?/.exec(s);
  if (!amount) return null;
  const whole = (amount[1] ?? '').replace(/[,٬،]/g, '');
  if (!/^\d{1,15}$/.test(whole)) return null;
  const frac = amount[2] ?? '';
  const mult = currency === 'IRT' ? 10n : 1n;
  const scale = 10n ** BigInt(frac.length);
  return (BigInt(whole + frac) * mult) / scale;
}

/** in_stock, preorder and backorder can be ordered; out_of_stock cannot. */
export function availabilityOf(raw: string | null): boolean {
  const v = (raw ?? 'in_stock').toLowerCase().replace(/[\s-]+/g, '_');
  return v !== 'out_of_stock' && v !== 'discontinued' && v !== 'ناموجود';
}

export function genderOf(raw: string | null): 'FEMALE' | 'MALE' | 'UNISEX' | null {
  const v = (raw ?? '').trim().toLowerCase();
  if (['female', 'women', 'woman', 'زنانه', 'زن'].includes(v)) return 'FEMALE';
  if (['male', 'men', 'man', 'مردانه', 'مرد'].includes(v)) return 'MALE';
  if (['unisex', 'یونیسکس', 'مشترک'].includes(v)) return 'UNISEX';
  return null;
}

/** Google's age groups for children are KIDS: no buyer try-on for them (CLAUDE.md). */
export function isKidsAgeGroup(raw: string | null): boolean {
  return ['kids', 'toddler', 'infant', 'newborn', 'کودک', 'بچگانه'].includes(
    (raw ?? '').trim().toLowerCase(),
  );
}

const MEASUREMENT_ALIASES: Record<MeasurementKey, string[]> = {
  length: ['length', 'قد', 'طول', 'قد لباس'],
  chest_flat: ['chest', 'chest_flat', 'عرض سینه', 'سینه'],
  shoulder: ['shoulder', 'سرشانه', 'شانه'],
  sleeve_length: ['sleeve', 'sleeve_length', 'قد آستین', 'آستین'],
  hem_flat: ['hem', 'hem_flat', 'عرض پایین', 'دور دامن'],
  waist_flat: ['waist', 'waist_flat', 'کمر', 'عرض کمر'],
  hip_flat: ['hip', 'hip_flat', 'باسن', 'عرض باسن'],
  inseam: ['inseam', 'داخل پا', 'فاق تا پایین'],
  leg_opening_flat: ['leg_opening', 'leg_opening_flat', 'دمپا', 'عرض دمپا'],
  rise: ['rise', 'فاق'],
};

const norm = (s: string) => s.trim().toLowerCase().replace(/‌/g, ' ').replace(/\s+/g, ' ');

export function measurementKeyOf(name: string): MeasurementKey | null {
  const v = norm(name);
  for (const key of MEASUREMENT_KEYS) {
    if (MEASUREMENT_ALIASES[key].some((a) => norm(a) === v || norm(a).replace(/ /g, '_') === v))
      return key;
  }
  return null;
}

/** "52", "52 cm", "۵۲ سانتی‌متر" → 52 (one decimal). */
export function centimeters(raw: string): number | null {
  const m = /(\d{1,3}(?:\.\d)?)/.exec(toAsciiDigits(raw));
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : null;
}

const PATTERNS: Record<string, string> = {
  solid: 'SOLID',
  plain: 'SOLID',
  ساده: 'SOLID',
  striped: 'STRIPED',
  stripe: 'STRIPED',
  'راه راه': 'STRIPED',
  checked: 'CHECKED',
  plaid: 'CHECKED',
  چهارخانه: 'CHECKED',
  floral: 'FLORAL',
  'گل دار': 'FLORAL',
  print: 'PRINT',
  printed: 'PRINT',
  'طرح دار': 'PRINT',
  logo: 'LOGO',
};

/** "پنبه ۹۵٪، الاستان ۵٪" or "95% cotton / 5% elastane" → [{name, pct}]. */
export function parseMaterial(raw: string): { name: string; pct: number | null }[] | null {
  const parts = toAsciiDigits(raw)
    .split(/[,،/+]| و /)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((p) => {
      const pct = /(\d{1,3})\s*[%٪]/.exec(p);
      const name = p
        .replace(/(\d{1,3})\s*[%٪]/, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40);
      return { name, pct: pct ? Number(pct[1]) : null };
    })
    .filter((p) => p.name.length > 0);
  const parsed = attributeValueSchemas.material.safeParse(parts);
  return parsed.success ? parsed.data : null;
}

/** A product_detail or field value for an attribute key, or null when it is not valid for it. */
export function attributeValue(key: AttributeKey, raw: string): unknown {
  if (key === 'material') return parseMaterial(raw);
  const candidates: unknown[] = [];
  const upper = raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (key === 'pattern') candidates.push(PATTERNS[norm(raw).replace(/‌/g, ' ')] ?? upper);
  else if (key === 'occasion' || key === 'style_tags') {
    const list = raw
      .split(/[,،]/)
      .map((s) => s.trim())
      .filter(Boolean);
    candidates.push(key === 'occasion' ? list.map((s) => s.toUpperCase()) : list);
  } else candidates.push(upper);
  for (const c of candidates) {
    const parsed = attributeValueSchemas[key].safeParse(c);
    if (parsed.success) return parsed.data;
  }
  return null;
}

export interface FeedImage {
  /** Stable id of the image in this product: hash of its URL (a second run skips it). */
  externalId: string;
  url: string;
  colorName: string | null;
}

export interface MappedFeedProduct {
  product: Omit<ExternalProduct, 'categoryId'>;
  /** The feed's own category (product_type, else google_product_category). */
  feedCategory: string;
  images: FeedImage[];
  /** Content hash: an unchanged product is not written again (no webhook, no reindex). */
  hash: string;
}

export interface MapCounts {
  droppedVariants: number;
  droppedAttributes: number;
  invalid: number;
}

function plainText(html: string | null, max: number): string | null {
  if (!html) return null;
  const t = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t === '' ? null : t.slice(0, max);
}

const imageId = (url: string) =>
  `feed:${createHash('sha256').update(url).digest('hex').slice(0, 32)}`;

/** Every item of the feed, grouped and mapped; items of an invalid group are counted. */
export function mapFeed(
  items: readonly FeedItem[],
  currency: FeedCurrency,
  counts: MapCounts,
): MappedFeedProduct[] {
  const groups = new Map<string, FeedItem[]>();
  for (const item of items) {
    const key = item.itemGroupId ?? item.id;
    const g = groups.get(key);
    if (g) g.push(item);
    else groups.set(key, [item]);
  }
  const out: MappedFeedProduct[] = [];
  for (const [externalId, group] of groups) {
    const mapped = mapGroup(externalId, group, currency, counts);
    if (mapped) out.push(mapped);
    else counts.invalid++;
  }
  return out;
}

function mapGroup(
  externalId: string,
  group: readonly FeedItem[],
  currency: FeedCurrency,
  counts: MapCounts,
): MappedFeedProduct | null {
  const first = group[0];
  if (!first) return null;
  const title = (first.title ?? '').trim().slice(0, 120);
  if (title.length < 2) return null;

  const variants: VariantInput[] = [];
  const seen = new Set<string>();
  const measurements: { size: string; key: string; valueCm: number }[] = [];
  const attributes: Record<string, unknown> = {};
  const images: FeedImage[] = [];
  const imageUrls = new Set<string>();

  for (const item of group) {
    const regular = feedPriceToRial(item.price, currency);
    const sale = feedPriceToRial(item.salePrice, currency);
    const price = regular !== null && sale !== null && sale < regular ? sale : regular;
    const parsed = variantInputSchema.safeParse({
      colorName: (item.color ?? SINGLE_COLOR).trim().slice(0, 30),
      size: (item.size ?? FREE_SIZE).trim().slice(0, 12),
      priceRial: price === null ? null : String(price),
      compareAtRial: regular !== null && sale !== null && sale < regular ? String(regular) : null,
      isAvailable: availabilityOf(item.availability),
      sku: item.gtin?.slice(0, 64) ?? item.id.slice(0, 64),
    });
    if (!parsed.success || variants.length >= MAX_VARIANTS) {
      counts.droppedVariants++;
      continue;
    }
    const v = parsed.data;
    const k = variantKey(v.colorName, v.size);
    if (seen.has(k)) {
      counts.droppedVariants++;
      continue;
    }
    seen.add(k);
    variants.push(v);

    for (const d of item.details) {
      const mKey = measurementKeyOf(d.name);
      if (mKey) {
        const cm = centimeters(d.value);
        // Colors of one size share its measurements: the first value of a size and key wins.
        if (cm !== null && !measurements.some((x) => x.size === v.size && x.key === mKey)) {
          measurements.push({ size: v.size, key: mKey, valueCm: cm });
        }
        continue;
      }
      const aKey = norm(d.name).replace(/ /g, '_') as AttributeKey;
      if ((ATTRIBUTE_KEYS as string[]).includes(aKey) && !(aKey in attributes)) {
        const value = attributeValue(aKey, d.value);
        if (value === null) counts.droppedAttributes++;
        else attributes[aKey] = value;
      }
    }
    for (const [key, raw] of [
      ['material', item.material],
      ['pattern', item.pattern],
    ] as const) {
      if (raw && !(key in attributes)) {
        const value = attributeValue(key, raw);
        if (value === null) counts.droppedAttributes++;
        else attributes[key] = value;
      }
    }
    for (const url of [item.imageLink, ...item.additionalImageLinks]) {
      if (!url || imageUrls.has(url) || images.length >= MAX_IMAGES) continue;
      imageUrls.add(url);
      images.push({
        externalId: imageId(url),
        url,
        colorName: item.color ? v.colorName : null,
      });
    }
  }
  if (variants.length === 0) return null;

  const gender = group.map((i) => genderOf(i.gender)).find((g) => g !== null) ?? null;
  const kids = group.some((i) => isKidsAgeGroup(i.ageGroup));
  const product: Omit<ExternalProduct, 'categoryId'> = {
    externalId,
    modifiedAt: null,
    title,
    description: plainText(first.description, 4000),
    modelHeightCm: null,
    publish: true,
    variants,
    measurements,
    gender,
    kids,
    attributes,
  };
  const feedCategory = (first.productType ?? first.googleProductCategory ?? '')
    .trim()
    .slice(0, 300);
  const hash = createHash('sha256')
    .update(
      JSON.stringify({ product, feedCategory, images: images.map((i) => i.url) }, (_k, val) =>
        typeof val === 'bigint' ? val.toString() : (val as unknown),
      ),
    )
    .digest('hex');
  return { product, feedCategory, images, hash };
}
