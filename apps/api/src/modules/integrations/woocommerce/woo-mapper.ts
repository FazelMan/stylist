import {
  type ProductSizeChart,
  type VariantInput,
  MAX_VARIANTS,
  readSizeChart,
  variantInputSchema,
  variantKey,
} from '@stylist/contracts';
import type { ExternalProduct } from '../../catalog';
import type { WooProduct, WooVariation } from './woo-schemas';

/** Q197: a variation attribute is the color or the size by its name or slug. */
const COLOR_NAMES = new Set(['color', 'colour', 'رنگ', 'pa_color', 'pa_colour', 'pa_رنگ']);
const SIZE_NAMES = new Set(['size', 'سایز', 'اندازه', 'pa_size', 'pa_سایز', 'pa_اندازه']);
export const SINGLE_COLOR = 'یک‌رنگ';
export const FREE_SIZE = 'FREE';
export const MAX_IMAGES = 10;
/** Meta keys the plugin writes (no leading underscore, so the REST API returns them). */
export const META_MEASUREMENTS = 'fai_measurements';
export const META_MODEL_HEIGHT = 'fai_model_height';
/** ADR 0076: the seller's size table written by the plugin's import page (JSON). */
export const META_SIZE_CHART = 'fai_size_chart';

/** WooCommerce returns non-Latin slugs URL-encoded (%d8%b3…). */
function decodeSlug(slug: string): string {
  try {
    return decodeURIComponent(slug);
  } catch {
    return slug;
  }
}

export function attributeKind(name: string, slug?: string): 'color' | 'size' | null {
  for (const raw of [slug === undefined ? undefined : decodeSlug(slug), name]) {
    const v = (raw ?? '').trim().toLowerCase();
    if (COLOR_NAMES.has(v)) return 'color';
    if (SIZE_NAMES.has(v)) return 'size';
  }
  return null;
}

/**
 * A WooCommerce price (decimal string in the store currency) in rial, never through a float
 * (CLAUDE.md rule 4). IRT (toman) × 10; IRR as is. Null when empty; throws for another currency.
 */
export function toRial(price: string, currency: string): bigint | null {
  const v = price.trim();
  if (v === '') return null;
  const m = /^(\d{1,15})(?:\.(\d{1,6}))?$/.exec(v);
  if (!m) return null;
  const mult = currency === 'IRT' ? 10n : currency === 'IRR' ? 1n : null;
  if (mult === null) throw new Error(`CURRENCY_UNSUPPORTED:${currency}`);
  const frac = m[2] ?? '';
  const scale = 10n ** BigInt(frac.length);
  return (BigInt((m[1] ?? '0') + frac) * mult) / scale;
}

function metaValue(meta: readonly { key: string; value: unknown }[], key: string): unknown {
  return meta.find((m) => m.key === key)?.value;
}

/** {key: cm} from the plugin's meta (an object or its JSON string); junk is dropped. */
export function parseMeasurements(value: unknown): Record<string, number> {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v) as unknown;
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, number> = {};
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
    if (/^[a-z_]{1,40}$/.test(k) && Number.isFinite(n) && n > 0) out[k] = Math.round(n * 10) / 10;
  }
  return out;
}

/** The plugin's size table (an object or its JSON string); anything off-schema reads as none. */
export function parseSizeChartMeta(value: unknown): ProductSizeChart | null {
  if (typeof value === 'string') {
    if (value.length > 200_000) return null;
    try {
      return readSizeChart(JSON.parse(value) as unknown);
    } catch {
      return null;
    }
  }
  return readSizeChart(value);
}

function plainText(html: string | null): string | null {
  if (!html) return null;
  const text = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
  return text === '' ? null : text.slice(0, 4000);
}

function prices(
  regular: string,
  sale: string,
  price: string,
  currency: string,
): { priceRial: bigint; compareAtRial: bigint | null } | null {
  const r = toRial(regular, currency);
  const s = toRial(sale, currency);
  if (r !== null && s !== null && s < r) return { priceRial: s, compareAtRial: r };
  const p = r ?? toRial(price, currency);
  return p === null ? null : { priceRial: p, compareAtRial: null };
}

export interface MapResult {
  product: Omit<ExternalProduct, 'categoryId'> | null;
  /** Why the product could not be imported (counted in SyncRun). */
  skip: 'NO_TITLE' | 'NO_VARIANTS' | null;
  droppedVariants: number;
}

/** A WooCommerce product (and its variations) as a catalog product, without the category. */
export function mapProduct(
  p: WooProduct,
  variations: readonly WooVariation[],
  currency: string,
): MapResult {
  const title = p.name.trim().slice(0, 120);
  if (title.length < 2) return { product: null, skip: 'NO_TITLE', droppedVariants: 0 };
  const productColor = p.attributes.find((a) => attributeKind(a.name, a.slug) === 'color');
  const productSize = p.attributes.find((a) => attributeKind(a.name, a.slug) === 'size');
  const defaultColor =
    productColor?.options.length === 1 ? (productColor.options[0] ?? null) : null;
  const defaultSize = productSize?.options.length === 1 ? (productSize.options[0] ?? null) : null;

  const rows: { raw: Record<string, unknown>; measurements: Record<string, number> }[] = [];
  if (p.type === 'variable') {
    for (const v of variations) {
      if (v.status === 'private' || v.status === 'trash') continue;
      const color = v.attributes.find((a) => attributeKind(a.name, a.slug) === 'color')?.option;
      const size = v.attributes.find((a) => attributeKind(a.name, a.slug) === 'size')?.option;
      const money = prices(v.regular_price, v.sale_price, v.price, currency);
      if (!money) continue;
      rows.push({
        raw: {
          colorName: (color || defaultColor || SINGLE_COLOR).trim().slice(0, 30),
          size: (size || defaultSize || FREE_SIZE).trim(),
          priceRial: String(money.priceRial),
          compareAtRial: money.compareAtRial === null ? null : String(money.compareAtRial),
          stock: v.stock_quantity ?? null,
          isAvailable: v.stock_status === 'instock' || v.stock_status === 'onbackorder',
          sku: v.sku?.trim() || null,
        },
        measurements: parseMeasurements(metaValue(v.meta_data, META_MEASUREMENTS)),
      });
    }
  } else {
    const money = prices(p.regular_price, p.sale_price, p.price, currency);
    if (money) {
      rows.push({
        raw: {
          colorName: (defaultColor ?? productColor?.options[0] ?? SINGLE_COLOR).trim().slice(0, 30),
          size: (defaultSize ?? productSize?.options[0] ?? FREE_SIZE).trim(),
          priceRial: String(money.priceRial),
          compareAtRial: money.compareAtRial === null ? null : String(money.compareAtRial),
          stock: p.stock_quantity ?? null,
          isAvailable: p.stock_status === 'instock' || p.stock_status === 'onbackorder',
          sku: p.sku?.trim() || null,
        },
        measurements: parseMeasurements(metaValue(p.meta_data, META_MEASUREMENTS)),
      });
    }
  }

  const variants: VariantInput[] = [];
  const measurements: ExternalProduct['measurements'] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const row of rows) {
    const parsed = variantInputSchema.safeParse({
      ...row.raw,
      stock:
        typeof row.raw.stock === 'number' ? Math.max(0, Math.min(1_000_000, row.raw.stock)) : null,
    });
    if (!parsed.success || variants.length >= MAX_VARIANTS) {
      dropped++;
      continue;
    }
    const key = variantKey(parsed.data.colorName, parsed.data.size);
    if (seen.has(key)) {
      dropped++;
      continue;
    }
    seen.add(key);
    variants.push(parsed.data);
    for (const [k, cm] of Object.entries(row.measurements)) {
      if (!measurements.some((m) => m.size === parsed.data.size && m.key === k)) {
        measurements.push({ size: parsed.data.size, key: k, valueCm: cm });
      }
    }
  }
  if (variants.length === 0)
    return { product: null, skip: 'NO_VARIANTS', droppedVariants: dropped };

  const height = Number(metaValue(p.meta_data, META_MODEL_HEIGHT));
  const modified = p.date_modified_gmt
    ? new Date(`${p.date_modified_gmt.replace(/Z$/, '')}Z`)
    : null;
  return {
    product: {
      externalId: String(p.id),
      modifiedAt: modified && !Number.isNaN(modified.getTime()) ? modified : null,
      title,
      description: plainText(p.description) ?? plainText(p.short_description),
      modelHeightCm: Number.isInteger(height) && height >= 100 && height <= 220 ? height : null,
      sizeChart: parseSizeChartMeta(metaValue(p.meta_data, META_SIZE_CHART)),
      publish: p.status === 'publish',
      variants,
      measurements,
    },
    skip: null,
    droppedVariants: dropped,
  };
}

/** The first of the product's categories that the seller mapped (Q196). */
export function mappedCategory(p: WooProduct, maps: ReadonlyMap<string, string>): string | null {
  for (const c of p.categories) {
    const id = maps.get(String(c.id));
    if (id) return id;
  }
  return null;
}
