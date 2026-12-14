import { createHash } from 'node:crypto';
import type { SearchDoc } from '../search';

/**
 * Radar items in the public search (ADR 0050): one EXTERNAL search document per priced item that
 * is not marked out of stock. Ranking is the organic one: a neutral shop score and a fixed data
 * health (no verified sizes, measurements or photos), never a paid field.
 */

// [پیکربندی] Data health of a radar item (0–100): less complete than a platform product.
export const EXTERNAL_HEALTH = 40;
// [پیکربندی] Shop score of a radar shop: neutral (the ranking script's default for none).
export const EXTERNAL_SHOP_SCORE = 50;

const GENDER_TEXT = { FEMALE: 'زنانه', MALE: 'مردانه', UNISEX: 'زنانه مردانه یونیسکس' } as const;

/** Same id for the same page across refreshes, so a shared link keeps working. */
export function radarItemId(sourceId: string, url: string): string {
  return `rdr_${createHash('sha256').update(`${sourceId}\n${url}`).digest('base64url').slice(0, 24)}`;
}

/** Our counting redirect to the shop's page (RadarGoController). */
export const goPath = (itemId: string) => `/v1/public/go/${itemId}`;

export interface ExternalItem {
  id: string;
  imageUrl?: string | null;
  title: string;
  category: string | null;
  gender: 'FEMALE' | 'MALE' | 'UNISEX' | null;
  colors: string[];
  sizes: string[];
  priceRial: bigint | null;
  inStock: boolean | null;
  fetchedAt: Date;
  expiresAt: Date;
}

export interface CategoryNode {
  id: string;
  parentId: string | null;
  nameFa: string;
}

/** Null when the item is not shown in the public search (no price, or out of stock). */
export function toExternalDoc(
  item: ExternalItem,
  source: { id: string; name: string; domain: string },
  categories: ReadonlyMap<string, CategoryNode>,
  now: Date,
  /** ADR 0051: the item's photo on our own server, when the worker has made it. */
  thumb: { image: SearchDoc['image'] } | null = null,
): SearchDoc | null {
  if (item.priceRial === null || item.priceRial <= 0n || item.inStock === false) return null;
  const path: string[] = [];
  for (let c = item.category ? categories.get(item.category) : undefined; c;) {
    path.unshift(c.id);
    c = c.parentId ? categories.get(c.parentId) : undefined;
  }
  const gender = item.gender ?? 'UNISEX';
  const price = Number(item.priceRial);
  return {
    productId: item.id,
    shopId: source.id,
    shopSlug: source.domain,
    shopName: source.name,
    shopCity: null,
    market: 'IR',
    title: item.title,
    description: null,
    categoryText: path.map((id) => categories.get(id)?.nameFa ?? id).join(' '),
    attributeText: GENDER_TEXT[gender],
    colorText: item.colors.join(' '),
    categoryId: path.at(-1) ?? '',
    categoryPath: path,
    gender,
    ageGroup: 'ADULT',
    attributes: [],
    colors: item.colors,
    sizes: item.sizes,
    minPrice: price,
    maxPrice: price,
    image: thumb?.image ?? null,
    imageCount: thumb ? 1 : 0,
    healthScore: EXTERNAL_HEALTH,
    shopScore: EXTERNAL_SHOP_SCORE,
    clusterId: null,
    collapseKey: item.id,
    createdAt: item.fetchedAt.toISOString(),
    updatedAt: item.fetchedAt.toISOString(),
    indexedAt: now.toISOString(),
    kind: 'EXTERNAL',
    externalUrl: goPath(item.id),
    expiresAt: item.expiresAt.toISOString(),
  };
}

/** The shop's page with our referral tag, so the shop sees the visit in its own analytics. */
export function withReferral(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  if (!u.searchParams.has('utm_source')) u.searchParams.set('utm_source', 'stylist');
  if (!u.searchParams.has('utm_medium')) u.searchParams.set('utm_medium', 'referral');
  return u.toString();
}

/** ADR 0051: same id for the same photo URL, so each photo is fetched once. */
export function radarImageId(url: string): string {
  return `rimg_${createHash('sha256').update(url).digest('base64url').slice(0, 24)}`;
}

/** ADR 0051: where the worker writes the 400 px WebP of a radar photo. */
export const radarThumbKey = (imageId: string) => `radar/${imageId}/w400.webp`;
export const radarRawKey = (imageId: string) => `radar/raw/${imageId}`;

export interface ReadyThumb {
  id: string;
  thumbKey: string;
  width: number;
  height: number;
}

/** The card image of a radar item: one size only, so w400 and w1200 are the same file. */
export function thumbImage(t: ReadyThumb, publicBase: string): SearchDoc['image'] {
  const url = `${publicBase.replace(/\/$/, '')}/${t.thumbKey}`;
  return {
    id: t.id,
    colorName: null,
    aiGenerated: false,
    width: t.width,
    height: t.height,
    w400: url,
    w1200: url,
  };
}
