import { z } from 'zod';
import { defineEndpoint, emptyResponse, noBody } from './endpoint';
import { jobViewSchema } from './jobs';
import {
  createProductBody,
  productListItemSchema,
  productSchema,
  putMeasurementsBody,
  putVariantsBody,
  updateProductBody,
} from './products';
import { putAttributesBody } from './catalog';
import { createStudioJobBody, studioJobViewSchema, studioPrecheckSchema } from './studio';

/*
 * M2.7 integrations v2 (ADR 0026): inbound product feed, public feed export, the seller's REST API
 * with scoped keys, outbound webhooks, and the try-on and size-chart widget for any site.
 */

// ---------- inbound feed ----------
export const FEED_FORMATS = ['AUTO', 'XML', 'JSON', 'CSV'] as const;
export const FEED_CURRENCIES = ['IRR', 'IRT'] as const;
export const FEED_STATUSES = ['ACTIVE', 'PAUSED', 'ERROR'] as const;
/** [پیکربندی] Defaults of the feed fetch (ADR 0026). */
export const FEED_DEFAULT_INTERVAL_HOURS = 6;
export const FEED_MAX_ITEMS = 5000;

export const feedRunViewSchema = z.object({
  id: z.string(),
  status: z.enum(['RUNNING', 'OK', 'NOT_MODIFIED', 'FAILED']),
  counts: z.record(z.string(), z.number().int()),
  error: z.string().nullable(),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
});
export type FeedRunView = z.infer<typeof feedRunViewSchema>;

export const feedCategoryViewSchema = z.object({
  feedCategory: z.string(),
  /** Items of the last run in this feed category. */
  items: z.number().int(),
  categoryId: z.string().nullable(),
  /** Platform category guessed from the name; never applied without the seller. */
  suggestedCategoryId: z.string().nullable(),
});
export type FeedCategoryView = z.infer<typeof feedCategoryViewSchema>;

export const feedViewSchema = z.object({
  id: z.string(),
  url: z.string(),
  format: z.enum(FEED_FORMATS),
  currency: z.enum(FEED_CURRENCIES),
  intervalHours: z.number().int(),
  status: z.enum(FEED_STATUSES),
  lastFetchAt: z.iso.datetime().nullable(),
  nextFetchAt: z.iso.datetime(),
  lastError: z.string().nullable(),
  consecutiveFailures: z.number().int(),
  lastRun: feedRunViewSchema.nullable(),
  categories: z.array(feedCategoryViewSchema),
});
export type FeedView = z.infer<typeof feedViewSchema>;

export const putFeedBody = z.object({
  url: z.url().max(2000),
  format: z.enum(FEED_FORMATS).default('AUTO'),
  currency: z.enum(FEED_CURRENCIES).default('IRR'),
  intervalHours: z.number().int().min(1).max(168).default(FEED_DEFAULT_INTERVAL_HOURS),
});
export type PutFeedBody = z.output<typeof putFeedBody>;

export const patchFeedBody = z.object({ status: z.enum(['ACTIVE', 'PAUSED']) });

export const putFeedCategoryMapsBody = z.object({
  maps: z
    .array(
      z.object({
        feedCategory: z.string().trim().min(1).max(300),
        categoryId: z.string().trim().min(1).max(60).nullable(),
      }),
    )
    .max(500),
});

// ---------- feed export ----------
export const feedExportViewSchema = z.object({
  enabled: z.boolean(),
  urls: z.object({ google: z.string(), json: z.string(), csv: z.string() }),
});
export type FeedExportView = z.infer<typeof feedExportViewSchema>;

// ---------- API keys ----------
export const API_SCOPES = [
  'products:read',
  'products:write',
  'jobs:read',
  'studio:write',
  // M3.5 (ADR 0033): the /v2 products.
  'tryon:write',
  'size:read',
  'search:read',
  'stylist:read',
] as const;
export type ApiScope = (typeof API_SCOPES)[number];
export const API_KEY_PREFIX = 'sk_live_';
/** M3.5: a sandbox key: reads are real, nothing is generated or charged. */
export const API_TEST_KEY_PREFIX = 'sk_test_';
export const API_KEY_MODES = ['LIVE', 'TEST'] as const;
export type ApiKeyMode = (typeof API_KEY_MODES)[number];

export const apiKeyViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  prefix: z.string(),
  scopes: z.array(z.enum(API_SCOPES)),
  /** M3.5: LIVE, or TEST (sandbox). */
  mode: z.enum(API_KEY_MODES),
  lastUsedAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type ApiKeyView = z.infer<typeof apiKeyViewSchema>;

export const createApiKeyBody = z.object({
  name: z.string().trim().min(1).max(60),
  scopes: z
    .array(z.enum(API_SCOPES))
    .min(1)
    .max(API_SCOPES.length)
    .transform((s) => [...new Set(s)]),
  mode: z.enum(API_KEY_MODES).default('LIVE'),
});

/** The full key is in this response only; the platform keeps its hash. */
export const createdApiKeySchema = z.object({ key: apiKeyViewSchema, secret: z.string() });

// ---------- outbound webhooks ----------
export const WEBHOOK_EVENTS = ['product.updated', 'job.completed'] as const;
export type WebhookEventName = (typeof WEBHOOK_EVENTS)[number];
/** Signature headers of every outbound delivery (same scheme as inbound webhooks, docs/04 §6). */
export const WEBHOOK_HEADERS = {
  signature: 'x-stylist-signature',
  timestamp: 'x-stylist-timestamp',
  delivery: 'x-stylist-delivery',
  event: 'x-stylist-event',
} as const;

export const webhookEndpointViewSchema = z.object({
  id: z.string(),
  url: z.string(),
  events: z.array(z.enum(WEBHOOK_EVENTS)),
  active: z.boolean(),
  consecutiveFailures: z.number().int(),
  disabledAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type WebhookEndpointView = z.infer<typeof webhookEndpointViewSchema>;

export const createWebhookBody = z.object({
  url: z.url().max(2000),
  events: z
    .array(z.enum(WEBHOOK_EVENTS))
    .min(1)
    .transform((e) => [...new Set(e)]),
});

export const patchWebhookBody = z
  .object({
    active: z.boolean(),
    events: z
      .array(z.enum(WEBHOOK_EVENTS))
      .min(1)
      .transform((e) => [...new Set(e)]),
  })
  .partial();

/** The signing secret is in this response only (stored encrypted). */
export const createdWebhookSchema = z.object({
  endpoint: webhookEndpointViewSchema,
  secret: z.string(),
});

export const webhookDeliveryViewSchema = z.object({
  id: z.string(),
  event: z.string(),
  status: z.enum(['PENDING', 'DELIVERED', 'DEAD']),
  attempts: z.number().int(),
  responseStatus: z.number().int().nullable(),
  lastError: z.string().nullable(),
  createdAt: z.iso.datetime(),
  deliveredAt: z.iso.datetime().nullable(),
  nextAttemptAt: z.iso.datetime(),
});
export type WebhookDeliveryView = z.infer<typeof webhookDeliveryViewSchema>;

/** Body of a delivery: small, ids only, no personal data (ADR 0026). */
export const webhookBodySchema = z.discriminatedUnion('event', [
  z.object({
    id: z.string(),
    event: z.literal('product.updated'),
    createdAt: z.iso.datetime(),
    shopId: z.string(),
    data: z.object({
      productId: z.string(),
      externalId: z.string().nullable(),
      source: z.string(),
      status: z.string(),
      updatedAt: z.iso.datetime(),
    }),
  }),
  z.object({
    id: z.string(),
    event: z.literal('job.completed'),
    createdAt: z.iso.datetime(),
    shopId: z.string(),
    data: z.object({
      jobId: z.string(),
      type: z.string(),
      status: z.string(),
      outputMediaIds: z.array(z.string()),
      finishedAt: z.iso.datetime().nullable(),
    }),
  }),
  z.object({
    id: z.string(),
    event: z.literal('ping'),
    createdAt: z.iso.datetime(),
    shopId: z.string(),
    data: z.object({}),
  }),
]);
export type WebhookBody = z.infer<typeof webhookBodySchema>;

// ---------- sites and widget ----------
export const shopSiteViewSchema = z.object({
  id: z.string(),
  origin: z.string(),
  publicKey: z.string(),
  createdAt: z.iso.datetime(),
});
export type ShopSiteView = z.infer<typeof shopSiteViewSchema>;

export const createSiteBody = z.object({ origin: z.url().max(300) });

/** What the widget shows for one product of a seller's site (docs/04 §6). */
export const widgetV2TargetSchema = z.object({
  shopSlug: z.string(),
  productId: z.string(),
  /** Measurements exist: the «جدول سایز» button. */
  sizeChart: z.boolean(),
  /** Allowed category and the shop's try-on is on: the try-on button. */
  tryOn: z.boolean(),
  /** Origins that may frame the widget pages (frame-ancestors). */
  origins: z.array(z.string()),
});
export type WidgetV2Target = z.infer<typeof widgetV2TargetSchema>;

// ---------- the seller's REST API (/v1/api, Authorization: Bearer sk_live_…) ----------
export const apiCreateProductBody = createProductBody.extend({
  /** The seller's own id; unique per shop among API products. */
  externalId: z.string().trim().min(1).max(100).nullable().default(null),
});

export const apiProductSchema = productSchema.extend({
  externalId: z.string().nullable(),
  source: z.string(),
});
export type ApiProductView = z.infer<typeof apiProductSchema>;

export const apiProductListSchema = z.object({
  items: z.array(productListItemSchema),
  nextCursor: z.string().nullable(),
});

export const apiKeyInfoSchema = z.object({
  shopId: z.string(),
  name: z.string(),
  scopes: z.array(z.enum(API_SCOPES)),
  mode: z.enum(API_KEY_MODES).default('LIVE'),
});

const shopPath = '/v1/shops/:shopId';

export const integrationEndpoints = {
  // panel: feed
  feedGet: defineEndpoint({
    method: 'GET',
    path: `${shopPath}/feeds`,
    request: noBody,
    response: z.object({ feed: feedViewSchema.nullable() }),
    auth: true,
  }),
  feedPut: defineEndpoint({
    method: 'PUT',
    path: `${shopPath}/feeds`,
    request: putFeedBody,
    response: feedViewSchema,
    auth: true,
  }),
  feedPatch: defineEndpoint({
    method: 'PATCH',
    path: `${shopPath}/feeds`,
    request: patchFeedBody,
    response: feedViewSchema,
    auth: true,
  }),
  feedDelete: defineEndpoint({
    method: 'DELETE',
    path: `${shopPath}/feeds`,
    request: noBody,
    response: emptyResponse,
    auth: true,
  }),
  feedRun: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/feeds/run`,
    request: noBody,
    response: feedRunViewSchema,
    auth: true,
  }),
  feedRuns: defineEndpoint({
    method: 'GET',
    path: `${shopPath}/feeds/runs`,
    request: noBody,
    response: z.object({ items: z.array(feedRunViewSchema) }),
    auth: true,
  }),
  feedCategoryMaps: defineEndpoint({
    method: 'PUT',
    path: `${shopPath}/feeds/category-maps`,
    request: putFeedCategoryMapsBody,
    response: feedViewSchema,
    auth: true,
  }),
  feedExportGet: defineEndpoint({
    method: 'GET',
    path: `${shopPath}/feeds/export`,
    request: noBody,
    response: feedExportViewSchema,
    auth: true,
  }),
  feedExportPut: defineEndpoint({
    method: 'PUT',
    path: `${shopPath}/feeds/export`,
    request: z.object({ enabled: z.boolean() }),
    response: feedExportViewSchema,
    auth: true,
  }),
  // panel: API keys
  apiKeys: defineEndpoint({
    method: 'GET',
    path: `${shopPath}/api-keys`,
    request: noBody,
    response: z.object({ items: z.array(apiKeyViewSchema) }),
    auth: true,
  }),
  apiKeyCreate: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/api-keys`,
    request: createApiKeyBody,
    response: createdApiKeySchema,
    auth: true,
  }),
  apiKeyRevoke: defineEndpoint({
    method: 'DELETE',
    path: `${shopPath}/api-keys/:keyId`,
    request: noBody,
    response: apiKeyViewSchema,
    auth: true,
  }),
  // panel: webhooks
  webhooks: defineEndpoint({
    method: 'GET',
    path: `${shopPath}/webhooks`,
    request: noBody,
    response: z.object({ items: z.array(webhookEndpointViewSchema) }),
    auth: true,
  }),
  webhookCreate: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/webhooks`,
    request: createWebhookBody,
    response: createdWebhookSchema,
    auth: true,
  }),
  webhookPatch: defineEndpoint({
    method: 'PATCH',
    path: `${shopPath}/webhooks/:endpointId`,
    request: patchWebhookBody,
    response: webhookEndpointViewSchema,
    auth: true,
  }),
  webhookDelete: defineEndpoint({
    method: 'DELETE',
    path: `${shopPath}/webhooks/:endpointId`,
    request: noBody,
    response: emptyResponse,
    auth: true,
  }),
  webhookTest: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/webhooks/:endpointId/test`,
    request: noBody,
    response: webhookDeliveryViewSchema,
    auth: true,
  }),
  webhookDeliveries: defineEndpoint({
    method: 'GET',
    path: `${shopPath}/webhooks/:endpointId/deliveries`,
    request: noBody,
    response: z.object({ items: z.array(webhookDeliveryViewSchema) }),
    auth: true,
  }),
  // panel: sites
  sites: defineEndpoint({
    method: 'GET',
    path: `${shopPath}/sites`,
    request: noBody,
    response: z.object({ items: z.array(shopSiteViewSchema) }),
    auth: true,
  }),
  siteCreate: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/sites`,
    request: createSiteBody,
    response: shopSiteViewSchema,
    auth: true,
  }),
  siteDelete: defineEndpoint({
    method: 'DELETE',
    path: `${shopPath}/sites/:siteId`,
    request: noBody,
    response: emptyResponse,
    auth: true,
  }),
  // public
  widgetTarget: defineEndpoint({
    method: 'GET',
    path: '/v1/public/widget/v2/target',
    request: noBody,
    response: widgetV2TargetSchema,
    auth: false,
  }),
} as const;

/** The seller's REST API: authenticated by an API key, not a user session. */
export const sellerApiEndpoints = {
  me: defineEndpoint({
    method: 'GET',
    path: '/v1/api/me',
    request: noBody,
    response: apiKeyInfoSchema,
    auth: false,
  }),
  products: defineEndpoint({
    method: 'GET',
    path: '/v1/api/products',
    request: noBody,
    response: apiProductListSchema,
    auth: false,
  }),
  product: defineEndpoint({
    method: 'GET',
    path: '/v1/api/products/:productId',
    request: noBody,
    response: apiProductSchema,
    auth: false,
  }),
  productByExternal: defineEndpoint({
    method: 'GET',
    path: '/v1/api/products/by-external/:externalId',
    request: noBody,
    response: apiProductSchema,
    auth: false,
  }),
  /** Create or update by the seller's own id (`source=API`); 200 either way. */
  productUpsert: defineEndpoint({
    method: 'PUT',
    path: '/v1/api/products/by-external/:externalId',
    request: createProductBody,
    response: apiProductSchema,
    auth: false,
  }),
  productCreate: defineEndpoint({
    method: 'POST',
    path: '/v1/api/products',
    request: apiCreateProductBody,
    response: apiProductSchema,
    auth: false,
  }),
  productUpdate: defineEndpoint({
    method: 'PATCH',
    path: '/v1/api/products/:productId',
    request: updateProductBody,
    response: apiProductSchema,
    auth: false,
  }),
  productArchive: defineEndpoint({
    method: 'DELETE',
    path: '/v1/api/products/:productId',
    request: noBody,
    response: apiProductSchema,
    auth: false,
  }),
  variants: defineEndpoint({
    method: 'PUT',
    path: '/v1/api/products/:productId/variants',
    request: putVariantsBody,
    response: apiProductSchema,
    auth: false,
  }),
  measurements: defineEndpoint({
    method: 'PUT',
    path: '/v1/api/products/:productId/measurements',
    request: putMeasurementsBody,
    response: apiProductSchema,
    auth: false,
  }),
  attributes: defineEndpoint({
    method: 'PUT',
    path: '/v1/api/products/:productId/attributes',
    request: putAttributesBody,
    response: apiProductSchema,
    auth: false,
  }),
  job: defineEndpoint({
    method: 'GET',
    path: '/v1/api/jobs/:jobId',
    request: noBody,
    response: jobViewSchema,
    auth: false,
  }),
  studioPrecheck: defineEndpoint({
    method: 'POST',
    path: '/v1/api/studio/precheck',
    request: createStudioJobBody,
    response: studioPrecheckSchema,
    auth: false,
  }),
  studioCreate: defineEndpoint({
    method: 'POST',
    path: '/v1/api/studio/jobs',
    request: createStudioJobBody,
    response: studioJobViewSchema,
    auth: false,
  }),
} as const;
