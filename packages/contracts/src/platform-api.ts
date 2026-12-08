import { z } from 'zod';
import { type Endpoint, defineEndpoint, noBody } from './endpoint';
import { API_KEY_MODES, API_SCOPES, type ApiScope } from './integrations';
import { jobViewSchema } from './jobs';
import { searchQuerySchema, searchResponseSchema } from './search';
import { sizeProfileSchema } from './sizing';
import { createStudioJobBody, studioJobViewSchema } from './studio';
import { stylistRequestBody, stylistResponseSchema } from './stylist';
import {
  TRYON_PHOTO_CONTENT_TYPES,
  TRYON_PHOTO_MAX_BYTES,
  shopperPhotoViewSchema,
  tryonJobViewSchema,
  tryonUploadResponse,
} from './tryon';

// The public, versioned platform API (phase-3 M3.5, ADR 0033): `Authorization: Bearer sk_live_…`
// or `sk_test_…` (the sandbox). One key = one shop; every product goes through the same services
// and rules as the panel and the storefront.

export const PLATFORM_API_VERSION = '2.0.0';
export const API_PRODUCTS = ['STUDIO', 'TRYON', 'SIZE', 'SEARCH', 'STYLIST', 'CATALOG'] as const;
export type ApiProduct = (typeof API_PRODUCTS)[number];

const id = z.string().min(1).max(64);
/**
 * The integrator's own id of its end user (no phone, no name): it keeps one user's try-on photos
 * and results apart from another's. Hashed with the key before use.
 */
const endUserRef = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_.:-]+$/);

export const v2MeSchema = z.object({
  shopId: z.string(),
  name: z.string(),
  scopes: z.array(z.enum(API_SCOPES)),
  mode: z.enum(API_KEY_MODES),
  apiVersion: z.string(),
});

// ---------- try-on ----------
export const v2TryonPhotoBody = z
  .object({
    endUserRef,
    contentType: z.enum(TRYON_PHOTO_CONTENT_TYPES, 'MEDIA_TYPE_UNSUPPORTED'),
    bytes: z.number().int().positive().max(TRYON_PHOTO_MAX_BYTES, 'MEDIA_TOO_LARGE'),
    /**
     * The end user agreed, on the integrator's site, to the same try-on consent text (docs/04
     * §2): an adult, their own photo, kept 30 days at most. Without it nothing is accepted.
     */
    consent: z.literal(true),
  })
  .strict();
export const v2TryonRefBody = z.object({ endUserRef }).strict();
export const v2TryonJobBody = z
  .object({
    endUserRef,
    productId: id,
    photoId: id,
    colorName: z.string().trim().min(1).max(40).nullable().default(null),
    size: z.string().trim().min(1).max(12).nullable().default(null),
    heightCm: z.number().int().min(140).max(210).nullable().default(null),
  })
  .strict();

// ---------- size ----------
export const v2SizeBody = z
  .object({
    productId: id,
    /** Body or garment measurements of the end user: used for this answer only, never stored. */
    profile: sizeProfileSchema,
  })
  .strict();
export const v2SizeResponse = z.object({
  ok: z.boolean(),
  size: z.string().nullable(),
  second: z.string().nullable(),
  confidence: z.string().nullable(),
  reasons: z.array(z.string()),
  /** Why there is no advice (ok=false), e.g. NO_MEASUREMENTS. */
  reason: z.string().nullable(),
});
export type V2SizeResponse = z.infer<typeof v2SizeResponse>;

// ---------- search and stylist (Embedded) ----------
/**
 * SHOP (default): only the key's own shop, for a brand that embeds its catalog (White Label).
 * ALL: the public cross-shop search, public products only.
 */
export const API_SEARCH_SCOPES = ['SHOP', 'ALL'] as const;
const searchScope = z.enum(API_SEARCH_SCOPES).default('SHOP');
export const v2SearchQuery = searchQuerySchema.extend({ scope: searchScope });
export const v2StylistBody = stylistRequestBody.extend({ scope: searchScope }).strict();

// ---------- usage-based billing ----------
export const API_USAGE_DAYS_MAX = 92;
export const apiUsageQuery = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
});
export const apiUsageSchema = z.object({
  from: z.string(),
  to: z.string(),
  rows: z.array(
    z.object({
      product: z.enum(API_PRODUCTS),
      mode: z.enum(API_KEY_MODES),
      calls: z.number().int(),
      /** Rial, BigInt as a string (rule 4); the sandbox is never billed. */
      amountRial: z.string(),
    }),
  ),
  totalRial: z.string(),
  /** Price per 1000 calls in rial; AI work (studio, try-on) is paid in credits instead. */
  pricesPer1000Rial: z.record(z.string(), z.string()),
});
export type ApiUsage = z.infer<typeof apiUsageSchema>;

/** [پیکربندی] Rial per 1000 calls; studio and try-on jobs are paid in credits (rule 5). */
export const apiPricesSchema = z.partialRecord(
  z.enum(API_PRODUCTS),
  z.string().regex(/^\d{1,12}$/),
);
export const DEFAULT_API_PRICES: Record<ApiProduct, string> = {
  STUDIO: '0',
  TRYON: '0',
  SIZE: '200000',
  SEARCH: '100000',
  STYLIST: '500000',
  CATALOG: '0',
};

/** Rial owed for `calls` calls at `per1000` rial per 1000 (rounded up to a whole rial). */
export function usageAmountRial(calls: number, per1000: bigint): bigint {
  if (calls <= 0 || per1000 <= 0n) return 0n;
  return (BigInt(calls) * per1000 + 999n) / 1000n;
}

// ---------- sandbox ----------
/** The fixed, deterministic id of every sandbox job (nothing is queued or charged). */
export const SANDBOX_JOB_ID = 'sandbox_job';

// ---------- endpoints ----------
const v2 = '/v2';
export const platformApiEndpoints = {
  me: defineEndpoint({
    method: 'GET',
    path: `${v2}/me`,
    request: noBody,
    response: v2MeSchema,
    auth: false,
  }),
  studioCreate: defineEndpoint({
    method: 'POST',
    path: `${v2}/studio/jobs`,
    request: createStudioJobBody,
    response: studioJobViewSchema,
    auth: false,
  }),
  job: defineEndpoint({
    method: 'GET',
    path: `${v2}/jobs/:jobId`,
    request: noBody,
    response: jobViewSchema,
    auth: false,
  }),
  tryonPhoto: defineEndpoint({
    method: 'POST',
    path: `${v2}/tryon/photos`,
    request: v2TryonPhotoBody,
    response: tryonUploadResponse,
    auth: false,
  }),
  tryonPhotoCheck: defineEndpoint({
    method: 'POST',
    path: `${v2}/tryon/photos/:photoId/check`,
    request: v2TryonRefBody,
    response: shopperPhotoViewSchema,
    auth: false,
  }),
  tryonPhotoDelete: defineEndpoint({
    method: 'POST',
    path: `${v2}/tryon/photos/:photoId/delete`,
    request: v2TryonRefBody,
    response: z.object({ deleted: z.literal(true) }),
    auth: false,
  }),
  tryonCreate: defineEndpoint({
    method: 'POST',
    path: `${v2}/tryon/jobs`,
    request: v2TryonJobBody,
    response: tryonJobViewSchema,
    auth: false,
  }),
  tryonJob: defineEndpoint({
    method: 'POST',
    path: `${v2}/tryon/jobs/:jobId`,
    request: v2TryonRefBody,
    response: tryonJobViewSchema,
    auth: false,
  }),
  size: defineEndpoint({
    method: 'POST',
    path: `${v2}/size/advice`,
    request: v2SizeBody,
    response: v2SizeResponse,
    auth: false,
  }),
  search: defineEndpoint({
    method: 'GET',
    path: `${v2}/search`,
    request: noBody,
    response: searchResponseSchema,
    auth: false,
  }),
  stylist: defineEndpoint({
    method: 'POST',
    path: `${v2}/stylist`,
    request: v2StylistBody,
    response: stylistResponseSchema,
    auth: false,
  }),
  usage: defineEndpoint({
    method: 'GET',
    path: `${v2}/usage`,
    request: noBody,
    response: apiUsageSchema,
    auth: false,
  }),
} as const;

/** The panel's view of the same report (members of the shop, VIEWER and up). */
export const apiUsagePanelEndpoint = defineEndpoint({
  method: 'GET',
  path: '/v1/shops/:shopId/api-keys/usage',
  request: noBody,
  response: apiUsageSchema,
  auth: true,
});

/** Which product each /v2 endpoint meters as (CATALOG: free bookkeeping calls). */
export const V2_PRODUCT_OF: Record<keyof typeof platformApiEndpoints, ApiProduct> = {
  me: 'CATALOG',
  studioCreate: 'STUDIO',
  job: 'STUDIO',
  tryonPhoto: 'TRYON',
  tryonPhotoCheck: 'TRYON',
  tryonPhotoDelete: 'TRYON',
  tryonCreate: 'TRYON',
  tryonJob: 'TRYON',
  size: 'SIZE',
  search: 'SEARCH',
  stylist: 'STYLIST',
  usage: 'CATALOG',
};

/** The key scope each /v2 endpoint needs (null: any valid key). */
export const V2_SCOPE_OF: Record<keyof typeof platformApiEndpoints, ApiScope | null> = {
  me: null,
  studioCreate: 'studio:write',
  job: 'jobs:read',
  tryonPhoto: 'tryon:write',
  tryonPhotoCheck: 'tryon:write',
  tryonPhotoDelete: 'tryon:write',
  tryonCreate: 'tryon:write',
  tryonJob: 'tryon:write',
  size: 'size:read',
  search: 'search:read',
  stylist: 'stylist:read',
  usage: null,
};
/** Query strings of the GET endpoints that take one. */
export const V2_QUERY_OF: Partial<Record<keyof typeof platformApiEndpoints, z.ZodObject>> = {
  search: v2SearchQuery,
  usage: apiUsageQuery,
};
/** Endpoints that create AI work: an `Idempotency-Key` header is required. */
export const V2_IDEMPOTENT: readonly (keyof typeof platformApiEndpoints)[] = [
  'studioCreate',
  'tryonCreate',
];

// ---------- OpenAPI ----------
type JsonSchema = Record<string, unknown>;
const toSchema = (s: z.ZodType, io: 'input' | 'output'): JsonSchema | null => {
  if (s === noBody) return null;
  try {
    return z.toJSONSchema(s, { io, unrepresentable: 'any', target: 'openapi-3.0' });
  } catch {
    return {};
  }
};

/** OpenAPI 3 document of the /v2 API, built from the same Zod schemas the server validates with. */
export function buildOpenApi(
  serverUrl: string,
  endpoints: Record<string, Endpoint> = platformApiEndpoints,
): JsonSchema {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [name, ep] of Object.entries(endpoints)) {
    const path = ep.path.replace(/:([A-Za-z]+)/g, '{$1}');
    const params: { name: string; in: string; required: boolean; schema: JsonSchema }[] = [
      ...ep.path.matchAll(/:([A-Za-z]+)/g),
    ].map((m) => ({
      name: m[1] ?? '',
      in: 'path',
      required: true,
      schema: { type: 'string' },
    }));
    const op = name as keyof typeof platformApiEndpoints;
    const query = V2_QUERY_OF[op];
    if (query) {
      const doc = toSchema(query, 'input') ?? {};
      const props = (doc.properties ?? {}) as Record<string, JsonSchema>;
      const required = new Set((doc.required as string[] | undefined) ?? []);
      for (const [q, schema] of Object.entries(props)) {
        params.push({ name: q, in: 'query', required: required.has(q), schema });
      }
    }
    if (V2_IDEMPOTENT.includes(op)) {
      params.push({
        name: 'Idempotency-Key',
        in: 'header',
        required: true,
        schema: { type: 'string' },
      });
    }
    const body = toSchema(ep.request, 'input');
    const response = toSchema(ep.response, 'output');
    paths[path] = {
      ...paths[path],
      [ep.method.toLowerCase()]: {
        operationId: name,
        ...(V2_SCOPE_OF[op] ? { 'x-required-scope': V2_SCOPE_OF[op] } : {}),
        security: [{ apiKey: [] }],
        ...(params.length > 0 ? { parameters: params } : {}),
        ...(body
          ? { requestBody: { required: true, content: { 'application/json': { schema: body } } } }
          : {}),
        responses: {
          '200': {
            description: 'OK',
            content: response ? { 'application/json': { schema: response } } : undefined,
          },
          default: {
            description: 'Error: { error: { code, message } } with a fixed code',
          },
        },
      },
    };
  }
  return {
    openapi: '3.0.3',
    info: { title: 'Stylist platform API', version: PLATFORM_API_VERSION },
    servers: [{ url: serverUrl }],
    components: {
      securitySchemes: {
        apiKey: { type: 'http', scheme: 'bearer', bearerFormat: 'sk_live_ | sk_test_' },
      },
    },
    paths,
  };
}
