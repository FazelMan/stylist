import { z } from 'zod';
import {
  MEASUREMENT_KEYS,
  ageGroupSchema,
  attributeSchema,
  categorySchema,
  dataSourceSchema,
  genderSchema,
  healthSchema,
  productStatusSchema,
  putAttributesBody,
  rialSchema,
  SIZE_SYSTEMS,
  sizeSchema,
} from './catalog';
import { productSizeChartSchema, sizeChartImportResultSchema } from './size-chart';
import { defineEndpoint, noBody } from './endpoint';
import { csvImportResultSchema } from './csv';

// ---------- products ----------
const titleSchema = z.string().trim().min(2).max(120);
const descriptionSchema = z.string().trim().max(4000).nullable();
const categoryIdSchema = z.string().trim().min(1).max(60);

export const createProductBody = z.object({
  title: titleSchema,
  description: descriptionSchema.default(null),
  categoryId: categoryIdSchema,
  gender: genderSchema,
  ageGroup: ageGroupSchema.default('ADULT'),
  modelHeightCm: z.number().int().min(100).max(220).nullable().default(null),
  modelWearsSize: sizeSchema.nullable().default(null),
});

/** Decision Q71: status changes go through PATCH too (ACTIVE needs a ready product). */
export const updateProductBody = z
  .object({
    title: titleSchema,
    description: descriptionSchema,
    categoryId: categoryIdSchema,
    gender: genderSchema,
    ageGroup: ageGroupSchema,
    modelHeightCm: z.number().int().min(100).max(220).nullable(),
    modelWearsSize: sizeSchema.nullable(),
    status: productStatusSchema,
  })
  .partial();

// ---------- variants (Decision Q68) ----------
export const MAX_VARIANTS = 200;
const colorNameSchema = z.string().trim().min(1).max(30);
const hexSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .transform((v) => v.toUpperCase());

export const variantInputSchema = z.object({
  colorName: colorNameSchema,
  colorHex: hexSchema.nullable().default(null),
  size: sizeSchema,
  sizeSystem: z.enum(SIZE_SYSTEMS).optional(),
  priceRial: rialSchema,
  compareAtRial: rialSchema.nullable().default(null),
  stock: z.number().int().min(0).max(1_000_000).nullable().default(null),
  isAvailable: z.boolean().default(true),
  sku: z.string().trim().min(1).max(64).nullable().default(null),
});
export type VariantInput = z.output<typeof variantInputSchema>;

export const variantKey = (colorName: string, size: string): string =>
  `${colorName.trim().toLowerCase()}\u0000${size}`;

export const putVariantsBody = z.object({
  variants: z
    .array(variantInputSchema)
    .max(MAX_VARIANTS, 'VARIANT_LIMIT')
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((v, i) => {
        const key = variantKey(v.colorName, v.size);
        if (seen.has(key)) {
          ctx.addIssue({ code: 'custom', path: [i, 'size'], message: 'VARIANT_DUPLICATE' });
        }
        seen.add(key);
      });
    }),
});

export const variantSchema = z.object({
  id: z.string(),
  colorName: z.string(),
  colorHex: z.string().nullable(),
  size: z.string(),
  sizeSystem: z.string(),
  /** Rial as a digit string (JSON has no BigInt). */
  priceRial: z.string(),
  compareAtRial: z.string().nullable(),
  stock: z.number().int().nullable(),
  isAvailable: z.boolean(),
  sku: z.string().nullable(),
});
export type VariantView = z.infer<typeof variantSchema>;

// ---------- measurements (task 3, Decision Q64) ----------
export const measurementKeySchema = z.enum(MEASUREMENT_KEYS, 'MEASUREMENT_KEY_INVALID');

export const putMeasurementsBody = z.object({
  /** "Measured with a tape" → MERCHANT_MEASURED; otherwise MERCHANT_DECLARED. */
  measured: z.boolean().default(false),
  values: z
    .array(
      z.object({
        size: sizeSchema,
        key: measurementKeySchema,
        valueCm: z
          .number()
          .positive()
          .max(999)
          .transform((v) => Math.round(v * 10) / 10),
      }),
    )
    .max(MAX_VARIANTS * MEASUREMENT_KEYS.length)
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((m, i) => {
        const key = `${m.size}\u0000${m.key}`;
        if (seen.has(key))
          ctx.addIssue({ code: 'custom', path: [i], message: 'VALIDATION_FAILED' });
        seen.add(key);
      });
    }),
});

export const measurementSchema = z.object({
  size: z.string(),
  key: z.string(),
  valueCm: z.number(),
  source: dataSourceSchema,
  confidence: z.number(),
});
export type MeasurementView = z.infer<typeof measurementSchema>;

// ---------- media ----------
export const MEDIA_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** docs/03 §2: at most 15 MB. */
export const MEDIA_MAX_BYTES = 15 * 1024 * 1024;
export const mediaStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'PUBLISHED']);

export const mediaSchema = z.object({
  id: z.string(),
  productId: z.string().nullable(),
  status: mediaStatusSchema,
  /** PENDING only: true after the upload was confirmed and processing is queued. */
  processing: z.boolean(),
  colorName: z.string().nullable(),
  position: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
  /** REJECTED only: why the worker refused the file (IMAGE_CORRUPT, IMAGE_TOO_SMALL, ...). */
  errorCode: z.string().nullable(),
  /** Short-lived signed URLs (docs/04 §3: 10 minutes); null until processed. */
  urls: z.object({ w400: z.string(), w1200: z.string() }).nullable(),
});
export type MediaView = z.infer<typeof mediaSchema>;

export const uploadUrlBody = z.object({
  contentType: z.enum(MEDIA_CONTENT_TYPES, 'MEDIA_TYPE_UNSUPPORTED'),
  bytes: z.number().int().positive().max(MEDIA_MAX_BYTES, 'MEDIA_TOO_LARGE'),
  productId: z.string().min(1).nullable().default(null),
});

export const uploadUrlResponse = z.object({
  mediaId: z.string(),
  uploadUrl: z.string(),
  method: z.literal('PUT'),
  /** Headers the PUT must carry exactly (they are part of the signature). */
  headers: z.record(z.string(), z.string()),
  expiresAt: z.string(),
});

export const patchMediaBody = z
  .object({
    position: z.number().int().min(0).max(1000),
    colorName: colorNameSchema.nullable(),
    productId: z.string().min(1).nullable(),
  })
  .partial();

// ---------- views ----------
export const productSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  categoryId: z.string(),
  gender: genderSchema,
  ageGroup: ageGroupSchema,
  status: productStatusSchema,
  modelHeightCm: z.number().int().nullable(),
  modelWearsSize: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  variants: z.array(variantSchema),
  /** Only keys of the current category. */
  measurements: z.array(measurementSchema),
  /** Keys kept from a previous category, hidden until the category matches again (M1.3 rule). */
  hiddenMeasurementKeys: z.array(z.string()),
  measurementWarnings: z.array(
    z.object({ key: z.string(), smallerSize: z.string(), largerSize: z.string() }),
  ),
  sizeVerified: z.boolean(),
  /** ADR 0076: the seller's size table as imported; null = no chart yet (the panel warns). */
  sizeChart: productSizeChartSchema.nullable(),
  attributes: z.array(attributeSchema),
  media: z.array(mediaSchema),
  health: healthSchema,
});
export type ProductView = z.infer<typeof productSchema>;

export const productListItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  categoryId: z.string(),
  status: productStatusSchema,
  variantCount: z.number().int(),
  /** Lowest price of an available variant, rial digit string. */
  minPriceRial: z.string().nullable(),
  thumbUrl: z.string().nullable(),
  healthScore: z.number().int(),
  /** ADR 0076: false for a garment the seller has not given a size table yet (panel warning). */
  hasSizeChart: z.boolean(),
  updatedAt: z.string(),
});
export type ProductListItem = z.infer<typeof productListItemSchema>;

export const PRODUCT_SORTS = ['newest', 'oldest', 'title', 'updated'] as const;
export const PRODUCTS_PAGE_SIZE = 20;

/** Query string of the product list (Decision Q74: cursor pagination). */
export const productListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: productStatusSchema.optional(),
  /** A parent category includes its children. */
  categoryId: z.string().trim().max(60).optional(),
  sort: z.enum(PRODUCT_SORTS).default('newest'),
  cursor: z.string().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(PRODUCTS_PAGE_SIZE),
});

const shopPath = '/v1/shops/:shopId';
const productPath = `${shopPath}/products/:productId`;

export const catalogEndpoints = {
  categories: defineEndpoint({
    method: 'GET',
    path: '/v1/categories',
    request: noBody,
    response: z.object({ categories: z.array(categorySchema) }),
    auth: false,
  }),
  list: defineEndpoint({
    method: 'GET',
    path: `${shopPath}/products`,
    request: noBody,
    response: z.object({
      items: z.array(productListItemSchema),
      nextCursor: z.string().nullable(),
    }),
    auth: true,
  }),
  create: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/products`,
    request: createProductBody,
    response: productSchema,
    auth: true,
  }),
  get: defineEndpoint({
    method: 'GET',
    path: productPath,
    request: noBody,
    response: productSchema,
    auth: true,
  }),
  update: defineEndpoint({
    method: 'PATCH',
    path: productPath,
    request: updateProductBody,
    response: productSchema,
    auth: true,
  }),
  /** Soft delete: the product becomes ARCHIVED (docs/02 §4). */
  archive: defineEndpoint({
    method: 'DELETE',
    path: productPath,
    request: noBody,
    response: productSchema,
    auth: true,
  }),
  putVariants: defineEndpoint({
    method: 'PUT',
    path: `${productPath}/variants`,
    request: putVariantsBody,
    response: productSchema,
    auth: true,
  }),
  putMeasurements: defineEndpoint({
    method: 'PUT',
    path: `${productPath}/measurements`,
    request: putMeasurementsBody,
    response: productSchema,
    auth: true,
  }),
  putAttributes: defineEndpoint({
    method: 'PUT',
    path: `${productPath}/attributes`,
    request: putAttributesBody,
    response: productSchema,
    auth: true,
  }),
  /** multipart/form-data with one `file` field (UTF-8 CSV, Decision Q69). */
  importCsv: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/products/import-csv`,
    request: noBody,
    response: csvImportResultSchema,
    auth: true,
  }),
  /** ADR 0076: multipart `file` (.xlsx or .csv); nothing is written. */
  previewSizeCharts: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/products/size-charts/preview`,
    request: noBody,
    response: sizeChartImportResultSchema,
    auth: true,
  }),
  /** The same file again; writes the READY matches. Accepts `Idempotency-Key`. */
  applySizeCharts: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/products/size-charts/apply`,
    request: noBody,
    response: sizeChartImportResultSchema,
    auth: true,
  }),
  uploadUrl: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/media/upload-url`,
    request: uploadUrlBody,
    response: uploadUrlResponse,
    auth: true,
  }),
  completeUpload: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/media/:mediaId/complete`,
    request: noBody,
    response: mediaSchema,
    auth: true,
  }),
  getMedia: defineEndpoint({
    method: 'GET',
    path: `${shopPath}/media/:mediaId`,
    request: noBody,
    response: mediaSchema,
    auth: true,
  }),
  patchMedia: defineEndpoint({
    method: 'PATCH',
    path: `${shopPath}/media/:mediaId`,
    request: patchMediaBody,
    response: mediaSchema,
    auth: true,
  }),
  deleteMedia: defineEndpoint({
    method: 'DELETE',
    path: `${shopPath}/media/:mediaId`,
    request: noBody,
    response: z.undefined(), // 204
    auth: true,
  }),
} as const;

/** Job input of MEDIA_PROCESS (Decision Q60); the worker validates the same shape with Pydantic. */
export const mediaProcessInputSchema = z.object({ mediaId: z.uuid() });
