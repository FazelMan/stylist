import { z } from 'zod';
import { jobFeedbackSchema } from './evaluation';
import { defineEndpoint, noBody } from './endpoint';
import { jobStatusSchema } from './jobs';

// ---------- jobs (M1.11 part 2, docs/phases M1.11 "کارها", Q144) ----------

export const adminJobRowSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  shopName: z.string(),
  type: z.string(),
  status: jobStatusSchema,
  provider: z.string().nullable(),
  providerModel: z.string().nullable(),
  costCredits: z.number().int(),
  attempts: z.number().int(),
  errorCode: z.string().nullable(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type AdminJobRow = z.infer<typeof adminJobRowSchema>;

export const qcCheckSchema = z.object({
  check: z.string(),
  score: z.number().nullable(),
  threshold: z.number().nullable(),
  verdict: z.string(),
});

export const adminTraceSchema = z.object({
  id: z.string(),
  attempt: z.number().int(),
  adapter: z.string(),
  providerModel: z.string(),
  routerConfigVersion: z.string(),
  promptVersion: z.string().nullable(),
  qcConfigVersion: z.string(),
  workerVersion: z.string(),
  qcResults: z.array(qcCheckSchema),
  finalVerdict: z.string(),
  fallbackReason: z.string().nullable(),
  queueMs: z.number().int(),
  runMs: z.number().int(),
  providerMs: z.number().int().nullable(),
  providerCost: z.string().nullable(),
  providerCostUnit: z.string().nullable(),
  experimentKey: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminTrace = z.infer<typeof adminTraceSchema>;

export const adminJobDetailSchema = adminJobRowSchema.extend({
  /** The job input; null for a shopper try-on (its photo keys stay out of the console, rule 7). */
  input: z.unknown().nullable(),
  traces: z.array(adminTraceSchema),
  /** A re-run makes a new job at no cost to the shop (Q144); never for a shopper try-on. */
  canRerun: z.boolean(),
  rerunOf: z.string().nullable(),
  /** Short-lived signed URLs of the outputs (M1.13); always empty for a shopper try-on (rule 7). */
  outputs: z.array(z.string()),
  /** Seller, shopper and admin feedback on the job (comments are stored sanitized). */
  feedback: z.array(jobFeedbackSchema),
  /** The evaluation case made from this job, if any; never for a shopper try-on (Q158). */
  evalCaseId: z.string().nullable(),
  canAddToEval: z.boolean(),
});
export type AdminJobDetail = z.infer<typeof adminJobDetailSchema>;

// ---------- costs ----------

export const adminCostsSchema = z.object({
  from: z.string(),
  to: z.string(),
  byDay: z.array(
    z.object({
      day: z.string(),
      adapter: z.string(),
      usd: z.string(),
      attempts: z.number().int(),
      passed: z.number().int(),
    }),
  ),
  byAdapter: z.array(
    z.object({
      adapter: z.string(),
      usd: z.string(),
      attempts: z.number().int(),
      passed: z.number().int(),
      /** Provider cost per PASS image, or null without any PASS. */
      usdPerPassed: z.string().nullable(),
      /** passed / attempts, 0..1. */
      acceptRate: z.number(),
    }),
  ),
});
export type AdminCosts = z.infer<typeof adminCostsSchema>;

// ---------- ADR 0080: platform cost in rial (SUPER_ADMIN console only) ----------

/**
 * The cost report groups by day, shop, provider model or section (job type). Money is rial as a
 * digit string (rule 4); dollars as a decimal string. Shops and users never see any of this: their
 * credits stay credits.
 */
export const COST_GROUPS = ['DAY', 'SHOP', 'MODEL', 'SECTION'] as const;
/** The worker's dollar-rate job runs every this many hours (WORKER_FX_INTERVAL_HOURS, owner). */
export const USD_RATE_JOB_HOURS = 6;
export const costGroupSchema = z.enum(COST_GROUPS);
export type CostGroup = z.infer<typeof costGroupSchema>;
const rialString = z.string().regex(/^-?\d+$/);
/** A positive rial amount typed in the console (at most 13 digits). */
const rialInput = z
  .string()
  .trim()
  .regex(/^[1-9]\d{0,12}$/);

export const costRowSchema = z.object({
  key: z.string(),
  label: z.string(),
  /** Provider calls (each attempt of each job). */
  attempts: z.number().int(),
  /** Images the calls delivered. */
  images: z.number().int(),
  usd: z.string(),
  /** Each call at the dollar rate of its moment. */
  costRial: rialString,
  /** Credits charged (captured minus refunded) for these jobs. */
  credits: z.number().int(),
  /** The credits at the credit price of their moment. */
  revenueRial: rialString,
  marginRial: rialString,
  costPerImageRial: rialString.nullable(),
  /** Calls counted in images whose model has no price yet (their cost is missing). */
  unpriced: z.number().int(),
});
export type CostRow = z.infer<typeof costRowSchema>;

export const usdRateViewSchema = z.object({
  rialPerUsd: rialString,
  source: z.enum(['BONBAST', 'MANUAL']),
  fetchedAt: z.iso.datetime(),
});
export type UsdRateView = z.infer<typeof usdRateViewSchema>;

export const adminCostReportSchema = z.object({
  from: z.string(),
  to: z.string(),
  groupBy: costGroupSchema,
  shopId: z.string().nullable(),
  rows: z.array(costRowSchema),
  total: costRowSchema,
  /** The latest dollar rate; null until the first one is read or typed. */
  rate: usdRateViewSchema.nullable(),
  rialPerCredit: rialString,
});
export type AdminCostReport = z.infer<typeof adminCostReportSchema>;

export const adminPricingSchema = z.object({
  rates: z.array(usdRateViewSchema),
  creditPrices: z.array(z.object({ rialPerCredit: rialString, effectiveFrom: z.iso.datetime() })),
  /** Every model seen in the last 92 days, with its current price (null = not priced). */
  models: z.array(
    z.object({
      adapter: z.string(),
      providerModel: z.string(),
      unit: z.string().nullable(),
      usdPerImage: z.string().nullable(),
      attempts: z.number().int(),
    }),
  ),
});
export type AdminPricing = z.infer<typeof adminPricingSchema>;

export const setCreditPriceBody = z.object({ rialPerCredit: rialInput }).strict();
export const setUsdRateBody = z.object({ rialPerUsd: rialInput }).strict();
export const setModelPriceBody = z
  .object({
    adapter: z.string().trim().min(1).max(60),
    /** "*" = the adapter's default price. */
    providerModel: z.string().trim().min(1).max(120),
    usdPerImage: z
      .string()
      .trim()
      .regex(/^\d{1,3}(\.\d{1,6})?$/),
  })
  .strict();

// ---------- human review (docs/06 §5, Q145) ----------

export const evalAnswersSchema = z
  .object({
    colorOk: z.boolean(),
    shapeOk: z.boolean(),
    lengthOk: z.boolean(),
    detailsOk: z.boolean(),
    faceOk: z.boolean(),
    publishable: z.boolean(),
  })
  .strict();
export type EvalAnswers = z.infer<typeof evalAnswersSchema>;

export const reviewItemSchema = z.object({
  jobId: z.string(),
  shopId: z.string(),
  type: z.string(),
  adapter: z.string().nullable(),
  qcConfigVersion: z.string().nullable(),
  finalVerdict: z.string().nullable(),
  /** Short-lived signed URLs (at most 10 minutes) of the job outputs. */
  outputs: z.array(z.string()),
  createdAt: z.string(),
});
export type ReviewItem = z.infer<typeof reviewItemSchema>;

export const reviewQueueSchema = z.object({
  items: z.array(reviewItemSchema),
  /** Jobs still waiting for this reviewer. */
  remaining: z.number().int(),
});

export const evalLabelBody = z.object({ answers: evalAnswersSchema }).strict();

export const qcMetricsSchema = z.object({
  rows: z.array(
    z.object({
      adapter: z.string(),
      qcConfigVersion: z.string(),
      labeled: z.number().int(),
      truePositive: z.number().int(),
      falsePositive: z.number().int(),
      falseNegative: z.number().int(),
      /** null when there is nothing to divide by. */
      precision: z.number().nullable(),
      recall: z.number().nullable(),
    }),
  ),
});
export type QcMetrics = z.infer<typeof qcMetricsSchema>;

// ---------- abuse reports (Q146) ----------

export const REPORT_REASONS = [
  'COUNTERFEIT',
  'OFFENSIVE',
  'MISLEADING',
  'STOLEN_PHOTO',
  'OTHER',
] as const;
export const reportReasonSchema = z.enum(REPORT_REASONS);

export const createReportBody = z
  .object({
    shopSlug: z.string().trim().toLowerCase().min(3).max(40),
    /** TRYON_RESULT (M1.9): a try-on result of the reporter's own session; targetId = job id. */
    targetType: z.enum(['PRODUCT', 'MEDIA', 'SHOP', 'TRYON_RESULT']),
    targetId: z.string().min(1).max(64),
    /** For a MEDIA report: the product whose image it is. */
    productId: z.string().min(1).max(64).optional(),
    reason: reportReasonSchema,
    details: z.string().trim().max(500).optional(),
  })
  .strict();
export type CreateReportBody = z.infer<typeof createReportBody>;

export const adminReportSchema = z.object({
  id: z.string(),
  targetType: z.enum(['PRODUCT', 'MEDIA', 'SHOP', 'TRYON_RESULT']),
  targetId: z.string(),
  shopId: z.string().nullable(),
  shopName: z.string().nullable(),
  reason: reportReasonSchema,
  details: z.string().nullable(),
  status: z.enum(['OPEN', 'RESOLVED', 'DISMISSED']),
  action: z.string().nullable(),
  resolvedById: z.string().nullable(),
  resolvedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminReport = z.infer<typeof adminReportSchema>;

export const resolveReportBody = z
  .object({
    action: z.enum(['REMOVE_MEDIA', 'SUSPEND_SHOP', 'DISMISS']),
    /** For REMOVE_MEDIA on a product report: which of its images. */
    mediaId: z.string().min(1).optional(),
    note: z.string().trim().min(3).max(500),
  })
  .strict();

// ---------- settings ----------

export const adminPlanSchema = z.object({
  code: z.string().regex(/^[A-Z][A-Z0-9_]{1,19}$/),
  nameFa: z.string().trim().min(1).max(40),
  priceRial: z.string().regex(/^\d{1,18}$/),
  monthlyCredits: z.number().int().min(0).max(1_000_000),
  discountPct: z.number().int().min(0).max(90),
  placeholder: z.boolean(),
  active: z.boolean(),
});
export type AdminPlan = z.infer<typeof adminPlanSchema>;
export const adminPlansBody = z
  .object({ plans: z.array(adminPlanSchema).min(1).max(10) })
  .strict()
  .refine((b) => new Set(b.plans.map((p) => p.code)).size === b.plans.length, {
    path: ['plans'],
    error: 'duplicate plan code',
  });

/** Feature flags (stored and read only in M1.11). */
export const featuresSchema = z
  .object({
    tryon: z.boolean(),
    photoshoot: z.boolean(),
    woo: z.boolean(),
    storefrontReports: z.boolean(),
    /** Public search and discovery pages (M2.1); the console can disable them during maintenance. */
    publicSearch: z.boolean().default(true),
  })
  .strict();
export type Features = z.infer<typeof featuresSchema>;

/** Emergency switches per provider (ADR 0011): `ai.providers.overrides`, read by the Router. */
export const providerOverridesSchema = z.partialRecord(
  z.enum(['openrouter', 'apinex', 'local_gpu']),
  z
    .object({
      allows_personal_images: z.boolean().optional(),
      enabled: z.boolean().optional(),
    })
    .strict(),
);
export type ProviderOverrides = z.infer<typeof providerOverridesSchema>;

/** QC thresholds and routing are shown only; a change needs a new version and an EvalRun (rule 12). */
export const aiConfigViewSchema = z.object({
  versions: z.array(
    z.object({
      routerConfigVersion: z.string(),
      qcConfigVersion: z.string(),
      promptVersion: z.string().nullable(),
      lastSeenAt: z.string(),
    }),
  ),
  routingOverrides: z.unknown().nullable(),
});

export const adminSettingsSchema = z.object({
  plans: z.array(adminPlanSchema),
  features: featuresSchema,
  providers: providerOverridesSchema,
  ai: aiConfigViewSchema,
});
export type AdminSettings = z.infer<typeof adminSettingsSchema>;

const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });

export const adminOpsEndpoints = {
  jobs: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/jobs',
    request: noBody,
    response: page(adminJobRowSchema),
    auth: true,
  }),
  job: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/jobs/:jobId',
    request: noBody,
    response: adminJobDetailSchema,
    auth: true,
  }),
  rerun: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/jobs/:jobId/rerun',
    request: noBody,
    response: z.object({ jobId: z.string() }),
    auth: true,
  }),
  costs: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/costs',
    request: noBody,
    response: adminCostsSchema,
    auth: true,
  }),
  /** ADR 0080: query from, to, shopId, groupBy. */
  costReport: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/cost-report',
    request: noBody,
    response: adminCostReportSchema,
    auth: true,
  }),
  pricing: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/pricing',
    request: noBody,
    response: adminPricingSchema,
    auth: true,
  }),
  setCreditPrice: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/pricing/credit',
    request: setCreditPriceBody,
    response: adminPricingSchema,
    auth: true,
  }),
  setUsdRate: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/pricing/usd-rate',
    request: setUsdRateBody,
    response: adminPricingSchema,
    auth: true,
  }),
  setModelPrice: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/pricing/model',
    request: setModelPriceBody,
    response: adminPricingSchema,
    auth: true,
  }),
  reviewQueue: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/review/queue',
    request: noBody,
    response: reviewQueueSchema,
    auth: true,
  }),
  label: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/review/:jobId',
    request: evalLabelBody,
    response: z.object({ id: z.string() }),
    auth: true,
  }),
  qcMetrics: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/review/metrics',
    request: noBody,
    response: qcMetricsSchema,
    auth: true,
  }),
  reports: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/reports',
    request: noBody,
    response: page(adminReportSchema),
    auth: true,
  }),
  resolveReport: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/reports/:reportId/resolve',
    request: resolveReportBody,
    response: adminReportSchema,
    auth: true,
  }),
  settings: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/settings',
    request: noBody,
    response: adminSettingsSchema,
    auth: true,
  }),
  setPlans: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/settings/plans',
    request: adminPlansBody,
    response: z.object({ plans: z.array(adminPlanSchema) }),
    auth: true,
  }),
  setFeatures: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/settings/features',
    request: featuresSchema,
    response: featuresSchema,
    auth: true,
  }),
  setProviders: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/settings/providers',
    request: providerOverridesSchema,
    response: providerOverridesSchema,
    auth: true,
  }),
};

export const reportEndpoints = {
  create: defineEndpoint({
    method: 'POST',
    path: '/v1/reports',
    request: createReportBody,
    response: z.object({ id: z.string() }),
    auth: false,
  }),
};

export const apinexChange = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('add'),
      key: z
        .string()
        .trim()
        .regex(/^[!-~]{16,512}$/),
    })
    .strict(),
  z
    .object({
      action: z.enum(['pause', 'resume', 'remove']),
      id: z.string().regex(/^[a-f0-9]{24}$/),
    })
    .strict(),
]);
export type ApinexChange = z.infer<typeof apinexChange>;
export const apinexDashboard = z.object({
  updated: z.number(),
  floor: z.number(),
  selected: z.string().nullable(),
  accounts: z.array(
    z.object({
      id: z.string(),
      primary: z.boolean(),
      suffix: z.string(),
      paused: z.boolean(),
      status: z.enum(['ready', 'low', 'invalid', 'offline']),
      balance: z.number().nullable(),
      reserved: z.number().nullable(),
      spent: z.number().nullable(),
      available: z.number().nullable(),
    }),
  ),
});
export type ApinexDashboard = z.infer<typeof apinexDashboard>;
