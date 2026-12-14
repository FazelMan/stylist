import {
  type Endpoint,
  type ResponseOf,
  SEARCH_FITS,
  SEARCH_SORTS,
  type SearchSort,
  type SimilarMode,
  buildPath,
  publicRadarEndpoints,
  searchEndpoints,
  searchQuerySchema,
  visualEndpoints,
} from '@stylist/contracts';

const apiUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/** Result of a discovery call: the data, `off` (feature flag off: 404), or `down` (search down). */
export type Fetched<T> = { ok: true; data: T } | { ok: false; reason: 'off' | 'missing' | 'down' };

async function get<E extends Endpoint>(
  endpoint: E,
  params: Record<string, string>,
  query: Record<string, string> | undefined,
  cache: { revalidate: number } | 'no-store',
): Promise<Fetched<ResponseOf<E>>> {
  let res: Response;
  try {
    res = await fetch(`${apiUrl}${buildPath(endpoint.path, params, query)}`, {
      headers: { accept: 'application/json' },
      ...(cache === 'no-store' ? { cache: 'no-store' } : { next: cache }),
    });
  } catch {
    return { ok: false, reason: 'down' };
  }
  if (res.status === 404) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
    return { ok: false, reason: body?.error?.code === 'SEARCH_DISABLED' ? 'off' : 'missing' };
  }
  if (!res.ok) return { ok: false, reason: 'down' };
  return { ok: true, data: endpoint.response.parse(await res.json()) as ResponseOf<E> };
}

/** Decision Q82: absolute base for canonical URLs (same as the storefront). */
export { siteUrl as siteUrlOf } from './storefront';

export const getHome = () => get(searchEndpoints.home, {}, undefined, { revalidate: 60 });

/** ADR 0057: a brand's item (market radar); cached a minute, as its price ages by the hour. */
export const getRadarItem = (id: string) =>
  get(publicRadarEndpoints.item, { id }, undefined, { revalidate: 60 });

export const getCluster = (id: string) =>
  get(searchEndpoints.cluster, { id }, undefined, { revalidate: 60 });

/** «شبیه این» / «همین را ارزان‌تر» (M2.2); the same for every visitor, cached a minute. */
export const getSimilar = (productId: string, mode: SimilarMode) =>
  get(visualEndpoints.similar, { productId }, mode === 'cheaper' ? { mode } : undefined, {
    revalidate: 60,
  });

/** Search results are never cached: each first page has its own anonymous log id. */
export const getSearch = (query: Record<string, string>) =>
  get(searchEndpoints.search, {}, query, 'no-store');

export type SearchParams = Record<string, string | string[] | undefined>;

/** The search URL's query, validated like the API does; invalid values are dropped. */
export function readSearch(search: SearchParams): Record<string, string> {
  const KEYS = ['q', 'category', 'gender', 'color', 'size', 'fit', 'min', 'max', 'sort', 'page'];
  let out: Record<string, string> = {};
  for (const key of KEYS) {
    const v = search[key];
    if (typeof v === 'string' && v.trim() !== '') out[key] = v.trim();
  }
  const bad = new Set<string>();
  if (out.sort && !SEARCH_SORTS.includes(out.sort as SearchSort)) bad.add('sort');
  if (out.fit && !(SEARCH_FITS as readonly string[]).includes(out.fit)) bad.add('fit');
  const parsed = searchQuerySchema.safeParse(out);
  if (!parsed.success) {
    // Drop the fields the API would reject, keep the rest.
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === 'string') bad.add(key);
    }
  }
  out = Object.fromEntries(Object.entries(out).filter(([k]) => !bad.has(k)));
  return out;
}

/** URL of a search with `changes` applied (undefined or '' removes a key; page resets). */
export function searchHref(
  base: string,
  current: Record<string, string>,
  changes: Record<string, string | undefined>,
): string {
  const merged: Record<string, string | undefined> = { ...current, page: undefined, ...changes };
  const next = Object.entries(merged).filter(
    (e): e is [string, string] => e[1] !== undefined && e[1] !== '',
  );
  const qs = new URLSearchParams(next).toString();
  return qs ? `${base}?${qs}` : base;
}
