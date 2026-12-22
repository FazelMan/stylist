import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';
import { ATTRIBUTE_ENUMS, garmentKindSchema } from './catalog';
import { EASE_LABELS, MODEL_BODY_SIZES } from './model-fit';
import { BODY_KEYS } from './sizing';

// ---------- job types and statuses (docs/02, Job) ----------

/** AI job types (docs/02 JobType without MEDIA_PROCESS, which is not an AI job: Decision Q60). */
export const AI_JOB_TYPES = [
  'STUDIO_DRESS',
  'STUDIO_PRODUCT_SHOT',
  'STUDIO_MODEL_CREATE',
  'CONSUMER_TRYON',
  'ENRICH_ATTRIBUTES',
  'PHOTOSHOOT_SHOT',
  'IDENTITY_PACK_CREATE',
  // M2.5 (ADR 0024)
  'STUDIO_GARMENT_EXTRACT',
  'STUDIO_RESTYLE',
  'STUDIO_RACK',
] as const;
export const aiJobTypeSchema = z.enum(AI_JOB_TYPES);
export type AiJobType = z.infer<typeof aiJobTypeSchema>;

export const JOB_STATUSES = [
  'QUEUED',
  'RUNNING',
  'NEEDS_REVIEW',
  'SUCCEEDED',
  'FAILED',
  'CANCELED',
] as const;
export const jobStatusSchema = z.enum(JOB_STATUSES);
export type JobStatus = z.infer<typeof jobStatusSchema>;
export const FINAL_JOB_STATUSES: readonly JobStatus[] = [
  'NEEDS_REVIEW',
  'SUCCEEDED',
  'FAILED',
  'CANCELED',
];

/**
 * errorCode values a job can finish with (M1.5 errors + WORKER_LOST, Decision Q95, and
 * JOB_INPUT_INVALID for a reference image that no longer exists; MODEL_SUBSTITUTED: the provider
 * answered with another model than the one asked for, ADR 0084). Persian
 * messages live in fa.json `jobErrors`.
 */
export const JOB_ERROR_CODES = [
  'INPUT_QUALITY_LOW',
  'PROVIDER_TIMEOUT',
  'PROVIDER_ERROR',
  'MODEL_SUBSTITUTED',
  'CONTENT_REFUSED',
  'QC_FAILED',
  'CONTENT_BLOCKED',
  'WORKER_LOST',
  'JOB_INPUT_INVALID',
] as const;
export const jobErrorCodeSchema = z.enum(JOB_ERROR_CODES);
export type JobErrorCode = z.infer<typeof jobErrorCodeSchema>;

// ---------- AI job input (shared by every AI job type; M1.7 and M1.9 extend it) ----------

/**
 * Role of a reference image. Order in `refs` is fixed (docs/03 §3.1): the person or persona
 * first, then the garment, then detail close-ups.
 */
export const refRoleSchema = z.enum(['PERSON', 'PERSONA', 'GARMENT', 'DETAIL']);
export type RefRole = z.infer<typeof refRoleSchema>;
const REF_ORDER: Record<RefRole, number> = { PERSON: 0, PERSONA: 0, GARMENT: 1, DETAIL: 2 };

export const structuredInputSchema = z.object({
  category: z.string().trim().min(1).max(60),
  // Per-layer catalog facts, never free-form instructions from the shopper.
  garmentDetails: z
    .object({
      neckline: z.enum(ATTRIBUTE_ENUMS.neckline).optional(),
      sleeve_type: z.enum(ATTRIBUTE_ENUMS.sleeve_type).optional(),
      pattern: z.enum(ATTRIBUTE_ENUMS.pattern).optional(),
      pockets: z.enum(ATTRIBUTE_ENUMS.pockets).optional(),
      closure: z.enum(ATTRIBUTE_ENUMS.closure).optional(),
    })
    .strict()
    .optional(),
  lengthClass: z.string().trim().max(40).nullable().default(null),
  fit: z.string().trim().max(40).nullable().default(null),
  legShape: z.string().trim().max(40).nullable().default(null),
  lengthCm: z.number().positive().max(300).nullable().default(null),
  modelHeightCm: z.number().int().min(50).max(230).nullable().default(null),
  /** M3.2 (ADR 0030): garment kind and inseam, for the geometry plan of a try-on. */
  garmentKind: garmentKindSchema.nullable().default(null),
  inseamCm: z.number().positive().max(200).nullable().default(null),
  sleeveCm: z.number().positive().max(200).nullable().default(null),
  /** Flat width of the leg opening (cm). */
  legOpeningCm: z.number().positive().max(100).nullable().default(null),
  /**
   * ADR 0079 (studio DRESS): the size the model wears, the model's own body size and how that
   * size sits on the body (ease = garment − body circumference, cm). Estimates from standard
   * body tables; the worker turns them into the fit sentence.
   */
  wornFit: z
    .object({
      size: z.string().trim().min(1).max(12),
      modelSize: z.enum(MODEL_BODY_SIZES),
      /** Size steps from the size that suits the model: +1 = one size larger. */
      step: z.number().int().min(-10).max(10).nullable(),
      ease: z
        .array(
          z
            .object({
              key: z.enum(BODY_KEYS),
              label: z.enum(EASE_LABELS),
              diffCm: z.number().int().min(-100).max(200),
            })
            .strict(),
        )
        .max(3),
    })
    .strict()
    .nullable()
    .default(null),
});

/** Structured description of a synthetic model (docs/08 §1.2, M1.7 ب «ساخت مدل اختصاصی»). */
export const personaDescriptionSchema = z
  .object({
    gender: z.enum(['FEMALE', 'MALE']),
    ageBand: z.enum(['18_25', '26_35', '36_45', '46_60']),
    heightCm: z.number().int().min(150).max(200),
    bodyShape: z.enum(['SLIM', 'AVERAGE', 'ATHLETIC', 'CURVY', 'PLUS']),
    skinTone: z.enum(['LIGHT', 'MEDIUM', 'OLIVE', 'TAN', 'DARK']),
    // LOOSE_SHAWL: «شال رها», the front hair visible under a light shawl (2026-12-20).
    // BANDANA: «بندانا», a headscarf tied at the nape, the default of a new woman model
    // (owner request 2026-12-20, the brand's own catalogue style). The order is the form's order.
    hair: z.enum([
      'BANDANA',
      'COVERED',
      'LOOSE_SHAWL',
      'LONG_WAVY',
      'LONG_STRAIGHT',
      'SHOULDER',
      'SHORT',
    ]),
  })
  .strict();
export type PersonaDescription = z.infer<typeof personaDescriptionSchema>;

/**
 * Head covering of a person in a studio image (owner request 2026-12-08). The first four cover
 * the hair fully («فقط تصاویر با حجاب»); the rest are partial coverings and accessories.
 */
export const HEADWEAR = [
  'SCARF',
  'SHAWL',
  'SPORTS_HIJAB',
  'TURBAN',
  // «شال رها» (owner request 2026-12-20): a light shawl over the head, the front hair showing.
  // Partial: not a full cover, so «فقط تصاویر با حجاب» replaces it with a headscarf.
  'LOOSE_SHAWL',
  // «بندانا» (owner request 2026-12-20): a headscarf over the crown tied in a knot at the nape,
  // the neck visible. Partial too: «فقط تصاویر با حجاب» replaces it with a headscarf.
  'BANDANA',
  'HEADBAND',
  'HAIRBAND',
  'CAP',
  'BEANIE',
  'BUCKET_HAT',
] as const;
export const headwearSchema = z.enum(HEADWEAR);
export type Headwear = z.infer<typeof headwearSchema>;
export const FULL_COVER_HEADWEAR: readonly Headwear[] = [
  'SCARF',
  'SHAWL',
  'SPORTS_HIJAB',
  'TURBAN',
];

/** Hair codes that mean a covered or partly covered head (the persona library filters). */
export const HEAD_COVER_HAIR = ['BANDANA', 'COVERED', 'LOOSE_SHAWL'] as const;

/** The look a new model gets by default (owner request 2026-12-20): a bandana for a woman. */
export function defaultModelHair(gender: 'FEMALE' | 'MALE'): PersonaDescription['hair'] {
  return gender === 'FEMALE' ? 'BANDANA' : 'SHORT';
}

/**
 * The headwear a job uses: the choice (null = as in the model's photo), forced to a full cover
 * (a headscarf by default) when only hijab images are allowed.
 */
export function effectiveHeadwear(choice: Headwear | null, hijabOnly: boolean): Headwear | null {
  if (!hijabOnly) return choice;
  return choice !== null && FULL_COVER_HEADWEAR.includes(choice) ? choice : 'SCARF';
}

/** Background of a product shot (M1.7 ب «عکس استودیویی محصول»). */
export const studioBackgroundSchema = z
  .object({
    kind: z.enum(['WHITE', 'GRAY', 'BRAND']),
    hex: z.string().regex(/^#[0-9A-F]{6}$/),
  })
  .strict();
export type StudioBackground = z.infer<typeof studioBackgroundSchema>;

/**
 * The pose library (M2.5 RESTYLE; DRESS since the owner's request of 2026-12-20, ADR 0078):
 * standing and walking poses only, the garment never hidden or reshaped (docs/08). Ideas from
 * the owner's reference catalogues; each code has a sample photo in apps/web/public/poses.
 */
export const STUDIO_POSES = [
  // Basic angles.
  'FRONT',
  'THREE_QUARTER',
  'SIDE',
  'BACK',
  'OVER_SHOULDER',
  // Movement.
  'WALKING',
  'WALKING_SIDE',
  'MID_TURN',
  // Hands.
  'HAND_ON_HIP',
  'HANDS_ON_HIPS',
  'ONE_HAND_POCKET',
  'HANDS_IN_POCKETS',
  'THUMBS_IN_POCKETS',
  'HAND_TO_COLLAR',
  'HAND_NEAR_FACE',
  'ADJUST_CUFF',
  'HANDS_CLASPED',
  'OPEN_JACKET',
  // Stance.
  'CROSSED_ANKLES',
  'WIDE_STANCE',
  'LEAN_WALL',
  'KNEE_BENT',
  // Mood.
  'LAUGHING',
  'LOOK_AWAY',
  'HALF_BODY_SMILE',
] as const;
export const studioPoseSchema = z.enum(STUDIO_POSES);
export type StudioPose = z.infer<typeof studioPoseSchema>;
export const POSE_GROUPS = {
  BASIC: ['FRONT', 'THREE_QUARTER', 'SIDE', 'BACK', 'OVER_SHOULDER'],
  MOVE: ['WALKING', 'WALKING_SIDE', 'MID_TURN'],
  HANDS: [
    'HAND_ON_HIP',
    'HANDS_ON_HIPS',
    'ONE_HAND_POCKET',
    'HANDS_IN_POCKETS',
    'THUMBS_IN_POCKETS',
    'HAND_TO_COLLAR',
    'HAND_NEAR_FACE',
    'ADJUST_CUFF',
    'HANDS_CLASPED',
    'OPEN_JACKET',
  ],
  STANCE: ['CROSSED_ANKLES', 'WIDE_STANCE', 'LEAN_WALL', 'KNEE_BENT'],
  MOOD: ['LAUGHING', 'LOOK_AWAY', 'HALF_BODY_SMILE'],
} as const satisfies Record<string, readonly StudioPose[]>;
export type PoseGroup = keyof typeof POSE_GROUPS;

/**
 * The poses that suit a garment kind (null = unknown, all but the kind-bound ones): opening a
 * jacket needs outerwear, a half-body crop would cut off trousers or a skirt.
 */
export function posesFor(kind: string | null): StudioPose[] {
  return STUDIO_POSES.filter((p) => {
    if (p === 'OPEN_JACKET') return kind === 'OUTERWEAR';
    if (p === 'HALF_BODY_SMILE') return kind === 'TOP' || kind === 'OUTERWEAR';
    return true;
  });
}
/** Scene backgrounds by code, never free text (M2.5 RESTYLE and RACK). */
export const STUDIO_SCENES = ['STREET', 'CAFE', 'NATURE', 'LOFT', 'BOUTIQUE'] as const;
export const studioSceneSchema = z.enum(STUDIO_SCENES);
export type StudioScene = z.infer<typeof studioSceneSchema>;
export const GARMENT_EXTRACT_STYLES = ['GHOST', 'FLAT'] as const;
export const garmentExtractStyleSchema = z.enum(GARMENT_EXTRACT_STYLES);
export type GarmentExtractStyle = z.infer<typeof garmentExtractStyleSchema>;

/** What the M2.5 tools change; codes only (the worker turns them into prompt words). */
export const studioEditSchema = z
  .object({
    pose: studioPoseSchema.nullable().default(null),
    scene: studioSceneSchema.nullable().default(null),
    extractStyle: garmentExtractStyleSchema.nullable().default(null),
  })
  .strict();
export type StudioEdit = z.infer<typeof studioEditSchema>;

/** What the studio needs back from a job of its simple tools (M1.7 ب); the worker ignores it. */
export const studioJobMetaSchema = z
  .object({
    productId: z.string().max(64).nullable(),
    colorName: z.string().max(40).nullable(),
    personaId: z.string().max(64).nullable(),
    /** The garment image is not a front photo, so the output angle has no reference (task 7). */
    noReferenceAngle: z.boolean(),
    /** The job this one makes again (implicit negative signal, docs/06 §3). */
    regenerateOf: z.string().max(64).nullable(),
    /** M2.5: the studio batch this job belongs to (ADR 0024). */
    batchId: z.string().max(64).nullable().default(null),
    /** M2.5 RACK: every product on the rack (productId is the first). */
    productIds: z.array(z.string().max(64)).max(5).default([]),
  })
  .strict();
export type StudioJobMeta = z.infer<typeof studioJobMetaSchema>;

/**
 * M3.4 (ADR 0032): the layers of a layered try-on, lowest first. A piece on a higher layer is worn
 * over the pieces below it (docs/phases M3.4 item 1: undershirt, shirt, coat).
 */
export const TRYON_LAYERS = ['BOTTOM', 'INNER', 'TOP', 'OUTER'] as const;
export const tryonLayerSchema = z.enum(TRYON_LAYERS);
export type TryonLayer = z.infer<typeof tryonLayerSchema>;
export const TRYON_LAYER_RANK: Record<TryonLayer, number> = {
  BOTTOM: 0,
  INNER: 1,
  TOP: 2,
  OUTER: 3,
};
/** At most this many pieces in one layered try-on. */
export const TRYON_MAX_PIECES = 3;

/** One step of a layered try-on: the garment (index among the GARMENT refs) put on in turn. */
export const layeredStepSchema = z
  .object({
    garment: z
      .number()
      .int()
      .min(0)
      .max(TRYON_MAX_PIECES - 1),
    layer: tryonLayerSchema,
    structured: structuredInputSchema,
  })
  .strict();
export type LayeredStep = z.infer<typeof layeredStepSchema>;

/**
 * M3.4: the pieces under the swapped one are locked: the worker starts from the stored image of
 * step `step - 1` of an earlier job of the same session, instead of generating them again.
 */
export const startFromSchema = z
  .object({
    jobId: z.string().min(1).max(64),
    step: z
      .number()
      .int()
      .min(1)
      .max(TRYON_MAX_PIECES - 1),
    key: z.string().min(1).max(200),
  })
  .strict();
export type StartFrom = z.infer<typeof startFromSchema>;

/** Try-on bookkeeping (M1.9): which product, colour and photo or persona the job was for. */
export const tryonJobMetaSchema = z
  .object({
    productId: z.string().max(64),
    colorName: z.string().max(40).nullable(),
    photoId: z.string().max(64).nullable(),
    personaId: z.string().max(64).nullable(),
    /** The garment length is not recorded: the result says «طول واقعی نامشخص». */
    lengthUnknown: z.boolean(),
    /**
     * M3.2: the length used was measured by the merchant (MERCHANT_MEASURED) and the shopper gave
     * their height, so the result may say «طول بر اساس اندازه واقعی». Absent on older jobs.
     */
    lengthFromMeasurements: z.boolean().default(false),
    /** M3.2: the size whose length was used (the shopper's choice or the model's size). */
    size: z.string().max(12).nullable().default(null),
    /** M3.4: every piece of a layered try-on in layer order (empty for one garment). */
    pieces: z
      .array(
        z
          .object({
            productId: z.string().max(64),
            colorName: z.string().max(40).nullable(),
            size: z.string().max(12).nullable(),
            layer: tryonLayerSchema,
          })
          .strict(),
      )
      .max(TRYON_MAX_PIECES)
      .default([]),
  })
  .strict();
export type TryonJobMeta = z.infer<typeof tryonJobMetaSchema>;

export const aiJobInputSchema = z
  .object({
    refs: z
      .array(
        z.object({
          mediaId: z.string().min(1).max(64),
          role: refRoleSchema,
          garmentShopId: z.string().min(1).max(64).optional(),
        }),
      )
      .min(1)
      .max(6),
    structured: structuredInputSchema,
    /** «جزئیات مهم» typed by the seller (docs/06 §2). */
    details: z.string().trim().max(500).nullable().default(null),
    /** The model to show when the persona has no image of its own (M1.7 ب, Q211). */
    persona: personaDescriptionSchema.nullable().default(null),
    /** Product shot background (M1.7 ب). */
    background: studioBackgroundSchema.nullable().default(null),
    /** M2.5: pose, scene or extraction style (ADR 0024). */
    edit: studioEditSchema.nullable().default(null),
    /** Studio bookkeeping of the simple tools (M1.7 ب). */
    studio: studioJobMetaSchema.nullable().default(null),
    /** Shopper try-on bookkeeping (M1.9). */
    tryon: tryonJobMetaSchema.nullable().default(null),
    /** Head covering (owner request 2026-12-08); null = as in the model's photo. */
    headwear: headwearSchema.nullable().default(null),
    /** M3.4: a layered try-on of several pieces, lowest layer first; null = one garment. */
    layers: z.array(layeredStepSchema).min(2).max(TRYON_MAX_PIECES).nullable().default(null),
    /** M3.4: start from a stored step of an earlier job (the pieces under it are locked). */
    startFrom: startFromSchema.nullable().default(null),
  })
  .refine(
    (input) =>
      input.refs.every((ref, i) => {
        const prev = input.refs[i - 1];
        return prev === undefined || REF_ORDER[prev.role] <= REF_ORDER[ref.role];
      }),
    { error: 'refs must be ordered person/persona, garment, detail', path: ['refs'] },
  );
export type AiJobInput = z.infer<typeof aiJobInputSchema>;

// ---------- API ----------

export const qcCheckSummarySchema = z.object({
  check: z.string(),
  verdict: z.enum(['PASS', 'BORDERLINE', 'FAIL', 'SKIPPED']),
});

export const jobViewSchema = z.object({
  id: z.string(),
  type: z.string(),
  status: jobStatusSchema,
  errorCode: z.string().nullable(),
  /** Persian message for errorCode (null when there is no error). */
  errorMessage: z.string().nullable(),
  costCredits: z.number().int(),
  attempts: z.number().int(),
  outputMediaIds: z.array(z.string()),
  /** Verdict of each QC check, without internal thresholds. */
  qc: z.array(qcCheckSummarySchema),
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
});
export type JobView = z.infer<typeof jobViewSchema>;

/** One server-sent event of GET /v1/jobs/:id/events (`event: status`, data = JSON). */
export const jobEventSchema = jobViewSchema;

export const jobsApi = {
  get: defineEndpoint({
    method: 'GET',
    path: '/v1/jobs/:jobId',
    request: noBody,
    response: jobViewSchema,
    auth: true,
  }),
  /** text/event-stream; read with fetch (Authorization header), not EventSource (Q91). */
  events: defineEndpoint({
    method: 'GET',
    path: '/v1/jobs/:jobId/events',
    request: noBody,
    response: jobEventSchema,
    auth: true,
  }),
  /** Only QUEUED jobs; otherwise 409 JOB_NOT_CANCELABLE. Accepts Idempotency-Key. */
  cancel: defineEndpoint({
    method: 'POST',
    path: '/v1/jobs/:jobId/cancel',
    request: noBody,
    response: jobViewSchema,
    auth: true,
  }),
} as const;

/** M1.12 «AI در دسترس نیست»: studio and try-on buttons are disabled while false. */
export const aiStatusSchema = z.object({
  available: z.boolean(),
  /** DISABLED: turned off by the platform; PROVIDERS_DOWN: every provider failed lately. */
  reason: z.enum(['DISABLED', 'PROVIDERS_DOWN']).nullable(),
});
export type AiStatus = z.infer<typeof aiStatusSchema>;

/**
 * ADR 0074, ADR 0082, ADR 0084: studio job types a media_stylist worker claims behind their own
 * switch (WORKER_STUDIO_DRESS, _RESTYLE, _RACK, WORKER_PHOTOSHOOT); ai-status answers for each one
 * alone.
 */
export const AI_STATUS_STUDIO_TYPES = [
  'STUDIO_DRESS',
  'STUDIO_RESTYLE',
  'STUDIO_RACK',
  'PHOTOSHOOT_SHOT',
  'IDENTITY_PACK_CREATE',
] as const;
export type AiStatusStudioType = (typeof AI_STATUS_STUDIO_TYPES)[number];
export function aiStatusStudioType(type: string | undefined): AiStatusStudioType | undefined {
  return AI_STATUS_STUDIO_TYPES.find((t) => t === type);
}

export const aiStatusEndpoint = defineEndpoint({
  method: 'GET',
  path: '/v1/public/ai-status',
  request: noBody,
  response: aiStatusSchema,
  auth: false,
});
