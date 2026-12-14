import { z } from 'zod';
import { defineEndpoint, emptyResponse, noBody } from './endpoint';

// ADR 0047: market radar of the central console. Public product data of other apparel shops,
// kept 6 hours and shown only to platform admins; never to shoppers. Amounts are rial strings
// (CLAUDE.md rule 4); the console shows toman.

const rial = z.string().regex(/^\d+$/);
const genderSchema = z.enum(['FEMALE', 'MALE', 'UNISEX']);

export const radarMethodSchema = z.enum(['SITEMAP_JSONLD', 'WC_STORE_API']);
export const radarPriceUnitSchema = z.enum(['RIAL', 'TOMAN']);
export const radarStatusSchema = z.enum(['RUNNING', 'OK', 'PARTIAL', 'FAILED', 'SKIPPED']);
export type RadarStatus = z.infer<typeof radarStatusSchema>;

/** Stable failure codes of a refresh (shown translated; never a URL or an address). */
export const RADAR_ERROR_CODES = [
  'ROBOTS_UNAVAILABLE',
  'ROBOTS_DISALLOWED',
  'SITEMAP_UNAVAILABLE',
  'NO_PRODUCT_URLS',
  'NO_PRODUCT_DATA',
  'BOT_CHALLENGE',
  'HTTP_ERROR',
  'URL_INVALID',
  'ADDRESS_BLOCKED',
  'TIMEOUT',
  'TOO_LARGE',
  'NETWORK',
  'REDIRECT_OFFSITE',
  'INTERRUPTED',
] as const;
export type RadarErrorCode = (typeof RADAR_ERROR_CODES)[number];

export const radarSourceSchema = z.object({
  id: z.string(),
  name: z.string(),
  domain: z.string(),
  baseUrl: z.string(),
  method: radarMethodSchema,
  sitemapUrl: z.string().nullable(),
  productPattern: z.string().nullable(),
  priceUnit: radarPriceUnitSchema,
  noPrice: z.boolean(),
  defaultGender: genderSchema.nullable(),
  enabled: z.boolean(),
  note: z.string().nullable(),
  maxItems: z.number().int(),
  lastRunAt: z.string().nullable(),
  lastOkAt: z.string().nullable(),
  lastStatus: radarStatusSchema.nullable(),
  lastError: z.string().nullable(),
  lastItemCount: z.number().int(),
  /** Items of this shop that are still fresh (younger than the TTL). */
  liveItems: z.number().int(),
  /** ADR 0050: visits sent to this shop from the public search in the last 30 days. */
  clicks30d: z.number().int(),
});
export type RadarSource = z.infer<typeof radarSourceSchema>;

export const radarSourcesSchema = z.object({
  ttlHours: z.number().int(),
  sources: z.array(radarSourceSchema),
});
export type RadarSources = z.infer<typeof radarSourcesSchema>;

export const radarRunSchema = z.object({
  id: z.string(),
  trigger: z.enum(['SCHEDULE', 'MANUAL']),
  status: radarStatusSchema,
  errorCode: z.string().nullable(),
  pagesFetched: z.number().int(),
  itemCount: z.number().int(),
  skippedByRobots: z.number().int(),
  failedPages: z.number().int(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type RadarRun = z.infer<typeof radarRunSchema>;

const domainRe = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
const originRe = /^https:\/\/[a-z0-9.-]+$/;

/** A regex the server compiles; at most 200 characters. */
const patternSchema = z
  .string()
  .max(200)
  .refine((s) => {
    try {
      new RegExp(s);
      return true;
    } catch {
      return false;
    }
  }, 'invalid regex');

export const radarSourceBody = z
  .object({
    name: z.string().trim().min(1).max(80),
    domain: z.string().trim().toLowerCase().regex(domainRe),
    baseUrl: z.string().trim().toLowerCase().regex(originRe),
    method: radarMethodSchema,
    sitemapUrl: z.url().startsWith('https://').max(500).nullable().default(null),
    productPattern: patternSchema.nullable().default(null),
    priceUnit: radarPriceUnitSchema.default('RIAL'),
    noPrice: z.boolean().default(false),
    defaultGender: genderSchema.nullable().default(null),
    enabled: z.boolean().default(true),
    note: z.string().trim().max(300).nullable().default(null),
    maxItems: z.number().int().min(1).max(2000).default(300),
  })
  .strict();
export type RadarSourceBody = z.output<typeof radarSourceBody>;

export const radarSourcePatch = z
  .object({
    name: z.string().trim().min(1).max(80),
    baseUrl: z.string().trim().toLowerCase().regex(originRe),
    method: radarMethodSchema,
    sitemapUrl: z.url().startsWith('https://').max(500).nullable(),
    productPattern: patternSchema.nullable(),
    priceUnit: radarPriceUnitSchema,
    noPrice: z.boolean(),
    defaultGender: genderSchema.nullable(),
    enabled: z.boolean(),
    note: z.string().trim().max(300).nullable(),
    maxItems: z.number().int().min(1).max(2000),
  })
  .partial()
  .strict();
export type RadarSourcePatch = z.output<typeof radarSourcePatch>;

export const radarRefreshBody = z
  .object({ sourceId: z.string().min(1).max(64).optional() })
  .strict();
export type RadarRefreshBody = z.output<typeof radarRefreshBody>;

export const radarRefreshResponse = z.object({
  /** Shops whose refresh started now (in the background). */
  started: z.array(z.string()),
  /** Shops already being refreshed. */
  running: z.array(z.string()),
});
export type RadarRefreshResponse = z.infer<typeof radarRefreshResponse>;

export const radarAskQuery = z.object({ q: z.string().trim().min(1).max(300) }).strict();
export type RadarAskQuery = z.output<typeof radarAskQuery>;

export const radarSortSchema = z.enum(['RELEVANCE', 'PRICE_ASC', 'PRICE_DESC', 'DISCOUNT']);
export const radarIntentSchema = z.enum([
  'CHEAPEST',
  'PRICIEST',
  'WHO_HAS',
  'COMPARE',
  'DISCOUNT',
  'IN_STOCK',
]);
export type RadarIntent = z.infer<typeof radarIntentSchema>;

export const radarItemSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  shopName: z.string(),
  title: z.string(),
  url: z.string(),
  priceRial: rial.nullable(),
  regularRial: rial.nullable(),
  /** Whole percent off the regular price, when the site gives both. */
  discountPercent: z.number().int().nullable(),
  inStock: z.boolean().nullable(),
  category: z.string().nullable(),
  gender: genderSchema.nullable(),
  colors: z.array(z.string()),
  sizes: z.array(z.string()),
  fetchedAt: z.string(),
});
export type RadarItem = z.infer<typeof radarItemSchema>;

export const radarShopSummarySchema = z.object({
  sourceId: z.string(),
  shopName: z.string(),
  count: z.number().int(),
  inStock: z.number().int(),
  /** Over the items with a trustworthy price; null when there is none. */
  minRial: rial.nullable(),
  medianRial: rial.nullable(),
  maxRial: rial.nullable(),
});
export type RadarShopSummary = z.infer<typeof radarShopSummarySchema>;

export const radarAnswerSchema = z.object({
  query: z.string(),
  understood: z.object({
    category: z.string().nullable(),
    categoryName: z.string().nullable(),
    gender: genderSchema.nullable(),
    color: z.string().nullable(),
    size: z.string().nullable(),
    minRial: rial.nullable(),
    maxRial: rial.nullable(),
    /** Free words every result's title contains. */
    words: z.array(z.string()),
    intents: z.array(radarIntentSchema),
  }),
  sort: radarSortSchema,
  /** The free words found nothing, so they were dropped (said on the page, never hidden). */
  relaxedWords: z.array(z.string()),
  total: z.number().int(),
  items: z.array(radarItemSchema),
  byShop: z.array(radarShopSummarySchema),
  /** How many fresh items were searched, and the oldest fetch among them. */
  searched: z.number().int(),
  oldestFetchedAt: z.string().nullable(),
});
export type RadarAnswer = z.infer<typeof radarAnswerSchema>;

/**
 * ADR 0052: the browser reports the radar items it showed on the first page of one logged search
 * (once per log id). Ids and positions only: nothing personal.
 */
export const radarSeenBody = z
  .object({
    logId: z.string().regex(/^\d{1,20}$/),
    items: z
      .array(
        z.object({
          id: z.string().regex(/^[\w-]{1,64}$/),
          position: z.number().int().min(1).max(100),
        }),
      )
      .min(1)
      .max(60),
  })
  .strict();
export type RadarSeenBody = z.infer<typeof radarSeenBody>;

/** ADR 0052: the optional query of `/v1/public/go/:id`: which logged search and which position. */
export const radarGoQuery = z.object({
  l: z
    .string()
    .regex(/^\d{1,20}$/)
    .optional(),
  p: z.coerce.number().int().min(1).max(100).optional(),
});
export type RadarGoQuery = z.infer<typeof radarGoQuery>;

export const publicRadarEndpoints = {
  seen: defineEndpoint({
    method: 'POST',
    path: '/v1/public/radar/seen',
    request: radarSeenBody,
    response: emptyResponse,
    auth: false,
  }),
};

const base = '/v1/admin/radar';

export const adminRadarEndpoints = {
  sources: defineEndpoint({
    method: 'GET',
    path: `${base}/sources`,
    request: noBody,
    response: radarSourcesSchema,
    auth: true,
  }),
  runs: defineEndpoint({
    method: 'GET',
    path: `${base}/sources/:id/runs`,
    request: noBody,
    response: z.object({ runs: z.array(radarRunSchema) }),
    auth: true,
  }),
  createSource: defineEndpoint({
    method: 'POST',
    path: `${base}/sources`,
    request: radarSourceBody,
    response: radarSourceSchema,
    auth: true,
  }),
  updateSource: defineEndpoint({
    method: 'PATCH',
    path: `${base}/sources/:id`,
    request: radarSourcePatch,
    response: radarSourceSchema,
    auth: true,
  }),
  refresh: defineEndpoint({
    method: 'POST',
    path: `${base}/refresh`,
    request: radarRefreshBody,
    response: radarRefreshResponse,
    auth: true,
  }),
  ask: defineEndpoint({
    method: 'GET',
    path: `${base}/ask`, // ?q=
    request: noBody,
    response: radarAnswerSchema,
    auth: true,
  }),
};
