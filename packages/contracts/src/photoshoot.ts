import { z } from 'zod';
import { garmentKindSchema, type GarmentKind } from './catalog';
import { defineEndpoint, noBody } from './endpoint';
import { feedbackReason, type FeedbackReason } from './evaluation';
import { headwearSchema, personaDescriptionSchema, qcCheckSummarySchema } from './jobs';

// ---------- virtual photoshoot (M1.7 الف, docs/08) ----------

export const SHOT_TYPES = [
  'FRONT_FULL',
  'BACK_FULL',
  'THREE_QUARTER',
  'HALF_BODY',
  'DETAIL_CLOSEUP',
] as const;
export const shotTypeSchema = z.enum(SHOT_TYPES);
export type ShotType = z.infer<typeof shotTypeSchema>;

export const GARMENT_PHOTO_ROLES = ['FRONT', 'BACK', 'DETAIL', 'COLOR_REFERENCE'] as const;
export const garmentPhotoRoleSchema = z.enum(GARMENT_PHOTO_ROLES);
export type GarmentPhotoRole = z.infer<typeof garmentPhotoRoleSchema>;

/** Knit or weave type (docs/08 §1.1, Q179). */
export const KNIT_TYPES = [
  'PLAIN',
  'RIB',
  'CABLE',
  'JACQUARD',
  'FLEECE',
  'WOVEN',
  'OTHER',
] as const;
export const knitTypeSchema = z.enum(KNIT_TYPES);
export type KnitType = z.infer<typeof knitTypeSchema>;
/** Knits whose pattern a close-up must show (docs/08 §1.1 «اجباری برای بافتنی»). */
export const TEXTURED_KNITS: readonly KnitType[] = ['RIB', 'CABLE', 'JACQUARD'];

export const FABRIC_THICKNESS = ['THIN', 'MEDIUM', 'THICK'] as const;
export const fabricThicknessSchema = z.enum(FABRIC_THICKNESS);

/** HEX colour from production (docs/08 §1.1 «مرجع رنگ»); Pantone is not accepted (Q183). */
export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, { error: 'HEX_COLOR' })
  .transform((v) => v.toUpperCase());

/** Fidelity reasons whose regeneration is free up to FREE_REGENERATIONS times per shot (Q184). */
export const FIDELITY_REASONS: readonly FeedbackReason[] = [
  'SHAPE_CHANGED',
  'COLOR_WRONG',
  'DETAIL_LOST',
];
export const FREE_REGENERATIONS = 2;
/** Collection size limits of one batch. */
export const PHOTOSHOOT_MAX_PRODUCTS = 50;
/** Pixels of the long side: below the first a photo is refused, below the second it is warned. */
export const PHOTO_MIN_PX = 1000;
export const PHOTO_GOOD_PX = 2000;

/** Default shot list per garment kind (docs/08 §1.2). */
export const DEFAULT_SHOT_LIST: Record<GarmentKind, ShotType[]> = {
  TOP: ['FRONT_FULL', 'BACK_FULL', 'THREE_QUARTER', 'HALF_BODY', 'DETAIL_CLOSEUP'],
  BOTTOM: ['FRONT_FULL', 'BACK_FULL', 'THREE_QUARTER', 'DETAIL_CLOSEUP'],
  ONE_PIECE: ['FRONT_FULL', 'BACK_FULL', 'THREE_QUARTER', 'HALF_BODY', 'DETAIL_CLOSEUP'],
  OUTERWEAR: ['FRONT_FULL', 'BACK_FULL', 'THREE_QUARTER', 'HALF_BODY', 'DETAIL_CLOSEUP'],
  FULL_SET: ['FRONT_FULL', 'BACK_FULL', 'THREE_QUARTER', 'DETAIL_CLOSEUP'],
  ACCESSORY: ['FRONT_FULL', 'DETAIL_CLOSEUP'],
  OTHER: ['FRONT_FULL', 'BACK_FULL', 'THREE_QUARTER'],
};

// ---------- garment photos and spec (task 1) ----------

export const garmentPhotoBody = z
  .object({
    role: garmentPhotoRoleSchema,
    mediaId: z.string().min(1).max(64),
    colorName: z.string().trim().min(1).max(40).nullable().default(null),
    colorTarget: hexColorSchema.nullable().default(null),
  })
  .strict();
export type GarmentPhotoBody = z.infer<typeof garmentPhotoBody>;

export const garmentPhotoViewSchema = z.object({
  id: z.string(),
  role: garmentPhotoRoleSchema,
  mediaId: z.string(),
  url: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  colorName: z.string().nullable(),
  colorTarget: z.string().nullable(),
});
export type GarmentPhotoView = z.infer<typeof garmentPhotoViewSchema>;

export const photoshootSpecBody = z
  .object({
    knitType: knitTypeSchema,
    thickness: fabricThicknessSchema,
    /** Size worn by the model (its measurements are used, docs/08 §1.1); a variant size. */
    modelWearsSize: z.string().trim().min(1).max(20),
  })
  .strict();
export type PhotoshootSpecBody = z.infer<typeof photoshootSpecBody>;

export const photoshootSpecViewSchema = z.object({
  productId: z.string(),
  knitType: knitTypeSchema.nullable(),
  thickness: fabricThicknessSchema.nullable(),
  modelWearsSize: z.string().nullable(),
  sizes: z.array(z.string()),
  photos: z.array(garmentPhotoViewSchema),
});
export type PhotoshootSpecView = z.infer<typeof photoshootSpecViewSchema>;

// ---------- identity pack (task 3) ----------

// personaDescriptionSchema lives in ./jobs (the studio tools use it in the AI job input).

export const createIdentityPackBody = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('SYNTHETIC'),
      name: z.string().trim().min(1).max(40),
      description: personaDescriptionSchema,
      /** Free text (240 characters, docs/phases M1.7 ب). */
      text: z.string().trim().max(240).nullable().default(null),
    })
    .strict(),
  z
    .object({
      kind: z.literal('UPLOADED_CONSENTED'),
      name: z.string().trim().min(1).max(40),
      gender: z.enum(['FEMALE', 'MALE']),
      heightCm: z.number().int().min(150).max(200),
      /** 6 to 8 photos of the real model (docs/08 §1.2). */
      mediaIds: z.array(z.string().min(1).max(64)).min(6).max(8),
      /** Signed consent form of that person, mandatory. */
      consentMediaId: z.string().min(1).max(64),
      consentExpiresAt: z.iso.datetime(),
    })
    .strict(),
]);
export type CreateIdentityPackBody = z.infer<typeof createIdentityPackBody>;

export const patchIdentityPackBody = z
  .object({ name: z.string().trim().min(1).max(40).optional(), lock: z.literal(true).optional() })
  .strict();

export const IDENTITY_PACK_STATUSES = [
  'GENERATING',
  'READY',
  'LOCKED',
  'FAILED',
  'CONSENT_EXPIRED',
] as const;

export const identityPackViewSchema = z.object({
  id: z.string(),
  /** The persona of the pack (M2.5: the brand persona is the studio's default model). */
  personaId: z.string(),
  name: z.string(),
  kind: z.enum(['SYNTHETIC', 'UPLOADED_CONSENTED']),
  status: z.enum(IDENTITY_PACK_STATUSES),
  heightCm: z.number().int(),
  images: z.array(z.object({ mediaId: z.string(), url: z.string() })),
  jobId: z.string().nullable(),
  lockedAt: z.iso.datetime().nullable(),
  consentExpiresAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type IdentityPackView = z.infer<typeof identityPackViewSchema>;

/** Input of an IDENTITY_PACK_CREATE job (self-contained, Q20). */
export const identityPackJobInputSchema = z.object({
  packId: z.string().min(1).max(64),
  description: personaDescriptionSchema,
  text: z.string().max(240).nullable(),
  /** Number of reference images to make (Q182). */
  count: z.number().int().min(6).max(8),
});
export type IdentityPackJobInput = z.infer<typeof identityPackJobInputSchema>;

// ---------- brand kit (task 3) ----------

export const brandKitSchema = z
  .object({
    background: z.object({
      type: z.enum(['COLOR', 'SCENE']),
      /** HEX for COLOR; a short English scene key for SCENE. */
      value: z.string().trim().min(1).max(60),
    }),
    lighting: z.enum(['SOFT_STUDIO', 'DAYLIGHT']),
    aspectRatio: z.enum(['4:5', '2:3', '3:4', '1:1']),
    outputWidthPx: z.number().int().min(800).max(3000),
    headroomPct: z.number().int().min(0).max(20),
    grainLevel: z.number().int().min(0).max(5),
    styleRefMediaIds: z.array(z.string().min(1).max(64)).max(5),
    shotList: z.record(garmentKindSchema, z.array(shotTypeSchema).min(1).max(5)),
    /** M2.5 «Persona برند»: a locked identity pack, the default model everywhere (ADR 0024). */
    identityPackId: z.string().min(1).max(64).nullable().default(null),
    /** Default of «فقط تصاویر با حجاب» in the studio (owner request 2026-12-08). */
    hijabOnly: z.boolean().default(false),
    /** Default head covering of the studio's people tools; null = as in the model's photo. */
    headwear: headwearSchema.nullable().default(null),
  })
  .strict();
export type BrandKit = z.infer<typeof brandKitSchema>;

export const DEFAULT_BRAND_KIT: BrandKit = {
  background: { type: 'COLOR', value: '#EDEDED' },
  lighting: 'SOFT_STUDIO',
  aspectRatio: '4:5',
  outputWidthPx: 2000,
  headroomPct: 8,
  grainLevel: 2,
  styleRefMediaIds: [],
  shotList: DEFAULT_SHOT_LIST,
  identityPackId: null,
  hijabOnly: false,
  headwear: null,
};

// ---------- PHOTOSHOOT_SHOT job input (self-contained, Q20) ----------

export const photoshootShotInputSchema = z.object({
  productId: z.string().min(1).max(64),
  batchId: z.string().min(1).max(64),
  shotType: shotTypeSchema,
  colorName: z.string().max(40).nullable(),
  /** Identity pack (PERSONA, at most 2), then FRONT or BACK (GARMENT), then close-ups (DETAIL). */
  refs: z
    .array(
      z.object({
        mediaId: z.string().min(1).max(64),
        role: z.enum(['PERSONA', 'GARMENT', 'DETAIL']),
        /** Garment photo role, for the worker's own checks (a back shot needs a BACK photo). */
        photoRole: garmentPhotoRoleSchema.nullable(),
      }),
    )
    .min(2)
    .max(6),
  garment: z.object({
    category: z.string().max(60),
    garmentKind: garmentKindSchema,
    fit: z.string().max(40).nullable(),
    lengthClass: z.string().max(40).nullable(),
    legShape: z.string().max(40).nullable(),
    neckline: z.string().max(40).nullable(),
    sleeveType: z.string().max(40).nullable(),
    pattern: z.string().max(40).nullable(),
    stretch: z.string().max(40).nullable(),
    knitType: knitTypeSchema,
    thickness: fabricThicknessSchema,
  }),
  /** Measurements (cm) of the size the model wears. */
  measurements: z.record(z.string(), z.number().positive().max(300)),
  modelSize: z.string().max(20),
  modelHeightCm: z.number().int().min(150).max(200),
  brand: brandKitSchema.omit({
    styleRefMediaIds: true,
    shotList: true,
    identityPackId: true,
    hijabOnly: true,
    headwear: true,
  }),
  colorTarget: z
    .string()
    .regex(/^#[0-9A-F]{6}$/)
    .nullable(),
  /** A regeneration with the merchant's reason (docs/08 §4). */
  regenerate: z
    .object({ reason: feedbackReason, comment: z.string().max(500).nullable() })
    .nullable(),
});
export type PhotoshootShotInput = z.infer<typeof photoshootShotInputSchema>;

// ---------- preflight and batches (tasks 2, 5, 6) ----------

export const photoshootRequestBody = z
  .object({
    productIds: z.array(z.string().min(1).max(64)).min(1).max(PHOTOSHOOT_MAX_PRODUCTS),
    shotTypes: z.array(shotTypeSchema).min(1).max(5),
    identityPackId: z.string().min(1).max(64),
    /** Colour of each product to shoot (default: the first colour). */
    colors: z.record(z.string(), z.string().trim().min(1).max(40)).default({}),
  })
  .strict();
export type PhotoshootRequestBody = z.infer<typeof photoshootRequestBody>;

export const PREFLIGHT_ISSUES = [
  'PRODUCT_NOT_FOUND',
  'KIDS_PRODUCT',
  'NO_FRONT_PHOTO',
  'NO_BACK_PHOTO',
  'NO_DETAIL_PHOTO',
  'LOW_RESOLUTION',
  'VERY_LOW_RESOLUTION',
  'NO_SPEC',
  'NO_MODEL_SIZE',
  'MEASUREMENTS_INCOMPLETE',
  'PACK_NOT_LOCKED',
  'CONSENT_EXPIRED',
  'SHOT_NOT_IN_LIST',
] as const;
export const preflightIssueSchema = z.object({
  productId: z.string().nullable(),
  shotType: shotTypeSchema.nullable(),
  code: z.enum(PREFLIGHT_ISSUES),
  /** ERROR: the shot (or product) is not made; WARNING: made, but the result may be weaker. */
  severity: z.enum(['ERROR', 'WARNING']),
});
export type PreflightIssue = z.infer<typeof preflightIssueSchema>;

export const preflightResultSchema = z.object({
  issues: z.array(preflightIssueSchema),
  runnable: z.array(z.object({ productId: z.string(), shotType: shotTypeSchema })),
  costCredits: z.number().int(),
  balance: z.number().int(),
});
export type PreflightResult = z.infer<typeof preflightResultSchema>;

export const shotImageSchema = z.object({
  mediaId: z.string(),
  url: z.string(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'PUBLISHED']),
  rank: z.number().int(),
});

export const shotCellSchema = z.object({
  shotType: shotTypeSchema,
  jobId: z.string(),
  status: z.enum(['QUEUED', 'RUNNING', 'NEEDS_REVIEW', 'SUCCEEDED', 'FAILED', 'CANCELED']),
  errorCode: z.string().nullable(),
  /** The 1 to 2 best candidates (docs/08 §2 step 8). */
  images: z.array(shotImageSchema),
  /** Candidates kept but not shown first («سایر کاندیدها»). */
  others: z.array(shotImageSchema),
  qc: z.array(qcCheckSummarySchema),
  regenerations: z.number().int(),
  freeRegenerationsLeft: z.number().int(),
});
export type ShotCell = z.infer<typeof shotCellSchema>;

export const batchViewSchema = z.object({
  id: z.string(),
  status: z.enum(['DRAFT', 'CHECKED', 'RUNNING', 'REVIEW', 'DONE']),
  identityPackId: z.string(),
  shotTypes: z.array(shotTypeSchema),
  createdAt: z.iso.datetime(),
  costCredits: z.number().int(),
  issues: z.array(preflightIssueSchema),
  rows: z.array(
    z.object({
      productId: z.string(),
      title: z.string(),
      colorName: z.string().nullable(),
      garmentRef: z.object({ mediaId: z.string(), url: z.string() }).nullable(),
      shots: z.array(shotCellSchema),
    }),
  ),
  zipUrl: z.string().nullable(),
});
export type BatchView = z.infer<typeof batchViewSchema>;

export const batchListSchema = z.array(
  z.object({
    id: z.string(),
    status: batchViewSchema.shape.status,
    products: z.number().int(),
    shots: z.number().int(),
    createdAt: z.iso.datetime(),
  }),
);

export const approveShotBody = z
  .object({ mediaIds: z.array(z.string().min(1).max(64)).min(1).max(4) })
  .strict();
export const rejectShotBody = z
  .object({
    reasons: z.array(feedbackReason).min(1).max(6),
    comment: z.string().trim().max(500).nullable().default(null),
  })
  .strict();
export const regenerateShotBody = z
  .object({
    reason: feedbackReason,
    comment: z.string().trim().max(500).nullable().default(null),
  })
  .strict();
export const approveBatchBody = z.object({}).strict();

export const publishBatchBody = z
  .object({
    target: z.enum(['STOREFRONT', 'WOOCOMMERCE', 'ZIP']),
    featuredShot: shotTypeSchema.nullable().default(null),
  })
  .strict();
export type PublishBatchBody = z.infer<typeof publishBatchBody>;
export const publishResultSchema = z.object({
  published: z.number().int(),
  zipUrl: z.string().nullable(),
});

// ---------- endpoints ----------

const shop = '/v1/shops/:shopId';

export const photoshootEndpoints = {
  garmentPhotoAdd: defineEndpoint({
    method: 'POST',
    path: `${shop}/products/:productId/garment-photos`,
    request: garmentPhotoBody,
    response: photoshootSpecViewSchema,
    auth: true,
  }),
  garmentPhotoRemove: defineEndpoint({
    method: 'DELETE',
    path: `${shop}/products/:productId/garment-photos/:photoId`,
    request: noBody,
    response: photoshootSpecViewSchema,
    auth: true,
  }),
  specGet: defineEndpoint({
    method: 'GET',
    path: `${shop}/products/:productId/photoshoot-spec`,
    request: noBody,
    response: photoshootSpecViewSchema,
    auth: true,
  }),
  specPut: defineEndpoint({
    method: 'PUT',
    path: `${shop}/products/:productId/photoshoot-spec`,
    request: photoshootSpecBody,
    response: photoshootSpecViewSchema,
    auth: true,
  }),
  packList: defineEndpoint({
    method: 'GET',
    path: `${shop}/identity-packs`,
    request: noBody,
    response: z.array(identityPackViewSchema),
    auth: true,
  }),
  /** SYNTHETIC makes an IDENTITY_PACK_CREATE job (credits). Accepts Idempotency-Key. */
  packCreate: defineEndpoint({
    method: 'POST',
    path: `${shop}/identity-packs`,
    request: createIdentityPackBody,
    response: identityPackViewSchema,
    auth: true,
  }),
  packPatch: defineEndpoint({
    method: 'PATCH',
    path: `${shop}/identity-packs/:packId`,
    request: patchIdentityPackBody,
    response: identityPackViewSchema,
    auth: true,
  }),
  brandKitGet: defineEndpoint({
    method: 'GET',
    path: `${shop}/brand-kit`,
    request: noBody,
    response: brandKitSchema,
    auth: true,
  }),
  brandKitPut: defineEndpoint({
    method: 'PUT',
    path: `${shop}/brand-kit`,
    request: brandKitSchema,
    response: brandKitSchema,
    auth: true,
  }),
  preflight: defineEndpoint({
    method: 'POST',
    path: `${shop}/photoshoot/preflight`,
    request: photoshootRequestBody,
    response: preflightResultSchema,
    auth: true,
  }),
  batchList: defineEndpoint({
    method: 'GET',
    path: `${shop}/photoshoot/batches`,
    request: noBody,
    response: batchListSchema,
    auth: true,
  }),
  /** Reserves the whole collection at once (docs/08 §4). Requires Idempotency-Key. */
  batchCreate: defineEndpoint({
    method: 'POST',
    path: `${shop}/photoshoot/batches`,
    request: photoshootRequestBody,
    response: batchViewSchema,
    auth: true,
  }),
  batchGet: defineEndpoint({
    method: 'GET',
    path: `${shop}/photoshoot/batches/:batchId`,
    request: noBody,
    response: batchViewSchema,
    auth: true,
  }),
  shotApprove: defineEndpoint({
    method: 'POST',
    path: `${shop}/photoshoot/shots/:jobId/approve`,
    request: approveShotBody,
    response: batchViewSchema,
    auth: true,
  }),
  shotReject: defineEndpoint({
    method: 'POST',
    path: `${shop}/photoshoot/shots/:jobId/reject`,
    request: rejectShotBody,
    response: batchViewSchema,
    auth: true,
  }),
  /** Free up to FREE_REGENERATIONS times with a fidelity reason (Q184). Accepts Idempotency-Key. */
  shotRegenerate: defineEndpoint({
    method: 'POST',
    path: `${shop}/photoshoot/shots/:jobId/regenerate`,
    request: regenerateShotBody,
    response: batchViewSchema,
    auth: true,
  }),
  /** Approves the best image of every finished shot not decided yet. */
  batchApproveAll: defineEndpoint({
    method: 'POST',
    path: `${shop}/photoshoot/batches/:batchId/approve-all`,
    request: approveBatchBody,
    response: batchViewSchema,
    auth: true,
  }),
  batchPublish: defineEndpoint({
    method: 'POST',
    path: `${shop}/photoshoot/batches/:batchId/publish`,
    request: publishBatchBody,
    response: publishResultSchema,
    auth: true,
  }),
} as const;
