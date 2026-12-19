import { z } from 'zod';
import { defineEndpoint, emptyResponse, noBody } from './endpoint';
import { feedbackComment, feedbackReason } from './evaluation';
import { personaDescriptionSchema } from './jobs';

// Shopper try-on (docs/phases/phase-1-mvp.md M1.9, docs/04 §4). Public endpoints: the shopper is
// known by the signed `tryon_sid` cookie only; a photo and a job are read only by their session.

const id = z.string().min(1).max(64);
const slug = z.string().trim().toLowerCase().min(3).max(40);

export const TRYON_PHOTO_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** A phone photo; larger files are refused before upload. */
export const TRYON_PHOTO_MAX_BYTES = 12 * 1024 * 1024;
export const TRYON_SESSION_COOKIE = 'tryon_sid';

export const SHOPPER_PHOTO_STATUSES = ['UPLOADING', 'CHECKING', 'APPROVED', 'REJECTED'] as const;
export const shopperPhotoStatusSchema = z.enum(SHOPPER_PHOTO_STATUSES);

/** Why a photo was refused (step 3, always with a guide message; no credit is ever used). */
export const PHOTO_REJECT_REASONS = [
  'NOT_UPLOADED',
  'TOO_LARGE',
  'TYPE',
  'CORRUPT',
  'TOO_SMALL',
  'NO_PERSON',
  'MANY_PEOPLE',
  'NOT_FULL_BODY',
  'NOT_FACING',
  'FACE_SMALL',
  'FACE_BLUR',
  'FACE_LIGHT',
  'MINOR',
  'CHECK_FAILED',
] as const;
export const photoRejectReasonSchema = z.enum(PHOTO_REJECT_REASONS);
export type PhotoRejectReason = z.infer<typeof photoRejectReasonSchema>;

export const shopperPhotoViewSchema = z.object({
  id: z.string(),
  status: shopperPhotoStatusSchema,
  rejectReason: photoRejectReasonSchema.nullable(),
  /** Signed URL of at most 10 minutes (CLAUDE.md rule 7); APPROVED only. */
  previewUrl: z.string().nullable(),
  expiresAt: z.iso.datetime(),
});
export type ShopperPhotoView = z.infer<typeof shopperPhotoViewSchema>;

export const tryonSessionBody = z
  .object({
    shopSlug: slug,
    /** Step 1: the consent text and both ticks (once per session). */
    consent: z.boolean().default(false),
  })
  .strict();
export const tryonSessionView = z.object({
  consented: z.boolean(),
  /** This shop's usable photos of this session (task 4: no new upload for other products). */
  photos: z.array(shopperPhotoViewSchema),
});
export type TryonSessionView = z.infer<typeof tryonSessionView>;

export const tryonUploadBody = z
  .object({
    shopSlug: slug,
    contentType: z.enum(TRYON_PHOTO_CONTENT_TYPES, 'MEDIA_TYPE_UNSUPPORTED'),
    bytes: z.number().int().positive().max(TRYON_PHOTO_MAX_BYTES, 'MEDIA_TOO_LARGE'),
  })
  .strict();
export const tryonUploadResponse = z.object({
  photoId: z.string(),
  uploadUrl: z.string(),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.iso.datetime(),
});

export const createTryonJobBody = z
  .object({
    shopSlug: slug,
    productId: id,
    colorName: z.string().trim().min(1).max(40).nullable().default(null),
    /** The shopper's own approved photo, or a public persona («مدل شبیه من»): exactly one. */
    photoId: id.nullable().default(null),
    personaId: id.nullable().default(null),
    /**
     * M3.2 (ADR 0030): the shopper's height (cm), typed for this try-on only; never stored with
     * the photo. With a persona the persona's height is used and this is ignored.
     */
    heightCm: z.number().int().min(140).max(210).nullable().default(null),
    /** M3.2: the size to try (its real length is drawn); null = the size the model wears. */
    size: z.string().trim().min(1).max(12).nullable().default(null),
    /**
     * M3.4 (ADR 0032): other pieces of the same shop worn with it (a layered try-on, research
     * until proven). Only on the shopper's own photo.
     */
    buyerMaxCredits: z.number().int().nonnegative().optional(),
    extra: z
      .array(
        z
          .object({
            productId: id,
            shopSlug: slug.optional(),
            colorName: z.string().trim().min(1).max(40).nullable().default(null),
            size: z.string().trim().min(1).max(12).nullable().default(null),
          })
          .strict(),
      )
      .max(2)
      .default([]),
    /**
     * M3.4: an earlier layered try-on of this session; the pieces it shares from the lowest layer
     * up are kept as they were (only the swapped piece and those over it are made again).
     */
    startFromJobId: id.nullable().default(null),
  })
  .strict()
  .refine((b) => (b.photoId === null) !== (b.personaId === null), {
    error: 'exactly one of photoId and personaId',
    path: ['photoId'],
  })
  .refine((b) => b.extra.length === 0 || b.photoId !== null, {
    error: 'several pieces only on the shopper’s own photo',
    path: ['extra'],
  })
  .refine((b) => b.startFromJobId === null || b.extra.length > 0, {
    error: 'startFromJobId only for a layered try-on',
    path: ['startFromJobId'],
  });
export type CreateTryonJobBody = z.infer<typeof createTryonJobBody>;

/** Labels shown on the result (step 5); the AI label is always shown (CLAUDE.md rule 8). */
export const TRYON_LABELS = [
  'PREVIEW_ONLY',
  'LENGTH_UNKNOWN',
  'DETAILS_MAY_DIFFER',
  /** M3.2: only with a MERCHANT_MEASURED length and a height the shopper entered. */
  'LENGTH_FROM_MEASUREMENTS',
] as const;

export const tryonJobViewSchema = z.object({
  id: z.string(),
  /** NEEDS_REVIEW is never shown to a shopper: it reads FAILED and nothing is charged (Q133). */
  status: z.enum(['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED']),
  productId: z.string(),
  colorName: z.string().nullable(),
  /** Real estimate from recent try-ons (step 4); null once finished. */
  etaSeconds: z.number().int().nullable(),
  /** Signed URLs of at most 10 minutes; the first one given is the delivery (Q5). */
  resultUrl: z.string().nullable(),
  /** The shopper's photo, or the garment image for a persona try-on (before/after slider). */
  beforeUrl: z.string().nullable(),
  labels: z.array(z.enum(TRYON_LABELS)),
  /** M3.2: the size whose real length was drawn (null on older jobs). */
  size: z.string().nullable(),
  /** M3.4: the products of a layered try-on in layer order (empty for one garment). */
  pieces: z.array(z.string()),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  feedbackGiven: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type TryonJobView = z.infer<typeof tryonJobViewSchema>;

/** Step 5 survey (docs/06 §3–4): after the result, never on it. */
export const tryonFeedbackBody = z
  .object({
    rating: z.number().int().min(1).max(4),
    reasons: z.array(feedbackReason).max(6).default([]),
    comment: feedbackComment.nullable().default(null),
    /** Separate tick: «اجازه نگهداری این نتیجه برای بهبود کیفیت» (never for training, Q24). */
    retainConsent: z.boolean().default(false),
  })
  .strict();

/** docs/06 §2: کوچک، مناسب، بزرگ، کوتاه، بلند (SHORT and LONG since M2.3). */
export const SIZE_FIT_ANSWERS = ['SMALL', 'OK', 'LARGE', 'SHORT', 'LONG'] as const;
export type SizeFitAnswer = (typeof SIZE_FIT_ANSWERS)[number];
export const sizeFitBody = z.object({ fit: z.enum(SIZE_FIT_ANSWERS) }).strict();

export const tryonUsageSchema = z.object({
  enabled: z.boolean(),
  monthlyCap: z.number().int(),
  showCount: z.boolean(),
  /** Try-ons made this Jalali month (Tehran). */
  usedThisMonth: z.number().int(),
  costCredits: z.number().int(),
});
export type TryonUsage = z.infer<typeof tryonUsageSchema>;

/**
 * Whether the product page shows «امتحانش کن روی خودت» (tasks 2 and 5): allowed category, not a
 * kids product, try-on on, monthly cap and shop wallet not exhausted. Never an error to the
 * shopper: an unavailable try-on is a hidden button. `count` only when the seller turned it on.
 */
export const tryonAvailabilitySchema = z.object({
  available: z.boolean(),
  count: z.number().int().nullable(),
  /**
   * M1.12: try-on would be offered but AI is unavailable now; the button is shown disabled with a
   * clear message (phase-1 M1.12 task 5) instead of being hidden.
   */
  aiDown: z.boolean().default(false),
  /** M3.4: layered try-on is offered for this shop (research list, or public after the gate). */
  buyerUnitCredits: z.number().int().nonnegative().optional(),
  multi: z.boolean().default(false),
});
export type TryonAvailability = z.infer<typeof tryonAvailabilitySchema>;

/**
 * «مدل شبیه من» (step 2): the public synthetic personas, as the shopper picks by height and body
 * shape. Descriptions only: no photo of any real person (docs/08 §1.2).
 */
export const tryonPersonaSchema = z.object({
  id: z.string(),
  gender: z.enum(['FEMALE', 'MALE']),
  heightCm: z.number().int(),
  bodyShape: personaDescriptionSchema.shape.bodyShape,
});
export type TryonPersona = z.infer<typeof tryonPersonaSchema>;

const pub = '/v1/public/tryon';
export const tryonEndpoints = {
  availability: defineEndpoint({
    method: 'GET',
    path: `${pub}/availability/:shopSlug/:productId`,
    request: noBody,
    response: tryonAvailabilitySchema,
    auth: false,
  }),
  personas: defineEndpoint({
    method: 'GET',
    path: `${pub}/personas`,
    request: noBody,
    response: z.array(tryonPersonaSchema),
    auth: false,
  }),
  session: defineEndpoint({
    method: 'POST',
    path: `${pub}/session`,
    request: tryonSessionBody,
    response: tryonSessionView,
    auth: false,
  }),
  uploadUrl: defineEndpoint({
    method: 'POST',
    path: `${pub}/photos/upload-url`,
    request: tryonUploadBody,
    response: tryonUploadResponse,
    auth: false,
  }),
  check: defineEndpoint({
    method: 'POST',
    path: `${pub}/photos/:photoId/check`,
    request: noBody,
    response: shopperPhotoViewSchema,
    auth: false,
  }),
  deletePhoto: defineEndpoint({
    method: 'DELETE',
    path: `${pub}/photos/:photoId`,
    request: noBody,
    response: emptyResponse,
    auth: false,
  }),
  buyerCreate: defineEndpoint({
    method: 'POST',
    path: `${pub}/jobs`,
    request: createTryonJobBody,
    response: tryonJobViewSchema,
    auth: true,
  }),
  create: defineEndpoint({
    method: 'POST',
    path: `${pub}/jobs`,
    request: createTryonJobBody,
    response: tryonJobViewSchema,
    auth: false,
  }),
  get: defineEndpoint({
    method: 'GET',
    path: `${pub}/jobs/:jobId`,
    request: noBody,
    response: tryonJobViewSchema,
    auth: false,
  }),
  feedback: defineEndpoint({
    method: 'POST',
    path: `${pub}/jobs/:jobId/feedback`,
    request: tryonFeedbackBody,
    response: emptyResponse,
    auth: false,
  }),
  sizeFit: defineEndpoint({
    method: 'POST',
    path: '/v1/public/order-fit/:token',
    request: sizeFitBody,
    response: emptyResponse,
    auth: false,
  }),
  usage: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/:shopId/tryon/usage',
    request: noBody,
    response: tryonUsageSchema,
    auth: true,
  }),
};

// ---------- M3.4 layered try-on (ADR 0032) ----------

/** The layer a piece is worn on, or null when it cannot be part of a layered try-on. */
export function tryonLayerOf(
  categoryId: string,
  kind: 'TOP' | 'BOTTOM' | 'ONE_PIECE' | 'OUTERWEAR' | 'FULL_SET' | 'ACCESSORY' | 'OTHER' | null,
): 'BOTTOM' | 'INNER' | 'TOP' | 'OUTER' | null {
  switch (kind) {
    case 'BOTTOM':
      return 'BOTTOM';
    case 'TOP':
      // A t-shirt or a crop top is worn under a shirt or a knit.
      return /^top\.(tshirt|crop)$/.test(categoryId) ? 'INNER' : 'TOP';
    case 'ONE_PIECE':
      return 'TOP';
    case 'OUTERWEAR':
      return 'OUTER';
    default:
      return null;
  }
}

/** Golden-set acceptance needed before a layered try-on is offered to everyone (item 3). */
export const TRYON_MULTI_MIN_ACCEPTANCE = 0.7;
/** At least this many judged results of the current version (MIN_ITEMS in layered_benchmark). */
export const TRYON_MULTI_MIN_ITEMS = 50;
/** LAYERED_VERSION of the worker (a parity test keeps them equal; rule 12). */
export const TRYON_LAYERED_VERSION = 'layered-2026-12-16.1';
export const tryonMultiConfigSchema = z
  .object({
    mode: z.enum(['OFF', 'RESEARCH', 'PUBLIC']),
    /** RESEARCH: the shops that may offer it before the gate. */
    shopIds: z.array(z.string().max(64)).max(200),
    /** The acceptance rate measured on the golden set (layered_benchmark), or null. */
    goldenAcceptance: z.number().min(0).max(1).nullable(),
    /** The layered version the golden result was measured on, and how many results. */
    goldenVersion: z.string().max(60).nullable().default(null),
    goldenItems: z.number().int().min(0).nullable().default(null),
  })
  .strict();
export type TryonMultiConfig = z.input<typeof tryonMultiConfigSchema>;

/**
 * Public only after the golden set passed for the version running now (enough results, ≥ 70 %);
 * a new layered version needs a new golden result. Until then only the research shops.
 */
export function tryonMultiOffered(config: TryonMultiConfig, shopId: string): boolean {
  if (config.mode === 'OFF') return false;
  const proven =
    config.goldenAcceptance !== null &&
    config.goldenAcceptance >= TRYON_MULTI_MIN_ACCEPTANCE &&
    config.goldenVersion === TRYON_LAYERED_VERSION &&
    (config.goldenItems ?? 0) >= TRYON_MULTI_MIN_ITEMS;
  if (config.mode === 'PUBLIC' && proven) return true;
  return config.shopIds.includes(shopId);
}
