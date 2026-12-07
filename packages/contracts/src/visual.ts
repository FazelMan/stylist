import { z } from 'zod';
import { toAsciiDigits } from './common';
import { defineEndpoint, emptyResponse, noBody } from './endpoint';
import { feedbackComment } from './evaluation';
import { searchHitSchema } from './search';
import { publicImageSchema } from './storefront';

// Visual search (phase-2 M2.2, ADR 0021): search with a photo or screenshot, «شبیه این» and
// «همین را ارزان‌تر». No login. The photo lives in shopper-private only until the worker has read
// it (deleted right after), the query row for 24 hours.

export const VISUAL_PHOTO_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const VISUAL_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const VISUAL_PAGE_SIZE = 24;
/** Nearest neighbours read per query; the result pages come from these. */
export const VISUAL_K = 96;

const rialString = z.string().regex(/^\d+$/);
const priceQuery = z
  .string()
  .trim()
  .transform((v) => toAsciiDigits(v))
  .pipe(z.string().regex(/^\d{1,15}$/));
const page = z.coerce
  .number()
  .int()
  .min(1)
  .max(VISUAL_K / VISUAL_PAGE_SIZE)
  .default(1);

export const visualUploadBody = z
  .object({
    contentType: z.enum(VISUAL_PHOTO_CONTENT_TYPES, 'MEDIA_TYPE_UNSUPPORTED'),
    bytes: z.number().int().positive().max(VISUAL_PHOTO_MAX_BYTES, 'VISUAL_PHOTO_TOO_LARGE'),
  })
  .strict();
export type VisualUploadBody = z.infer<typeof visualUploadBody>;

export const visualUploadResponse = z.object({
  id: z.string(),
  uploadUrl: z.string(),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.iso.datetime(),
});
export type VisualUploadResponse = z.infer<typeof visualUploadResponse>;

export const VISUAL_STATUSES = ['UPLOADING', 'QUEUED', 'RUNNING', 'DONE', 'FAILED'] as const;
export type VisualStatus = (typeof VISUAL_STATUSES)[number];

/** A garment found in the photo: box in 0–1 of the image (x0, y0, x1, y1), estimated category. */
export const visualGarmentSchema = z.object({
  index: z.number().int().min(0),
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  /** Estimated by the model: shown as a suggestion the shopper can change, never as certain. */
  category: z.string().nullable(),
  categoryName: z.string().nullable(),
  confidence: z.number().min(0).max(1),
});
export type VisualGarment = z.infer<typeof visualGarmentSchema>;

export const visualSearchSchema = z.object({
  id: z.string(),
  status: z.enum(VISUAL_STATUSES),
  garments: z.array(visualGarmentSchema),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
});
export type VisualSearch = z.infer<typeof visualSearchSchema>;

/** Results of one garment; `category` empty string = no category filter. */
export const visualResultsQuery = z.object({
  garment: z.coerce.number().int().min(0).max(4).default(0),
  category: z
    .string()
    .trim()
    .regex(/^[a-z_.]{0,60}$/)
    .optional(),
  color: z.string().trim().max(40).optional(),
  size: z.string().trim().max(20).optional(),
  min: priceQuery.optional(),
  max: priceQuery.optional(),
  page,
});
export type VisualResultsQuery = z.output<typeof visualResultsQuery>;

export const visualResultsSchema = z.object({
  items: z.array(searchHitSchema),
  /** Category filter applied (the garment's estimate unless the shopper changed it). */
  category: z.string().nullable(),
  categoryName: z.string().nullable(),
  page: z.number().int(),
  hasMore: z.boolean(),
});
export type VisualResults = z.infer<typeof visualResultsSchema>;

export const SIMILAR_MODES = ['similar', 'cheaper'] as const;
export type SimilarMode = (typeof SIMILAR_MODES)[number];

export const similarQuery = z.object({
  mode: z.enum(SIMILAR_MODES).default('similar'),
  page,
});
export type SimilarQuery = z.output<typeof similarQuery>;

export const similarResponseSchema = z.object({
  product: z.object({
    productId: z.string(),
    title: z.string(),
    shopName: z.string(),
    minPriceRial: rialString,
    image: publicImageSchema.nullable(),
  }),
  mode: z.enum(SIMILAR_MODES),
  items: z.array(searchHitSchema),
  page: z.number().int(),
  hasMore: z.boolean(),
});
export type SimilarResponse = z.infer<typeof similarResponseSchema>;

/** Fixed reason codes of visual-search feedback (rule 11); free text only complements them. */
export const VISUAL_FEEDBACK_REASONS = [
  'NOT_SIMILAR',
  'GARMENT_MISSED',
  'CATEGORY_WRONG',
  'COLOR_WRONG',
  'NOT_CHEAPER',
  'OTHER',
] as const;

export const visualFeedbackBody = z
  .object({
    /** The visual search, or the product of a «شبیه این» / «ارزان‌تر» page. */
    searchId: z.string().min(1).max(40).optional(),
    productId: z.string().min(1).max(40).optional(),
    mode: z.enum(['photo', ...SIMILAR_MODES]),
    helpful: z.boolean(),
    reasons: z.array(z.enum(VISUAL_FEEDBACK_REASONS)).max(6).default([]),
    comment: feedbackComment.optional(),
  })
  .strict()
  .refine((b) => (b.mode === 'photo' ? !!b.searchId : !!b.productId), 'FEEDBACK_INVALID');
export type VisualFeedbackBody = z.output<typeof visualFeedbackBody>;

export const visualEndpoints = {
  upload: defineEndpoint({
    method: 'POST',
    path: '/v1/public/visual-search',
    request: visualUploadBody,
    response: visualUploadResponse,
    auth: false,
  }),
  submit: defineEndpoint({
    method: 'POST',
    path: '/v1/public/visual-search/:id/submit',
    request: noBody,
    response: visualSearchSchema,
    auth: false,
  }),
  get: defineEndpoint({
    method: 'GET',
    path: '/v1/public/visual-search/:id',
    request: noBody,
    response: visualSearchSchema,
    auth: false,
  }),
  results: defineEndpoint({
    method: 'GET',
    path: '/v1/public/visual-search/:id/results', // ?garment&category&color&size&min&max&page
    request: noBody,
    response: visualResultsSchema,
    auth: false,
  }),
  similar: defineEndpoint({
    method: 'GET',
    path: '/v1/public/products/:productId/similar', // ?mode=similar|cheaper&page
    request: noBody,
    response: similarResponseSchema,
    auth: false,
  }),
  feedback: defineEndpoint({
    method: 'POST',
    path: '/v1/public/visual-search/feedback',
    request: visualFeedbackBody,
    response: emptyResponse,
    auth: false,
  }),
};
