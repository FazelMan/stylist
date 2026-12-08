import {
  type Endpoint,
  type ResponseOf,
  buildPath,
  directoryEndpoints,
  integrationEndpoints,
  storefrontEndpoints,
  wooEndpoints,
} from '@stylist/contracts';

const apiUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/** Decision Q81: storefront pages are regenerated at most once a minute. */
export const REVALIDATE_SECONDS = 60;

/** Decision Q82: absolute base for canonical URLs, Open Graph and the sitemap. */
export function siteUrl(path = ''): string {
  const base = (process.env.PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  return `${base}${path}`;
}

/**
 * Server-side GET of a public endpoint, cached by Next for REVALIDATE_SECONDS. Returns null on 404
 * (unknown or unpublished shop, product not public); other failures throw (error page). `fresh`
 * skips the cache (the directory: a shop that was just published shows at once).
 */
async function get<E extends Endpoint>(
  endpoint: E,
  params: Record<string, string>,
  query?: Record<string, string>,
  fresh = false,
): Promise<ResponseOf<E> | null> {
  const res = await fetch(`${apiUrl}${buildPath(endpoint.path, params, query)}`, {
    headers: { accept: 'application/json' },
    ...(fresh ? { cache: 'no-store' as const } : { next: { revalidate: REVALIDATE_SECONDS } }),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`storefront API ${String(res.status)} for ${endpoint.path}`);
  return endpoint.response.parse(await res.json()) as ResponseOf<E>;
}

export const getShop = (slug: string) => get(storefrontEndpoints.shop, { slug });

/** `query` as in the URL: empty and undefined values are left out. */
export function getProducts(slug: string, query: Record<string, string | number | undefined>) {
  const q: Record<string, string> = {};
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && String(v) !== '') q[k] = String(v);
  }
  return get(storefrontEndpoints.products, { slug }, q);
}

export const getProduct = (slug: string, productId: string) =>
  get(storefrontEndpoints.product, { slug, productId });

/** The WooCommerce try-on widget target (M1.9, Q206); null when unknown or not public. */
export const getWidgetTarget = (connectionId: string, wooProductId: string) =>
  get(wooEndpoints.widgetTarget, { connectionId, wooProductId });

/** Widget v2 (M2.7): the product behind a public site key and a reference; null when refused. */
export const getWidgetV2Target = (key: string, ref: string) =>
  get(integrationEndpoints.widgetTarget, {}, { key, ref }, true).catch(() => null);

export const getSitemap = (slug: string) => get(storefrontEndpoints.sitemap, { slug });

/** Path of a product page. */
export const productPath = (slug: string, productId: string) =>
  `/s/${encodeURIComponent(slug)}/p/${encodeURIComponent(productId)}`;

/** M2.6: the public directory of ACTIVE shops and a shop's public profile. */
export function getDirectory(query: { city?: string; cursor?: string }) {
  const q: Record<string, string> = {};
  if (query.city) q.city = query.city;
  if (query.cursor) q.cursor = query.cursor;
  return get(directoryEndpoints.list, {}, q, true);
}

export const getShopProfile = (slug: string) => get(directoryEndpoints.profile, { slug });
