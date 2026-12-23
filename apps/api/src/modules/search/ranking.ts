import type { Gender, SearchSort } from '@stylist/contracts';
import type { Piece } from './style-looks';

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
  // M3.7: titles in Turkish and Arabic (Tajik and Dari match the standard tokens of `title`).
  'title.tr^2',
  'title.ar^2',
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
  // ADR 0087: garments and unwanted words of an occasion, read from the title.
  'title',
  // M3.5: a platform-API key's own shop (a filter only).
  'shopId',
  // M3.7: one market per search (amounts of two currencies are never compared).
  'market',
  // ADR 0050: platform products only, or also unexpired radar items (a filter only).
  'kind',
  'expiresAt',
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

export interface GarmentWord {
  word: string;
  /** Longer garment names that start with it and mean something else («شلوار جین» for «شلوار»). */
  not: string[];
}

/** Titles that start with the word: «شلوار بافت» is no «بافت», «کت و شلوار» is no «شلوار». */
function titleStarts(g: GarmentWord): unknown {
  const starts = (phrase: string) => ({
    intervals: {
      title: {
        match: {
          query: phrase,
          ordered: true,
          max_gaps: 0,
          analyzer: 'fa_index',
          filter: { script: { source: 'interval.start == 0' } },
        },
      },
    },
  });
  return { bool: { filter: [starts(g.word)], must_not: g.not.map(starts) } };
}

/** The title has these words together, as written (no synonyms: «مجلسی» is not «ماکسی» here). */
const titleHas = (phrase: string) => ({
  match_phrase: { title: { query: phrase, analyzer: 'fa_index' } },
});

/** ADR 0087: the garments of an occasion or a style. */
export interface LookFilter {
  /** Any of these garments; null = the category the shopper named. */
  pieces: readonly Piece[] | null;
  /** Title words that rule a product out. */
  avoid: readonly string[];
  /** No pattern, when the seller filled in the «pattern» attribute. */
  plain: boolean;
  /** Exactly one of these colors («مشکی», never «مشکی-زرد»). Empty: any. */
  colors: readonly string[];
  /** Title words by which the shop itself marks such a product. */
  marks: readonly string[];
  /** The seller's «occasion» attribute that means the same: raises a garment, adds none. */
  attribute: string | null;
  /** A marked product counts even when it is none of the garments. */
  marksCount: boolean;
}
export const MARKED = 'marked';

function lookQuery(l: LookFilter): { filter: unknown[]; mustNot: unknown[]; should: unknown[] } {
  const marks = l.marks.map(titleHas);
  const marked = { bool: { _name: MARKED, should: marks, minimum_should_match: 1 } };
  const pieces = (l.pieces ?? []).map((p) => ({
    bool: {
      _name: p.id,
      filter: [
        { terms: { gender: [p.gender, 'UNISEX'] } },
        {
          bool: {
            should: [
              ...p.starts.map((word) => titleStarts({ word, not: [] })),
              ...(p.categories ? [{ terms: { categoryId: p.categories } }] : []),
            ],
            minimum_should_match: 1,
          },
        },
        ...(p.any ? [{ bool: { should: p.any.map(titleHas), minimum_should_match: 1 } }] : []),
      ],
      must_not: [
        ...(p.not ?? []).map(titleHas),
        ...(p.notCategories ? [{ terms: { categoryId: p.notCategories } }] : []),
      ],
    },
  }));
  const counted = l.marksCount && marks.length > 0;
  return {
    filter: [
      ...(l.pieces
        ? [{ bool: { should: [...pieces, ...(counted ? [marked] : [])], minimum_should_match: 1 } }]
        : []),
      ...(l.colors.length > 0 ? [{ terms: { colors: l.colors } }] : []),
    ],
    mustNot: [
      ...l.avoid.map(titleHas),
      ...(l.plain
        ? [
            {
              bool: {
                filter: [{ prefix: { attributes: 'pattern:' } }],
                must_not: [{ term: { attributes: 'pattern:SOLID' } }],
              },
            },
          ]
        : []),
    ],
    should: [
      ...(marks.length > 0 && !(counted && l.pieces) ? [marked] : []),
      ...(l.attribute ? [{ term: { attributes: `occasion:${l.attribute}` } }] : []),
    ],
  };
}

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
  /**
   * The shopper's own garment word. Shops file one garment in different categories («بلوز مردانه»
   * under T-shirts), so a title that starts with it is as good as the category; with
   * `titleWordOnly` it is required besides the category (one chosen on the page).
   */
  titleWord?: GarmentWord | null;
  titleWordOnly?: boolean;
  /** ADR 0087: the garments of an occasion or a style. */
  look?: LookFilter;
  /** Any of these sizes, or a title that says so («سایز بزرگ»). */
  largeSizes?: readonly string[];
  /** Titles that start with one of these are left out. */
  notStarts?: readonly string[];
  /** M3.1: any of these category prefixes (a stylist slot). */
  categories?: string[];
  /** M3.1: adult products only (the stylist never dresses a child). */
  adultOnly?: boolean;
  /** M3.5: only these shops (a platform-API key that embeds its own catalog). */
  productId?: string;
  shopIds?: string[];
  /** M3.7: one market (default IR): amounts of two currencies are never compared. */
  market?: string;
  /**
   * ADR 0050: also radar items of other shops (the public text search only). Off for the stylist,
   * the home page, clusters and platform-API keys: they show only products one can buy here.
   */
  external?: boolean;
}

/** ADR 0050: platform products only, or also unexpired radar items. */
export function kindFilter(external: boolean | undefined, now: Date): unknown {
  if (!external) return { bool: { must_not: [{ term: { kind: 'EXTERNAL' } }] } };
  return { bool: { must_not: [{ range: { expiresAt: { lt: now.toISOString() } } }] } };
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
  const look = f.look ? lookQuery(f.look) : null;
  if (look) filter.push(...look.filter);
  if (f.largeSizes) {
    filter.push({
      bool: {
        should: [{ terms: { sizes: f.largeSizes } }, titleHas('سایز بزرگ')],
        minimum_should_match: 1,
      },
    });
  }
  const mustNot: unknown[] = [
    ...(look?.mustNot ?? []),
    ...(f.notStarts ?? []).map((word) => titleStarts({ word, not: [] })),
  ];
  if (f.category) {
    const inCategory = { term: { categoryPath: f.category } };
    if (!f.titleWord) filter.push(inCategory);
    else if (f.titleWordOnly) filter.push(inCategory, titleStarts(f.titleWord));
    else {
      filter.push({
        bool: { should: [inCategory, titleStarts(f.titleWord)], minimum_should_match: 1 },
      });
    }
  }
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
  if (f.categories) filter.push({ terms: { categoryPath: f.categories } });
  if (f.adultOnly) filter.push({ term: { ageGroup: 'ADULT' } });
  if (f.productId) filter.push({ term: { productId: f.productId } });
  if (f.shopIds) filter.push({ terms: { shopId: f.shopIds } });
  filter.push({ term: { market: f.market ?? 'IR' } });
  filter.push(kindFilter(f.external, opts.now));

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
  const should: unknown[] = [
    ...(f.fit && !f.fitStrict
      ? [{ term: { attributes: { value: `fit:${f.fit}`, boost: 2 } } }]
      : []),
    ...(look?.should ?? []),
    ...(f.largeSizes ? [titleHas('سایز بزرگ')] : []),
  ];

  const query = {
    script_score: {
      query: { bool: { must, filter, should, must_not: mustNot } },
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
    _source: { excludes: ['description', 'attributeText', 'imageVector'] },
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
  const KEYED = new Set(['term', 'terms', 'range', 'match', 'match_phrase', 'prefix', 'knn']);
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
      // `intervals` holds the field name, then only its own options.
      if (k === 'intervals') {
        for (const field of Object.keys(v as object)) out.add(field);
        continue;
      }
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

export interface KnnFilters {
  /** Category id or a root (`top`); null = any. */
  category: string | null;
  gender?: Gender | null;
  color?: string | null;
  size?: string | null;
  minRial?: bigint | null;
  maxRial?: bigint | null;
  /** Only products cheaper than this (rial; «همین را ارزان‌تر»). */
  cheaperThan?: bigint | null;
  /** Leave out this product group (`collapseKey`: the product itself and its cluster). */
  excludeCollapseKey?: string | null;
  /** M3.7: one market (default IR); a price filter compares one currency only. */
  market?: string;
}

/**
 * Nearest neighbours of an image vector (M2.2, ADR 0021): Lucene k-NN with the filters inside the
 * search (efficient filtering), one result per cluster. Only vector similarity orders the result,
 * or the price for «ارزان‌تر»; no paid field (CLAUDE.md «رتبه‌بندی پولی ممنوع»).
 */
export function buildKnnBody(
  vector: number[],
  f: KnnFilters,
  opts: {
    k: number;
    from: number;
    size: number;
    /** Lowest score kept (Lucene cosinesimil score = (1 + cosine) / 2). */
    minScore?: number;
    sort?: 'similarity' | 'price_asc';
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
  const range: Record<string, string> = {};
  if (f.minRial != null) range.gte = f.minRial.toString();
  if (f.maxRial != null) range.lte = f.maxRial.toString();
  if (f.cheaperThan != null) range.lt = f.cheaperThan.toString();
  if (Object.keys(range).length > 0) filter.push({ range: { minPrice: range } });
  filter.push({ term: { market: f.market ?? 'IR' } });
  // ADR 0050: radar items have no vector, but a photo search never shows them either way.
  const mustNot: unknown[] = [
    { term: { kind: 'EXTERNAL' } },
    ...(f.excludeCollapseKey ? [{ term: { collapseKey: f.excludeCollapseKey } }] : []),
  ];
  const knn: Record<string, unknown> = { vector, k: opts.k };
  knn.filter = { bool: { filter, must_not: mustNot } };
  return {
    query: { knn: { imageVector: knn } },
    from: opts.from,
    size: opts.size,
    collapse: { field: 'collapseKey' },
    _source: { excludes: ['description', 'attributeText', 'imageVector'] },
    ...(opts.minScore !== undefined ? { min_score: opts.minScore } : {}),
    ...(opts.sort === 'price_asc'
      ? { sort: [{ minPrice: 'asc' }, { productId: 'asc' }], track_scores: true }
      : {}),
  };
}
