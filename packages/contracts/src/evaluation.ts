import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

// ---------- feedback (docs/06 §3–4, M1.13, ADR 0017) ----------

/** Fixed reason codes (docs/06 §3); free text only complements them. */
export const FEEDBACK_REASONS = [
  'SHAPE_CHANGED',
  'LENGTH_CHANGED',
  'COLOR_WRONG',
  'FACE_CHANGED',
  'DETAIL_LOST',
  'TEXTURE_SCALE',
  'LOOKS_AI',
  'HANDS_WRONG',
  'IDENTITY_DRIFT',
  'LOW_QUALITY',
  'SLOW',
  // visual search (M2.2)
  'NOT_SIMILAR',
  'GARMENT_MISSED',
  'CATEGORY_WRONG',
  'NOT_CHEAPER',
  // voice search (ADR 0086)
  'WORDS_WRONG',
  'LANGUAGE_WRONG',
  'SPEECH_CUT',
  // «با چی ست کنم؟» (M2.4)
  'COLORS_CLASH',
  'STYLE_MISMATCH',
  'FORMALITY_MISMATCH',
  'NOT_MY_TASTE',
  // the stylist expert (ADR 0061)
  'PIECE_WRONG',
  'PIECE_MISSING',
  'GENDER_WRONG',
  'OCCASION_WRONG',
  'SIZE_WRONG',
  'STYLE_WRONG',
  'OUTFIT_UGLY',
  'OTHER',
] as const;
export const feedbackReason = z.enum(FEEDBACK_REASONS);
export type FeedbackReason = z.infer<typeof feedbackReason>;

export const FEEDBACK_TARGETS = [
  'TRYON_RESULT',
  'STUDIO_RESULT',
  'ATTRIBUTE',
  'SIZE_FIT',
  'STYLIST',
  'NPS',
  'GENERAL',
  'VISUAL_SEARCH',
  'VOICE_SEARCH',
] as const;
export type FeedbackTarget = (typeof FEEDBACK_TARGETS)[number];

/** Free text of a feedback comment: at most 500 characters (docs/06 §3). */
export const feedbackComment = z.string().trim().max(500);

export const npsStatusSchema = z.object({
  /** true when the panel should show the monthly NPS card to this member. */
  due: z.boolean(),
});
export type NpsStatus = z.infer<typeof npsStatusSchema>;

export const npsBody = z.object({
  score: z.number().int().min(0).max(10),
  comment: feedbackComment.optional(),
});
export type NpsBody = z.infer<typeof npsBody>;

export const npsSnoozeBody = z.object({ days: z.literal(7) }).optional();

export const feedbackEndpoints = {
  npsStatus: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/:shopId/feedback/nps',
    request: noBody,
    response: npsStatusSchema,
    auth: true,
  }),
  npsSubmit: defineEndpoint({
    method: 'POST',
    path: '/v1/shops/:shopId/feedback/nps',
    request: npsBody,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
  npsLater: defineEndpoint({
    method: 'POST',
    path: '/v1/shops/:shopId/feedback/nps/later',
    request: noBody,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
} as const;

// ---------- analytics events (docs/06 §6) ----------

const id = z.string().min(1).max(40);
const code = z.string().regex(/^[A-Z0-9_]{1,40}$/);
const none = z.object({}).strict();

/**
 * Allow-list of event names with the schema of their props. Props hold ids, codes and counts
 * only: never a phone, an email, an address, an IP or free text (docs/06 §4).
 */
export const ANALYTICS_EVENTS = {
  'shop.created': none,
  'shop.onboarding_step': z.object({ step: code }).strict(),
  'product.created': z
    .object({ productId: id, categoryId: z.string().max(80).optional() })
    .strict(),
  'product.measurements_completed': z
    .object({ productId: id, categoryId: z.string().max(80).optional() })
    .strict(),
  'woo.connected': none,
  'woo.sync_failed': z.object({ reason: code.optional() }).strict(),
  'credits.purchased': z.object({ credits: z.number().int(), paymentId: id }).strict(),
  'plan.changed': z.object({ from: code.nullable(), to: code }).strict(),
  'studio.job_created': z.object({ jobId: id, jobType: code }).strict(),
  'studio.job_finished': z.object({ jobId: id, status: code }).strict(),
  'studio.approved': z.object({ jobId: id }).strict(),
  'studio.rejected': z.object({ jobId: id, reasons: z.array(feedbackReason).max(12) }).strict(),
  'studio.published': z.object({ jobId: id }).strict(),
  'studio.published_removed': z.object({ jobId: id }).strict(),
  'storefront.shop_view': none,
  'storefront.product_view': z
    .object({ productId: id, arm: z.enum(['ORIGINAL_FIRST', 'AI_FIRST']).optional() })
    .strict(),
  'storefront.size_table_opened': z.object({ productId: id }).strict(),
  /** M2.4: outfits shown under a product, and a click on one of their items. */
  'storefront.outfits_shown': z.object({ productId: id, count: code }).strict(),
  'storefront.outfit_item_clicked': z.object({ productId: id }).strict(),
  /** M2.3: the advisor showed a result; no body measurement, only the confidence code. */
  'storefront.size_advice_shown': z.object({ productId: id, confidence: code }).strict(),
  'order_intent.clicked': z
    .object({
      productId: id.nullable(),
      channel: code,
      arm: z.enum(['ORIGINAL_FIRST', 'AI_FIRST']).optional(),
    })
    .strict(),
  'tryon.opened': z.object({ productId: id }).strict(),
  'tryon.photo_rejected': z.object({ reason: code }).strict(),
  'tryon.started': z.object({ jobId: id }).strict(),
  'tryon.delivered': z.object({ jobId: id }).strict(),
  'tryon.failed': z.object({ jobId: id, errorCode: code.optional() }).strict(),
  'tryon.feedback': z.object({ jobId: id, rating: z.number().int().min(1).max(4) }).strict(),
  'tryon.photo_deleted': none,
  'payment.started': z.object({ paymentId: id, gateway: code }).strict(),
  'payment.succeeded': z.object({ paymentId: id }).strict(),
  'payment.failed': z.object({ paymentId: id, reason: code.optional() }).strict(),
} as const satisfies Record<string, z.ZodType>;

export type AnalyticsEventName = keyof typeof ANALYTICS_EVENTS;
export type AnalyticsProps<N extends AnalyticsEventName> = z.input<(typeof ANALYTICS_EVENTS)[N]>;
export const ANALYTICS_EVENT_NAMES = Object.keys(ANALYTICS_EVENTS) as AnalyticsEventName[];

/**
 * The events a browser may send (docs/06 §6: from the client only view and interaction events;
 * storefront pages are cached, so a view is counted where it is seen). Everything else is
 * recorded by the server where it happens.
 */
export const CLIENT_EVENT_NAMES = [
  'storefront.shop_view',
  'storefront.product_view',
  'storefront.size_table_opened',
  'storefront.size_advice_shown',
  'storefront.outfits_shown',
  'storefront.outfit_item_clicked',
  'tryon.opened',
] as const satisfies readonly AnalyticsEventName[];

export const clientEventSchema = z.object({
  name: z.enum(CLIENT_EVENT_NAMES),
  /** Shop slug of the storefront page; resolved to the shop id by the API. */
  shopSlug: z.string().min(1).max(60),
  props: z.record(z.string(), z.unknown()),
});

export const clientEventsBody = z.object({
  /** Random per browser tab (sessionStorage), no cookie (Q164). */
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  events: z.array(clientEventSchema).min(1).max(20),
});
export type ClientEventsBody = z.infer<typeof clientEventsBody>;

export const analyticsEndpoints = {
  events: defineEndpoint({
    method: 'POST',
    path: '/v1/public/events',
    request: clientEventsBody,
    response: z.undefined(),
    auth: false,
  }),
} as const;

// ---------- quality console (M1.13 task 7) ----------

export const qualityFailuresQuery = z.object({
  reason: z.string().max(40).optional(),
  category: z.string().max(80).optional(),
  adapter: z.string().max(120).optional(),
  promptVersion: z.string().max(120).optional(),
  experimentKey: z.string().max(120).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  cursor: z.string().max(40).optional(),
});
export type QualityFailuresQuery = z.infer<typeof qualityFailuresQuery>;

export const qualityFailureSchema = z.object({
  /** Trace id (one row per failed attempt or rejected result). */
  id: z.string(),
  jobId: z.string(),
  shopId: z.string(),
  jobType: z.string(),
  jobStatus: z.string(),
  adapter: z.string(),
  promptVersion: z.string().nullable(),
  experimentKey: z.string().nullable(),
  category: z.string().nullable(),
  finalVerdict: z.string(),
  fallbackReason: z.string().nullable(),
  /** Feedback reason codes on the job (studio rejection, try-on rating). */
  feedbackReasons: z.array(z.string()),
  rating: z.number().int().nullable(),
  /** False for a shopper try-on (rule 7, Q158). */
  canAddToEval: z.boolean(),
  createdAt: z.string(),
});
export type QualityFailure = z.infer<typeof qualityFailureSchema>;

export const qualityFailuresSchema = z.object({
  items: z.array(qualityFailureSchema),
  nextCursor: z.string().nullable(),
  /** Values seen in the last 90 days, for the filter selects. */
  facets: z.object({
    reasons: z.array(z.string()),
    categories: z.array(z.string()),
    adapters: z.array(z.string()),
    promptVersions: z.array(z.string()),
    experimentKeys: z.array(z.string()),
  }),
});
export type QualityFailures = z.infer<typeof qualityFailuresSchema>;

export const EVAL_CASE_SOURCES = ['GOLDEN', 'FROM_FEEDBACK', 'FROM_REJECT'] as const;

export const addEvalCaseBody = z.object({
  jobId: z.string().min(1).max(40),
  tags: z
    .array(z.string().regex(/^[A-Z0-9_]{2,40}$/))
    .max(12)
    .default([]),
});
export type AddEvalCaseBody = z.infer<typeof addEvalCaseBody>;

export const jobFeedbackSchema = z.object({
  actor: z.string(),
  target: z.string(),
  rating: z.number().int().nullable(),
  reasons: z.array(z.string()),
  comment: z.string().nullable(),
  createdAt: z.string(),
});
export type JobFeedback = z.infer<typeof jobFeedbackSchema>;

export const qualityEndpoints = {
  failures: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/quality/failures',
    request: noBody,
    response: qualityFailuresSchema,
    auth: true,
  }),
  addEvalCase: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/quality/eval-cases',
    request: addEvalCaseBody,
    response: z.object({ id: z.string(), source: z.enum(EVAL_CASE_SOURCES) }),
    auth: true,
  }),
} as const;
