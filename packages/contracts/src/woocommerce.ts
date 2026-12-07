import { z } from 'zod';
import { defineEndpoint, emptyResponse, noBody } from './endpoint';
import {
  batchViewSchema,
  garmentPhotoRoleSchema,
  hexColorSchema,
  photoshootSpecBody,
  publishResultSchema,
  shotTypeSchema,
} from './photoshoot';

/*
 * M1.10 WooCommerce integration: the seller's panel, the plugin's signed API and the webhook
 * (docs/phases/phase-1-mvp.md M1.10, Q193–Q199).
 */

export const WOO_CONNECTION_STATUSES = ['PENDING', 'ACTIVE', 'ERROR', 'DISCONNECTED'] as const;

export const syncRunViewSchema = z.object({
  id: z.string(),
  type: z.enum(['FULL', 'PRODUCT']),
  status: z.enum(['QUEUED', 'RUNNING', 'OK', 'FAILED']),
  counts: z.record(z.string(), z.number().int()),
  error: z.string().nullable(),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
});
export type SyncRunView = z.infer<typeof syncRunViewSchema>;

export const wooConnectionViewSchema = z.object({
  connected: z.boolean(),
  id: z.string().nullable(),
  siteUrl: z.string().nullable(),
  status: z.enum(WOO_CONNECTION_STATUSES).nullable(),
  currency: z.string().nullable(),
  pluginVersion: z.string().nullable(),
  lastSyncAt: z.iso.datetime().nullable(),
  lastError: z.string().nullable(),
  healthFailures: z.number().int(),
  mappedCategories: z.number().int(),
  lastRun: syncRunViewSchema.nullable(),
});
export type WooConnectionView = z.infer<typeof wooConnectionViewSchema>;

export const pairingCodeSchema = z.object({
  code: z.string(),
  expiresAt: z.iso.datetime(),
});

export const externalProductsSchema = z.object({
  items: z.array(z.object({ externalId: z.string(), productId: z.string() })),
});

// ---------- plugin API (HMAC signed, Q193) ----------

/** Signature headers of every plugin → platform request (the webhook included). */
export const WOO_HEADERS = {
  connection: 'x-fai-connection',
  timestamp: 'x-fai-timestamp',
  delivery: 'x-fai-delivery',
  signature: 'x-fai-signature',
} as const;

export const WOO_WEBHOOK_TOPICS = [
  'product.created',
  'product.updated',
  'product.deleted',
  'product.restored',
] as const;

export const wooWebhookBody = z
  .object({
    topic: z.enum(WOO_WEBHOOK_TOPICS),
    resourceId: z.string().regex(/^\d{1,20}$/),
    /** date_modified_gmt of the product when the event was raised (ISO, UTC). */
    dateModified: z.iso.datetime({ offset: true }).nullable(),
  })
  .strict();
export type WooWebhookBody = z.infer<typeof wooWebhookBody>;

export const wooWebhookResultSchema = z.object({
  status: z.enum(['PROCESSED', 'DUPLICATE', 'SKIPPED_STALE', 'FAILED']),
});

export const pluginStatusSchema = z.object({
  shop: z.object({ id: z.string(), name: z.string(), slug: z.string() }),
  connection: z.object({
    status: z.enum(WOO_CONNECTION_STATUSES),
    lastSyncAt: z.iso.datetime().nullable(),
    lastError: z.string().nullable(),
    lastRun: syncRunViewSchema.nullable(),
  }),
  balance: z.number().int(),
  costs: z.object({ shot: z.number().int(), pack: z.number().int() }),
  packs: z.array(z.object({ id: z.string(), name: z.string() })),
  shotTypes: z.array(shotTypeSchema),
  panelUrl: z.string(),
  /** Shopper try-on widget (M1.9): the plugin adds the button only when true. */
  tryonEnabled: z.boolean(),
});
export type PluginStatus = z.infer<typeof pluginStatusSchema>;

export const pluginCategoriesSchema = z.object({
  categories: z.array(
    z.object({
      id: z.string(),
      nameFa: z.string(),
      isLeaf: z.boolean(),
      measurementKeys: z.array(z.string()),
    }),
  ),
  maps: z.array(z.object({ wooCategoryId: z.string(), categoryId: z.string() })),
  /** Persian label of each measurement key (plugin fields and size table). */
  measurementLabels: z.record(z.string(), z.string()),
});

export const wooCategoryRef = z.object({
  id: z.string().regex(/^\d{1,20}$/),
  name: z.string().trim().min(1).max(200),
});

export const pluginSuggestBody = z
  .object({ categories: z.array(wooCategoryRef).max(1000) })
  .strict();
export const pluginSuggestionsSchema = z.object({
  suggestions: z.array(z.object({ wooCategoryId: z.string(), categoryId: z.string().nullable() })),
});

export const pluginCategoryMapBody = z
  .object({
    maps: z
      .array(
        z.object({
          wooCategoryId: z.string().regex(/^\d{1,20}$/),
          wooName: z.string().trim().min(1).max(200),
          /** null removes the mapping. */
          categoryId: z.string().min(1).nullable(),
        }),
      )
      .max(1000),
  })
  .strict();

export const pluginPhotoshootBody = z
  .object({
    /** WooCommerce product id. */
    productId: z.string().regex(/^\d{1,20}$/),
    photos: z
      .array(
        z.object({
          role: garmentPhotoRoleSchema,
          attachmentId: z.string().regex(/^\d{1,20}$/),
          colorName: z.string().trim().min(1).max(40).nullable().default(null),
          colorTarget: hexColorSchema.nullable().default(null),
        }),
      )
      .min(1)
      .max(10),
    spec: photoshootSpecBody,
    identityPackId: z.string().min(1),
    shotTypes: z.array(shotTypeSchema).min(1),
  })
  .strict();
export type PluginPhotoshootBody = z.infer<typeof pluginPhotoshootBody>;

export const pluginPhotoshootResultSchema = z.object({
  batchId: z.string(),
  reviewUrl: z.string(),
});

export const pluginPublishBody = z
  .object({
    approve: z.array(z.object({ jobId: z.string(), mediaIds: z.array(z.string()).min(1).max(4) })),
    featuredShot: shotTypeSchema.nullable().default(null),
  })
  .strict();

// ---------- endpoints ----------

const shop = '/v1/shops/:shopId/integrations/woocommerce';
const plugin = '/v1/integrations/woocommerce/plugin';

/**
 * The shopper try-on widget on a WooCommerce product page (M1.9, Q206): which storefront product
 * a Woo product id of a connection is, and the site that may frame the widget.
 */
export const widgetTargetSchema = z.object({
  shopSlug: z.string(),
  productId: z.string(),
  siteOrigin: z.string(),
});
export type WidgetTarget = z.infer<typeof widgetTargetSchema>;

export const wooEndpoints = {
  widgetTarget: defineEndpoint({
    method: 'GET',
    path: '/v1/public/widget/tryon/:connectionId/:wooProductId',
    request: noBody,
    response: widgetTargetSchema,
    auth: false,
  }),
  get: defineEndpoint({
    method: 'GET',
    path: shop,
    request: noBody,
    response: wooConnectionViewSchema,
    auth: true,
  }),
  /** A one-time code the seller types into the plugin (15 minutes, Q193). */
  pairing: defineEndpoint({
    method: 'POST',
    path: `${shop}/pairing`,
    request: noBody,
    response: pairingCodeSchema,
    auth: true,
  }),
  disconnect: defineEndpoint({
    method: 'DELETE',
    path: shop,
    request: noBody,
    response: wooConnectionViewSchema,
    auth: true,
  }),
  sync: defineEndpoint({
    method: 'POST',
    path: `${shop}/sync`,
    request: noBody,
    response: syncRunViewSchema,
    auth: true,
  }),
  syncRuns: defineEndpoint({
    method: 'GET',
    path: `${shop}/sync-runs`,
    request: noBody,
    response: z.array(syncRunViewSchema),
    auth: true,
  }),
  /** WooCommerce product ids → platform ids (bulk action of the plugin). */
  products: defineEndpoint({
    method: 'GET',
    path: `${shop}/products`,
    request: noBody,
    response: externalProductsSchema,
    auth: true,
  }),
  // Plugin API: signed with the shared secret, no user token.
  pluginStatus: defineEndpoint({
    method: 'GET',
    path: `${plugin}/status`,
    request: noBody,
    response: pluginStatusSchema,
    auth: false,
  }),
  pluginCategories: defineEndpoint({
    method: 'GET',
    path: `${plugin}/categories`,
    request: noBody,
    response: pluginCategoriesSchema,
    auth: false,
  }),
  pluginSuggest: defineEndpoint({
    method: 'POST',
    path: `${plugin}/categories/suggest`,
    request: pluginSuggestBody,
    response: pluginSuggestionsSchema,
    auth: false,
  }),
  pluginCategoryMap: defineEndpoint({
    method: 'PUT',
    path: `${plugin}/categories`,
    request: pluginCategoryMapBody,
    response: pluginCategoriesSchema,
    auth: false,
  }),
  pluginSync: defineEndpoint({
    method: 'POST',
    path: `${plugin}/sync`,
    request: noBody,
    response: syncRunViewSchema,
    auth: false,
  }),
  pluginPhotoshoot: defineEndpoint({
    method: 'POST',
    path: `${plugin}/photoshoot`,
    request: pluginPhotoshootBody,
    response: pluginPhotoshootResultSchema,
    auth: false,
  }),
  pluginBatch: defineEndpoint({
    method: 'GET',
    path: `${plugin}/photoshoot/:batchId`,
    request: noBody,
    response: batchViewSchema,
    auth: false,
  }),
  pluginPublish: defineEndpoint({
    method: 'POST',
    path: `${plugin}/photoshoot/:batchId/publish`,
    request: pluginPublishBody,
    response: publishResultSchema,
    auth: false,
  }),
  webhook: defineEndpoint({
    method: 'POST',
    path: '/v1/integrations/woocommerce/webhook',
    request: wooWebhookBody,
    response: wooWebhookResultSchema,
    auth: false,
  }),
  /** WooCommerce posts the new keys here (wc-auth callback_url). */
  callback: defineEndpoint({
    method: 'POST',
    path: '/v1/integrations/woocommerce/callback',
    request: z.object({
      key_id: z.union([z.number(), z.string()]),
      user_id: z.union([z.number(), z.string()]),
      consumer_key: z.string().min(10).max(200),
      consumer_secret: z.string().min(10).max(200),
      key_permissions: z.string(),
    }),
    response: emptyResponse,
    auth: false,
  }),
} as const;
