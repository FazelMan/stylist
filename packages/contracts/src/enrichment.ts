import { z } from 'zod';
import { ATTRIBUTE_KEYS, type AttributeKey } from './catalog';
import { defineEndpoint, noBody } from './endpoint';

// ---------- attribute enrichment (M1.8, docs/03 §6) ----------

/** At most this many main images go to the model (Q168). */
export const ENRICH_MAX_IMAGES = 3;
/** Below this confidence a suggestion is marked «کم‌اطمینان» in the panel (docs/03 §6). */
export const ENRICH_LOW_CONFIDENCE = 0.6;
/** Debounce of the automatic job after a product or main-image change (task 1). */
export const ENRICH_DEBOUNCE_MS = 5 * 60_000;

/**
 * Input of an ENRICH_ATTRIBUTES job. Self-contained: the worker reads no catalog table (Q20).
 * Same shape as EnrichInput in apps/ai-worker/src/ai_worker/ai/enrich.py.
 */
export const enrichInputSchema = z.object({
  productId: z.string().min(1).max(64),
  refs: z
    .array(z.object({ mediaId: z.string().min(1).max(64), role: z.literal('GARMENT') }))
    .min(1)
    .max(ENRICH_MAX_IMAGES),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(4000).nullable(),
  categoryId: z.string().min(1).max(60),
  /** Leaf categories the model may choose from. */
  categories: z
    .array(z.object({ id: z.string().min(1).max(60), name: z.string().min(1).max(60) }))
    .min(1)
    .max(200),
});
export type EnrichInput = z.infer<typeof enrichInputSchema>;

const confidence = z.number().min(0).max(1);

/**
 * What the worker writes to `job.qc.enrichment`, after its own cleaning. Values are checked
 * again per key with `attributeValueSchemas` before anything is stored. There is no numeric size
 * field: AI never fills a measurement (docs/03 §6).
 */
export const enrichResultSchema = z.object({
  category: z
    .object({ value: z.string().min(1).max(60), confidence })
    .nullable()
    .catch(null),
  attributes: z
    .record(z.string(), z.object({ value: z.unknown(), confidence }))
    .catch({})
    .transform(
      (r) =>
        Object.fromEntries(
          Object.entries(r).filter(([k]) => (ATTRIBUTE_KEYS as string[]).includes(k)),
        ) as Partial<Record<AttributeKey, { value: unknown; confidence: number }>>,
    ),
  title: z.string().trim().min(2).max(120).nullable().catch(null),
  description: z.string().trim().min(1).max(4000).nullable().catch(null),
});
export type EnrichResult = z.output<typeof enrichResultSchema>;

/** Outcome of a merchant's decision on an AI value (Q172); stored in Feedback.meta.outcome. */
export const SUGGESTION_OUTCOMES = ['ACCEPTED', 'CORRECTED', 'REJECTED'] as const;
export type SuggestionOutcome = (typeof SUGGESTION_OUTCOMES)[number];

export const SUGGESTION_FIELDS = ['title', 'description', 'category'] as const;
export const suggestionFieldSchema = z.enum(SUGGESTION_FIELDS);
export type SuggestionField = z.infer<typeof suggestionFieldSchema>;

export const productSuggestionsSchema = z.object({
  /** State of the newest enrichment job of the product; null when none was made. */
  status: z.enum(['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED']).nullable(),
  /** Job of the suggestions below (the newest successful one). */
  jobId: z.string().nullable(),
  category: z.object({ id: z.string(), name: z.string(), confidence }).nullable(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  /** Products analysed this Jalali month and the shop's cap (Q169). */
  usage: z.object({ used: z.number().int(), cap: z.number().int() }),
});
export type ProductSuggestions = z.infer<typeof productSuggestionsSchema>;

export const suggestionDecisionBody = z.object({
  jobId: z.string().min(1).max(64),
  field: suggestionFieldSchema,
  accept: z.boolean(),
});
export type SuggestionDecisionBody = z.infer<typeof suggestionDecisionBody>;

const productPath = '/v1/shops/:shopId/products/:productId';

export const enrichmentEndpoints = {
  suggestions: defineEndpoint({
    method: 'GET',
    path: `${productPath}/suggestions`,
    request: noBody,
    response: productSuggestionsSchema,
    auth: true,
  }),
  /** Analyse again now (merchant click): no debounce, same monthly cap. Accepts Idempotency-Key. */
  refresh: defineEndpoint({
    method: 'POST',
    path: `${productPath}/suggestions/refresh`,
    request: noBody,
    response: productSuggestionsSchema,
    auth: true,
  }),
  /** Apply (accept) or dismiss a suggested title, description or category. */
  decide: defineEndpoint({
    method: 'POST',
    path: `${productPath}/suggestions/decision`,
    request: suggestionDecisionBody,
    response: productSuggestionsSchema,
    auth: true,
  }),
} as const;
