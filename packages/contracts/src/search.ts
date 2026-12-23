import { z } from 'zod';
import { toAsciiDigits } from './common';
import { defineEndpoint, emptyResponse, noBody } from './endpoint';
import { genderSchema } from './catalog';
import { publicImageSchema } from './storefront';
import { currencySchema, localeSchema, marketSchema } from './markets';

// Public search across shops (phase-2 M2.1, ADR 0020). No login; nothing personal is sent or logged.

const rialString = z.string().regex(/^\d+$/);

// Moved to ./common so size-chart can use it without importing the storefront graph.
export { normalizeFa } from './common';

export const SEARCH_SORTS = ['relevance', 'price_asc', 'price_desc', 'newest'] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];
export const SEARCH_PAGE_SIZE = 24;
export const SEARCH_MAX_PAGE = 20;
export const SEARCH_FITS = ['SLIM', 'REGULAR', 'RELAXED', 'OVERSIZED'] as const;

const priceQuery = z
  .string()
  .trim()
  .transform((v) => toAsciiDigits(v))
  .pipe(z.string().regex(/^\d{1,15}$/));

/** Query string of `/v1/public/search`; prices are rial (the UI converts toman ↔ rial). */
export const searchQuerySchema = z.object({
  q: z.string().trim().max(200).default(''),
  category: z
    .string()
    .trim()
    .regex(/^[a-z_.]{1,60}$/)
    .optional(),
  gender: genderSchema.optional(),
  color: z.string().trim().max(40).optional(),
  size: z.string().trim().max(20).optional(),
  fit: z.enum(SEARCH_FITS).optional(),
  min: priceQuery.optional(),
  max: priceQuery.optional(),
  /** Omitted: the order named in the text («ارزون‌ترین تیشرت», `parsed.sort`), else relevance. */
  sort: z.enum(SEARCH_SORTS).optional(),
  page: z.coerce.number().int().min(1).max(SEARCH_MAX_PAGE).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(SEARCH_PAGE_SIZE),
  /**
   * M3.7 (ADR 0035): one market per search (its shops, its currency: amounts of two currencies
   * are never compared), and the query language (default: the market's).
   */
  market: marketSchema.default('IR'),
  lang: localeSchema.optional(),
});
export type SearchQuery = z.output<typeof searchQuerySchema>;

/**
 * An occasion or a style the text asks clothes for (ADR 0087). The garments of each are the
 * platform's own choice by rules, so the page says so and never presents it as the shop's word.
 */
export const SEARCH_LOOKS = [
  'GIFT',
  'MOURNING',
  'GROOM',
  'YALDA',
  'VALENTINE',
  'ENGAGEMENT',
  'WEDDING',
  'GATHERING',
  'PARTY',
  'GRADUATION',
  'OFFICE',
  'FORMAL',
  'PILGRIMAGE',
  'MATERNITY',
  'MOUNTAIN',
  'SPORT',
  'UNIVERSITY',
  'BEACH',
  'RAIN',
  'TRAVEL',
  'HOME',
  'NOWRUZ',
  'DATE',
  'STREET',
  'CLASSIC',
  'MINIMAL',
  'MODEST',
  'SUMMER',
  'WINTER',
  'AUTUMN',
  'SPRING',
  'CEREMONY',
  'EVERYDAY',
  'PAIR',
] as const;
export type SearchLookId = (typeof SEARCH_LOOKS)[number];

/** What the rule parser understood from the free text (shown as removable chips). */
export const parsedQuerySchema = z.object({
  text: z.string(),
  category: z.string().nullable(),
  gender: genderSchema.nullable(),
  color: z.string().nullable(),
  size: z.string().nullable(),
  fit: z.enum(SEARCH_FITS).nullable(),
  minRial: rialString.nullable(),
  maxRial: rialString.nullable(),
  /** The order named in the text; used when the request has no `sort` of its own. */
  sort: z.enum(SEARCH_SORTS).nullable().default(null),
});
export type ParsedQuery = z.infer<typeof parsedQuerySchema>;

export const searchHitSchema = z.object({
  productId: z.string(),
  /** Same product in several shops (admin-approved cluster): link to `/p/[clusterId]`. */
  clusterId: z.string().nullable(),
  /** Shops offering the cluster (1 when the product is not clustered). */
  offerCount: z.number().int().min(1),
  title: z.string(),
  shopSlug: z.string(),
  shopName: z.string(),
  minPriceRial: rialString,
  priceVaries: z.boolean(),
  image: publicImageSchema.nullable(),
  colors: z.array(z.string()),
  /**
   * The color asked for, when the product has it but its photo may show another one: the card says
   * «رنگ مشکی هم دارد» instead of letting a beige photo answer «مشکی».
   */
  alsoInColor: z.string().nullable().default(null),
  /**
   * ADR 0050: PRODUCT = a shop on the platform (verified: buy, try on, full page); EXTERNAL = an
   * item the market radar read from another shop's public site (a link to that page only).
   */
  kind: z.enum(['PRODUCT', 'EXTERNAL']).default('PRODUCT'),
  verified: z.boolean().default(true),
  /** EXTERNAL only: our counting redirect to the shop's page (`/v1/public/go/:id`). */
  externalUrl: z.string().nullable().default(null),
  /** EXTERNAL only: when the price was read (shown as «قیمت حدود X پیش», never as certain). */
  priceAt: z.iso.datetime().nullable().default(null),
});
export type SearchHit = z.infer<typeof searchHitSchema>;

export const searchFacetSchema = z.object({ value: z.string(), count: z.number().int() });

export const searchResponseSchema = z.object({
  items: z.array(searchHitSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageCount: z.number().int(),
  parsed: parsedQuerySchema,
  facets: z.object({
    categories: z.array(searchFacetSchema.extend({ nameFa: z.string() })),
    colors: z.array(searchFacetSchema),
    sizes: z.array(searchFacetSchema),
  }),
  /**
   * True when no product has the other words of the query («راحتی»), so the items match only what
   * was understood (`parsed`: category, color, size, price…). The page must say so.
   */
  closest: z.boolean().default(false),
  /**
   * Words no product has, read as the garment, color or gender they were probably meant to be
   * («تیشرط» → «تیشرت»). The page must say so.
   */
  corrected: z.array(z.object({ from: z.string(), to: z.string() })).default([]),
  /** The occasion or style understood, with the shopper's own word («خاکسپاری»). */
  look: z
    .object({ id: z.enum(SEARCH_LOOKS), word: z.string() })
    .nullable()
    .default(null),
  /** Id of this search in the anonymous search log, for the click report; null when not logged. */
  logId: z.string().nullable(),
  /** M3.7: the currency of every amount in this answer (the market's; base unit). */
  currency: currencySchema.default('IRR'),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;

export const searchHomeSchema = z.object({
  categories: z.array(z.object({ id: z.string(), nameFa: z.string(), count: z.number().int() })),
  newest: z.array(searchHitSchema),
});
export type SearchHome = z.infer<typeof searchHomeSchema>;

export const clusterOfferSchema = z.object({
  productId: z.string(),
  shopSlug: z.string(),
  shopName: z.string(),
  shopCity: z.string().nullable(),
  minPriceRial: rialString,
  priceVaries: z.boolean(),
  image: publicImageSchema.nullable(),
  colors: z.array(z.string()),
  sizes: z.array(z.string()),
});
export type ClusterOffer = z.infer<typeof clusterOfferSchema>;

export const publicClusterSchema = z.object({
  id: z.string(),
  title: z.string(),
  categoryId: z.string(),
  categoryName: z.string(),
  offers: z.array(clusterOfferSchema),
});
export type PublicCluster = z.infer<typeof publicClusterSchema>;

export const searchClickBody = z.object({
  logId: z.string().regex(/^\d{1,20}$/),
  productId: z.string().min(1).max(40),
  position: z.number().int().min(1).max(1000),
});
export type SearchClickBody = z.infer<typeof searchClickBody>;

export const searchEndpoints = {
  search: defineEndpoint({
    method: 'GET',
    path: '/v1/public/search', // ?q&category&gender&color&size&fit&min&max&sort&page
    request: noBody,
    response: searchResponseSchema,
    auth: false,
  }),
  home: defineEndpoint({
    method: 'GET',
    path: '/v1/public/search/home',
    request: noBody,
    response: searchHomeSchema,
    auth: false,
  }),
  cluster: defineEndpoint({
    method: 'GET',
    path: '/v1/public/clusters/:id',
    request: noBody,
    response: publicClusterSchema,
    auth: false,
  }),
  click: defineEndpoint({
    method: 'POST',
    path: '/v1/public/search/click',
    request: searchClickBody,
    response: emptyResponse,
    auth: false,
  }),
};

// ---------- admin (SUPER_ADMIN) ----------

/**
 * One synonym rule per line in OpenSearch Solr format: `a, b, c` (equivalent) or `a => b`.
 * Lines are normalized with `normalizeFa`; `#` starts a comment.
 */
const synonymLine = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((l) => !/[\n\r]/.test(l), 'SYNONYM_INVALID')
  .refine(
    (l) =>
      /^[^,=>]+(\s*,\s*[^,=>]+)+$/.test(l) || /^[^,=>]+(\s*,\s*[^,=>]+)*\s*=>\s*[^,=>]+$/.test(l),
    'SYNONYM_INVALID',
  );

export const synonymsSchema = z.object({
  /** Versioned file in the repository (read-only here). */
  base: z.array(z.string()),
  /** Console additions, applied after the base file. */
  extra: z.array(synonymLine).max(2000),
  updatedAt: z.string().nullable(),
});
export type Synonyms = z.infer<typeof synonymsSchema>;

export const putSynonymsBody = z.object({ extra: z.array(synonymLine).max(2000) }).strict();

export const clusterCandidateStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);

const candidateProduct = z.object({
  productId: z.string(),
  title: z.string(),
  shopSlug: z.string(),
  shopName: z.string(),
  thumbUrl: z.string().nullable(),
  minPriceRial: rialString.nullable(),
  clusterId: z.string().nullable(),
});

export const clusterCandidateSchema = z.object({
  id: z.string(),
  hamming: z.number().int(),
  titleSimilarity: z.number(),
  status: clusterCandidateStatusSchema,
  createdAt: z.string(),
  a: candidateProduct,
  b: candidateProduct,
});
export type ClusterCandidate = z.infer<typeof clusterCandidateSchema>;

export const searchStatusSchema = z.object({
  enabled: z.boolean(),
  /** Index the alias points to, or null when OpenSearch is off or unreachable. */
  index: z.string().nullable(),
  documents: z.number().int().nullable(),
  outboxPending: z.number().int(),
  pendingCandidates: z.number().int(),
});
export type SearchStatus = z.infer<typeof searchStatusSchema>;

export const adminSearchEndpoints = {
  status: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/search/status',
    request: noBody,
    response: searchStatusSchema,
    auth: true,
  }),
  synonyms: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/search/synonyms',
    request: noBody,
    response: synonymsSchema,
    auth: true,
  }),
  putSynonyms: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/search/synonyms',
    request: putSynonymsBody,
    response: synonymsSchema,
    auth: true,
  }),
  candidates: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/search/clusters/candidates', // ?status=PENDING&productId=
    request: noBody,
    response: z.object({ items: z.array(clusterCandidateSchema) }),
    auth: true,
  }),
  decide: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/search/clusters/candidates/:id/decision',
    request: z.object({ approve: z.boolean() }).strict(),
    response: clusterCandidateSchema,
    auth: true,
  }),
  scan: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/search/clusters/scan',
    request: noBody,
    response: z.object({ created: z.number().int() }),
    auth: true,
  }),
  reindex: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/search/reindex',
    request: noBody,
    response: z.object({ index: z.string(), documents: z.number().int() }),
    auth: true,
  }),
};
