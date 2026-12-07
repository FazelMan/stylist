import type { Gender, SearchSort } from '@stylist/contracts';

/**
 * The only stored fields that change a result's position (M2.1 task 5): data freshness, shop score
 * and data health. Relevance comes from the text fields. No paid or sponsored field may appear here
 * (CLAUDE.md «رتبه‌بندی پولی ممنوع»); the critical test reads this list and the built query.
 */
export const RANKING_FIELDS = ['updatedAt', 'shopScore', 'healthScore'] as const;

/** Text fields matched with BM25, with their weights. */
export const TEXT_FIELDS = [
  'title^4',
  'title.stem^2',
  'categoryText^3',
  'attributeText^2',
  'colorText^2',
  'shopName^1.5',
  'description',
] as const;

/** Filter and facet fields (they decide which products match, never the order). */
export const FILTER_FIELDS = [
  'categoryPath',
  'categoryId',
  'gender',
  'colorText',
  'colors',
  'sizes',
  'minPrice',
  'attributes',
  'productId',
  'collapseKey',
  'clusterId',
] as const;

/**
 * relevance × freshness × shop score × data health. Each quality factor is bounded (1 to 1.5, and
 * 0.7 to 1 for freshness), so a weak match never outranks a strong one on quality alone.
 */
export const RANKING_SCRIPT = [
  "double health = doc['healthScore'].size() == 0 ? 50 : doc['healthScore'].value;",
  "double shop = doc['shopScore'].size() == 0 ? 50 : doc['shopScore'].value;",
  "double fresh = doc['updatedAt'].size() == 0 ? 0.5 : decayDateGauss(params.origin, params.scale, params.offset, params.decay, doc['updatedAt'].value);",
  'return _score * (1 + 0.5 * health / 100) * (1 + 0.5 * shop / 100) * (0.7 + 0.3 * fresh);',
].join(' ');

export interface SearchFilters {
  text: string;
  category: string | null;
  gender: Gender | null;
  color: string | null;
  size: string | null;
  fit: string | null;
  /** Explicit `fit` filter (query string); a fit read from the text only boosts. */
  fitStrict: boolean;
  minRial: bigint | null;
  maxRial: bigint | null;
  /** Restrict to these products (a cluster page). */
  productIds?: string[];
}

export function buildSearchBody(
  f: SearchFilters,
  opts: {
    sort: SearchSort;
    from: number;
    size: number;
    now: Date;
    facets: boolean;
    /** Second try after zero results: any one text term may match (filters stay). */
    relaxed?: boolean;
  },
): Record<string, unknown> {
  const filter: unknown[] = [];
  if (f.category) filter.push({ term: { categoryPath: f.category } });
  if (f.gender) {
    filter.push({
      terms: { gender: f.gender === 'UNISEX' ? ['UNISEX'] : [f.gender, 'UNISEX'] },
    });
  }
  if (f.color) filter.push({ match: { colorText: { query: f.color, operator: 'and' } } });
  if (f.size) filter.push({ term: { sizes: f.size } });
  if (f.fit && f.fitStrict) filter.push({ term: { attributes: `fit:${f.fit}` } });
  if (f.minRial !== null || f.maxRial !== null) {
    const range: Record<string, string> = {};
    if (f.minRial !== null) range.gte = f.minRial.toString();
    if (f.maxRial !== null) range.lte = f.maxRial.toString();
    filter.push({ range: { minPrice: range } });
  }
  if (f.productIds) filter.push({ terms: { productId: f.productIds } });

  const must: unknown[] = f.text
    ? [
        {
          multi_match: {
            query: f.text,
            type: 'best_fields',
            fields: [...TEXT_FIELDS],
            minimum_should_match: opts.relaxed ? '1' : '2<75%',
            tie_breaker: 0.3,
          },
        },
      ]
    : [{ match_all: {} }];
  const should: unknown[] =
    f.fit && !f.fitStrict ? [{ term: { attributes: { value: `fit:${f.fit}`, boost: 2 } } }] : [];

  const query = {
    script_score: {
      query: { bool: { must, filter, should } },
      script: {
        source: RANKING_SCRIPT,
        params: { origin: opts.now.toISOString(), scale: '60d', offset: '7d', decay: 0.5 },
      },
    },
  };

  const sort: unknown[] =
    opts.sort === 'price_asc'
      ? [{ minPrice: 'asc' }, { productId: 'asc' }]
      : opts.sort === 'price_desc'
        ? [{ minPrice: 'desc' }, { productId: 'asc' }]
        : opts.sort === 'newest'
          ? [{ createdAt: 'desc' }, { productId: 'asc' }]
          : [{ _score: 'desc' }, { updatedAt: 'desc' }, { productId: 'asc' }];

  return {
    query,
    sort,
    from: opts.from,
    size: opts.size,
    track_total_hits: true,
    collapse: { field: 'collapseKey' },
    _source: { excludes: ['description', 'attributeText'] },
    aggs: {
      groups: { cardinality: { field: 'collapseKey', precision_threshold: 10000 } },
      ...(opts.facets
        ? {
            categories: { terms: { field: 'categoryId', size: 40 } },
            colors: { terms: { field: 'colors', size: 30 } },
            sizes: { terms: { field: 'sizes', size: 30 } },
          }
        : {}),
    },
  };
}

/** Every field name a query body reads (`field` values, term/range keys, sort keys, `doc['x']`). */
export function fieldsOf(body: unknown): Set<string> {
  const out = new Set<string>();
  const KEYED = new Set(['term', 'terms', 'range', 'match', 'match_phrase', 'prefix']);
  // Option names inside `terms` aggregations and term queries, not fields.
  const OPTIONS = new Set(['field', 'size', 'include', 'exclude', 'order', 'boost', 'value']);
  const walk = (node: unknown, parent: string | null): void => {
    if (Array.isArray(node)) {
      for (const x of node) walk(x, parent);
      return;
    }
    if (typeof node === 'string') {
      if (parent === 'source') {
        for (const m of node.matchAll(/doc\['([^']+)'\]/g)) out.add(m[1] ?? '');
      }
      if (parent === 'field') out.add(node);
      if (parent === 'fields') out.add(node.replace(/\^[\d.]+$/, ''));
      return;
    }
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      if (parent && KEYED.has(parent) && !OPTIONS.has(k)) out.add(k);
      walk(v, k);
    }
  };
  walk(body, null);
  for (const s of (body as { sort?: unknown[] }).sort ?? []) {
    if (s && typeof s === 'object') for (const k of Object.keys(s)) out.add(k);
  }
  out.delete('_score');
  return out;
}
