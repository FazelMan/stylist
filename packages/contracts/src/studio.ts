import { z } from 'zod';
import { garmentKindSchema } from './catalog';
import { defineEndpoint, noBody } from './endpoint';
import { feedbackComment, feedbackReason } from './evaluation';
import {
  type AiJobType,
  garmentExtractStyleSchema,
  headwearSchema,
  jobStatusSchema,
  personaDescriptionSchema,
  qcCheckSummarySchema,
  studioPoseSchema,
  studioSceneSchema,
} from './jobs';
import { MODEL_BODY_SIZES } from './model-fit';

// Simple studio tools (docs/phases/phase-1-mvp.md M1.7 ب).

export const STUDIO_TOOLS = [
  'DRESS',
  'MODEL_CREATE',
  'PRODUCT_SHOT',
  // M2.5 (ADR 0024)
  'GARMENT_EXTRACT',
  'RESTYLE',
  'RACK',
] as const;
export const studioToolSchema = z.enum(STUDIO_TOOLS);
export type StudioTool = z.infer<typeof studioToolSchema>;

export const STUDIO_TOOL_JOB: Record<StudioTool, AiJobType> = {
  DRESS: 'STUDIO_DRESS',
  MODEL_CREATE: 'STUDIO_MODEL_CREATE',
  PRODUCT_SHOT: 'STUDIO_PRODUCT_SHOT',
  GARMENT_EXTRACT: 'STUDIO_GARMENT_EXTRACT',
  RESTYLE: 'STUDIO_RESTYLE',
  RACK: 'STUDIO_RACK',
};
export const STUDIO_JOB_TOOL: Partial<Record<AiJobType, StudioTool>> = {
  STUDIO_DRESS: 'DRESS',
  STUDIO_MODEL_CREATE: 'MODEL_CREATE',
  STUDIO_PRODUCT_SHOT: 'PRODUCT_SHOT',
  STUDIO_GARMENT_EXTRACT: 'GARMENT_EXTRACT',
  STUDIO_RESTYLE: 'RESTYLE',
  STUDIO_RACK: 'RACK',
};
/** Products on one rack image (M2.5). */
export const RACK_MIN = 2;
export const RACK_MAX = 5;

/** Shop personas a shop may keep (phase file M1.7 ب task 3). */
export const SHOP_PERSONA_LIMIT = 20;
/** «جزئیات مهم» and the free text of a new model: 240 characters. */
export const STUDIO_TEXT_MAX = 240;

const id = z.string().min(1).max(64);
const text = z.string().trim().max(STUDIO_TEXT_MAX).nullable().default(null);
/**
 * «فقط تصاویر با حجاب» (owner request 2026-12-08): a woman is shown with her hair covered.
 * null = the shop's default in the brand kit.
 */
const hijabOnly = z.boolean().nullable().default(null);
/** Head covering; null = the brand kit's default (which may be «as in the photo»). */
const headwear = headwearSchema.nullable().default(null);

export const studioBackgroundKindSchema = z.enum(['WHITE', 'GRAY', 'BRAND']);

export const createStudioJobBody = z.discriminatedUnion('tool', [
  z
    .object({
      tool: z.literal('DRESS'),
      /** The catalog product; null for a free garment image (then garmentKind is required). */
      productId: id.nullable().default(null),
      colorName: z.string().trim().min(1).max(40).nullable().default(null),
      /** The garment image; null with a product = its front photo of that colour. */
      mediaId: id.nullable().default(null),
      /** Asked only for a free image (task 2): the product's category decides otherwise. */
      garmentKind: garmentKindSchema.nullable().default(null),
      /** null = the shop's «Persona برند» (M2.5, ADR 0024). */
      personaId: id.nullable().default(null),
      details: text,
      hijabOnly,
      headwear,
      /** The pose library (owner request 2026-12-20, ADR 0078); null = standing naturally. */
      pose: studioPoseSchema.nullable().default(null),
      /**
       * ADR 0079: the product size the model wears; null = «مدل سایز … پوشیده», else the size
       * that suits the model.
       */
      size: z.string().trim().min(1).max(12).nullable().default(null),
      /** ADR 0079: the model's own body size; null = from the model's build (AVERAGE = M). */
      modelSize: z.enum(MODEL_BODY_SIZES).nullable().default(null),
    })
    .strict(),
  z
    .object({
      tool: z.literal('MODEL_CREATE'),
      name: z.string().trim().min(1).max(40),
      description: personaDescriptionSchema,
      text,
      hijabOnly,
      headwear,
    })
    .strict(),
  z
    .object({
      tool: z.literal('PRODUCT_SHOT'),
      productId: id.nullable().default(null),
      colorName: z.string().trim().min(1).max(40).nullable().default(null),
      mediaId: id.nullable().default(null),
      background: studioBackgroundKindSchema,
    })
    .strict(),
  // ---------- M2.5 (ADR 0024) ----------
  z
    .object({
      tool: z.literal('GARMENT_EXTRACT'),
      productId: id.nullable().default(null),
      colorName: z.string().trim().min(1).max(40).nullable().default(null),
      /** An on-model image; null with a product = its front photo of that colour. */
      mediaId: id.nullable().default(null),
      garmentKind: garmentKindSchema.nullable().default(null),
      style: garmentExtractStyleSchema,
    })
    .strict(),
  z
    .object({
      tool: z.literal('RESTYLE'),
      productId: id.nullable().default(null),
      colorName: z.string().trim().min(1).max(40).nullable().default(null),
      /** An approved image of a model wearing the garment (product photo or studio output). */
      mediaId: id,
      pose: studioPoseSchema.nullable().default(null),
      /** A plain background (WHITE, GRAY, BRAND) or a scene. */
      background: z.union([studioBackgroundKindSchema, studioSceneSchema]).nullable().default(null),
      hijabOnly,
      headwear,
    })
    .strict(),
  z
    .object({
      tool: z.literal('RACK'),
      productIds: z
        .array(id)
        .min(RACK_MIN)
        .max(RACK_MAX)
        .refine((ids) => new Set(ids).size === ids.length, { error: 'duplicate product' }),
      background: z.union([studioBackgroundKindSchema, studioSceneSchema]),
    })
    .strict(),
]);
export type CreateStudioJobBody = z.infer<typeof createStudioJobBody>;

/** A problem of the input found before any credit is used (task 1). */
export const STUDIO_ISSUES = [
  'IMAGE_MISSING',
  'IMAGE_NOT_READY',
  'IMAGE_TOO_SMALL',
  'IMAGE_SMALL',
  'PRODUCT_NOT_FOUND',
  'GARMENT_KIND_REQUIRED',
  'PERSONA_NOT_FOUND',
  'PERSONA_NOT_READY',
  'PERSONA_CONSENT_EXPIRED',
  'KIDS_PERSONA_REQUIRED',
  'MEASUREMENTS_MISSING',
  'BRAND_COLOR_MISSING',
  'PERSONA_LIMIT',
  'TOO_MANY_RUNNING',
  'CREDITS_INSUFFICIENT',
  // M2.5
  'NOTHING_TO_CHANGE',
  'BATCH_RUNNING',
  /** No model chosen and the shop has no usable «Persona برند». */
  'BRAND_PERSONA_MISSING',
  /** The pose does not suit the garment (opening a jacket needs outerwear, ADR 0078). */
  'POSE_NOT_FOR_GARMENT',
  /** ADR 0079: the chosen size is not one of the product's sizes. */
  'SIZE_NOT_IN_PRODUCT',
] as const;
export const studioIssueCode = z.enum(STUDIO_ISSUES);
export type StudioIssueCode = z.infer<typeof studioIssueCode>;

export const studioIssueSchema = z.object({
  code: studioIssueCode,
  /** ERROR blocks the job; WARNING only informs (the job may still be made). */
  severity: z.enum(['ERROR', 'WARNING']),
});
export type StudioIssue = z.infer<typeof studioIssueSchema>;

export const studioPrecheckSchema = z.object({
  ok: z.boolean(),
  issues: z.array(studioIssueSchema),
  cost: z.number().int(),
  /** Spendable balance (balance − reserved) of the shop wallet. */
  available: z.number().int(),
});
export type StudioPrecheck = z.infer<typeof studioPrecheckSchema>;

/** Warnings shown on an output (task 7). */
export const STUDIO_WARNINGS = ['NO_REFERENCE_ANGLE'] as const;

export const studioDecisionSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'REGENERATED']);

export const studioJobViewSchema = z.object({
  id: z.string(),
  tool: studioToolSchema,
  status: jobStatusSchema,
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  costCredits: z.number().int(),
  /** Credits given back after a reject (business rule: 50 % on a borderline fidelity fail). */
  refundedCredits: z.number().int(),
  productId: z.string().nullable(),
  productTitle: z.string().nullable(),
  colorName: z.string().nullable(),
  personaId: z.string().nullable(),
  /** The garment (or product) image the job was made from, signed for 10 minutes at most. */
  referenceUrl: z.string().nullable(),
  output: z.object({ mediaId: z.string(), url: z.string(), status: z.string() }).nullable(),
  qc: z.array(qcCheckSummarySchema),
  warnings: z.array(z.enum(STUDIO_WARNINGS)),
  decision: studioDecisionSchema,
  /** ADR 0079: the size the model wears and the model's body size (DRESS with a product). */
  wornSize: z.string().nullable(),
  modelSize: z.enum(MODEL_BODY_SIZES).nullable(),
  /** ADR 0079: the WooCommerce attachment id once the image went to the product gallery there. */
  wooImageId: z.string().nullable(),
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
});
export type StudioJobView = z.infer<typeof studioJobViewSchema>;

export const approveStudioJobBody = z
  .object({
    /** Product whose gallery gets the image (DRESS and PRODUCT_SHOT); ignored for MODEL_CREATE. */
    productId: id.nullable().default(null),
    colorName: z.string().trim().min(1).max(40).nullable().default(null),
  })
  .strict();
export type ApproveStudioJobBody = z.infer<typeof approveStudioJobBody>;

/**
 * ADR 0079: an approved studio image → the product's gallery on the shop's WooCommerce site.
 * Nothing there is removed; `asMain` puts it first (the product's main image).
 */
export const publishStudioToWooBody = z
  .object({
    /** The product whose WooCommerce gallery gets it; null = the job's product. */
    productId: id.nullable().default(null),
    asMain: z.boolean().default(false),
  })
  .strict();
export type PublishStudioToWooBody = z.infer<typeof publishStudioToWooBody>;

export const rejectStudioJobBody = z
  .object({ reason: feedbackReason, comment: feedbackComment.nullable().default(null) })
  .strict();
export type RejectStudioJobBody = z.infer<typeof rejectStudioJobBody>;

/** Regenerate is an implicit signal (docs/06 §3): a coded reason is welcome but not required. */
export const regenerateStudioJobBody = z
  .object({
    reason: feedbackReason.nullable().default(null),
    comment: feedbackComment.nullable().default(null),
  })
  .strict();
export type RegenerateStudioJobBody = z.infer<typeof regenerateStudioJobBody>;

/** Input of a STUDIO_MODEL_CREATE job (self-contained, Q20): one full-length image. */
export const modelCreateJobInputSchema = z
  .object({
    personaId: id,
    description: personaDescriptionSchema,
    text: z.string().max(STUDIO_TEXT_MAX).nullable(),
    /** Head covering (2026-12-08); null = none asked. */
    headwear: headwearSchema.nullable().default(null),
    /** The job this one makes again (bookkeeping, not read by the worker). */
    regenerateOf: id.nullable().default(null),
  })
  .strict();
export type ModelCreateJobInput = z.infer<typeof modelCreateJobInputSchema>;

// ---------- studio batches (M2.5, ADR 0024) ----------

/** Products in one studio batch. */
export const STUDIO_BATCH_MAX = 30;
export const STUDIO_BATCH_TOOLS = ['PRODUCT_SHOT', 'GARMENT_EXTRACT', 'DRESS'] as const;
const batchProducts = z
  .array(id)
  .min(1)
  .max(STUDIO_BATCH_MAX)
  .refine((ids) => new Set(ids).size === ids.length, { error: 'duplicate product' });

export const studioBatchBody = z.discriminatedUnion('tool', [
  z
    .object({
      tool: z.literal('PRODUCT_SHOT'),
      productIds: batchProducts,
      background: studioBackgroundKindSchema,
    })
    .strict(),
  z
    .object({
      tool: z.literal('GARMENT_EXTRACT'),
      productIds: batchProducts,
      style: garmentExtractStyleSchema,
    })
    .strict(),
  z
    .object({
      tool: z.literal('DRESS'),
      productIds: batchProducts,
      /** null = the shop's «Persona برند». */
      personaId: id.nullable().default(null),
      hijabOnly,
      headwear,
    })
    .strict(),
]);
export type StudioBatchBody = z.infer<typeof studioBatchBody>;

export const studioBatchPrecheckSchema = z.object({
  /** True when at least one product can run and nothing blocks the batch itself. */
  ok: z.boolean(),
  /** Batch-wide problems (BATCH_RUNNING, CREDITS_INSUFFICIENT). */
  issues: z.array(studioIssueSchema),
  items: z.array(
    z.object({
      productId: z.string(),
      ok: z.boolean(),
      issues: z.array(studioIssueSchema),
      cost: z.number().int(),
    }),
  ),
  /** Cost of the products that can run. */
  cost: z.number().int(),
  available: z.number().int(),
});
export type StudioBatchPrecheck = z.infer<typeof studioBatchPrecheckSchema>;

export const studioBatchViewSchema = z.object({
  id: z.string(),
  tool: studioToolSchema,
  jobs: z.array(studioJobViewSchema),
  /** Products left out at creation (an input problem). */
  skipped: z.array(z.string()),
  done: z.boolean(),
});
export type StudioBatchView = z.infer<typeof studioBatchViewSchema>;

// ---------- personas (task 3) ----------

/** AWAITING_APPROVAL: a new model's image went to review (NEEDS_REVIEW) and waits for the seller. */
export const PERSONA_STATUSES = [
  'READY',
  'GENERATING',
  'AWAITING_APPROVAL',
  'FAILED',
  'CONSENT_EXPIRED',
] as const;

export const personaViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  gender: z.enum(['FEMALE', 'MALE']),
  heightCm: z.number().int().nullable(),
  source: z.enum(['SYNTHETIC', 'UPLOADED_CONSENTED']),
  /** Platform library (read only) or this shop's own. */
  public: z.boolean(),
  status: z.enum(PERSONA_STATUSES),
  imageUrl: z.string().nullable(),
  description: personaDescriptionSchema.nullable(),
  jobId: z.string().nullable(),
  consentExpiresAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type PersonaView = z.infer<typeof personaViewSchema>;

/** A real model's photo, only with their signed consent form (task 3). */
export const createPersonaBody = z
  .object({
    name: z.string().trim().min(1).max(40),
    gender: z.enum(['FEMALE', 'MALE']),
    heightCm: z.number().int().min(150).max(200),
    mediaId: id,
    consentMediaId: id,
    consentExpiresAt: z.iso.datetime(),
  })
  .strict();
export type CreatePersonaBody = z.infer<typeof createPersonaBody>;

export const patchPersonaBody = z.object({ name: z.string().trim().min(1).max(40) }).strict();

const shop = '/v1/shops/:shopId';

export const studioEndpoints = {
  precheck: defineEndpoint({
    method: 'POST',
    path: `${shop}/studio/precheck`,
    request: createStudioJobBody,
    response: studioPrecheckSchema,
    auth: true,
  }),
  /** Accepts Idempotency-Key. */
  create: defineEndpoint({
    method: 'POST',
    path: `${shop}/studio/jobs`,
    request: createStudioJobBody,
    response: studioJobViewSchema,
    auth: true,
  }),
  list: defineEndpoint({
    method: 'GET',
    path: `${shop}/studio/jobs`,
    request: noBody,
    response: z.array(studioJobViewSchema),
    auth: true,
  }),
  get: defineEndpoint({
    method: 'GET',
    path: `${shop}/studio/jobs/:jobId`,
    request: noBody,
    response: studioJobViewSchema,
    auth: true,
  }),
  approve: defineEndpoint({
    method: 'POST',
    path: `${shop}/studio/jobs/:jobId/approve`,
    request: approveStudioJobBody,
    response: studioJobViewSchema,
    auth: true,
  }),
  /** ADR 0079: accepts Idempotency-Key; a repeat after success changes nothing. */
  publishWoo: defineEndpoint({
    method: 'POST',
    path: `${shop}/studio/jobs/:jobId/publish-woo`,
    request: publishStudioToWooBody,
    response: studioJobViewSchema,
    auth: true,
  }),
  reject: defineEndpoint({
    method: 'POST',
    path: `${shop}/studio/jobs/:jobId/reject`,
    request: rejectStudioJobBody,
    response: studioJobViewSchema,
    auth: true,
  }),
  /** A new job with the same input (normal cost); accepts Idempotency-Key. */
  regenerate: defineEndpoint({
    method: 'POST',
    path: `${shop}/studio/jobs/:jobId/regenerate`,
    request: regenerateStudioJobBody,
    response: studioJobViewSchema,
    auth: true,
  }),
  // M2.5: a tool over a collection with one confirmation and a group approval (ADR 0024).
  batchPrecheck: defineEndpoint({
    method: 'POST',
    path: `${shop}/studio/batches/precheck`,
    request: studioBatchBody,
    response: studioBatchPrecheckSchema,
    auth: true,
  }),
  /** Accepts Idempotency-Key. */
  batchCreate: defineEndpoint({
    method: 'POST',
    path: `${shop}/studio/batches`,
    request: studioBatchBody,
    response: studioBatchViewSchema,
    auth: true,
  }),
  batchGet: defineEndpoint({
    method: 'GET',
    path: `${shop}/studio/batches/:batchId`,
    request: noBody,
    response: studioBatchViewSchema,
    auth: true,
  }),
  /** Approves every SUCCEEDED job of the batch; NEEDS_REVIEW jobs stay for one-by-one review. */
  batchApproveAll: defineEndpoint({
    method: 'POST',
    path: `${shop}/studio/batches/:batchId/approve-all`,
    request: z.object({}).strict(),
    response: studioBatchViewSchema,
    auth: true,
  }),
  personaList: defineEndpoint({
    method: 'GET',
    path: `${shop}/personas`,
    request: noBody,
    response: z.array(personaViewSchema),
    auth: true,
  }),
  personaCreate: defineEndpoint({
    method: 'POST',
    path: `${shop}/personas`,
    request: createPersonaBody,
    response: personaViewSchema,
    auth: true,
  }),
  personaPatch: defineEndpoint({
    method: 'PATCH',
    path: `${shop}/personas/:personaId`,
    request: patchPersonaBody,
    response: personaViewSchema,
    auth: true,
  }),
  personaDelete: defineEndpoint({
    method: 'DELETE',
    path: `${shop}/personas/:personaId`,
    request: noBody,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
} as const;
