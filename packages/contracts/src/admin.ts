import { z } from 'zod';
import { platformRoleSchema } from './auth';
import {
  adminFreezeBody,
  adminGrantBody,
  adminGrantResponse,
  adminReverseBody,
  adminReverseResponse,
  creditSummarySchema,
  ledgerPageSchema,
} from './credits';
import { defineEndpoint, noBody } from './endpoint';

// ---------- console session (M1.11, docs/07 §6, Q139) ----------

/** HttpOnly cookie of the console session; only sent to /v1/admin. */
export const ADMIN_SESSION_COOKIE = 'stylist_admin';
export const ADMIN_SESSION_COOKIE_PATH = '/v1/admin';

export const totpCodeSchema = z.string().regex(/^\d{6}$/);
export const adminLoginBody = z
  // ADR 0083: the code is asked only from the owner's phones (`totpRequired`).
  .object({ code: totpCodeSchema.optional(), rememberBeta: z.boolean().optional() })
  .strict();

/** Before the console session: may this user log in, and has TOTP been set up. */
export const adminAuthStatusSchema = z.object({
  role: platformRoleSchema,
  enrolled: z.boolean(),
  /** ADR 0083: only the owner's console login asks for a TOTP code; nobody else's. */
  totpRequired: z.boolean(),
  canRememberBeta: z.literal(true).optional(),
  betaDevice: z
    .object({ userId: z.string(), name: z.string().nullable(), until: z.string() })
    .optional(),
});
export type AdminAuthStatus = z.infer<typeof adminAuthStatusSchema>;

/** First-login TOTP setup (Q139): shown once; confirmed by the first login code. */
export const adminEnrollResponse = z.object({
  /** Base32 secret for manual entry. */
  secret: z.string(),
  uri: z.string(),
});
export type AdminEnroll = z.infer<typeof adminEnrollResponse>;

export const adminMeSchema = z.object({
  userId: z.string(),
  name: z.string().nullable(),
  role: platformRoleSchema,
  /** Always null since ADR 0083 (no step-up); kept for older clients. */
  stepUpUntil: z.string().nullable(),
  betaUntil: z.string().optional(),
});
export type AdminMe = z.infer<typeof adminMeSchema>;

export const adminAuthEndpoints = {
  status: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/auth/status',
    request: noBody,
    response: adminAuthStatusSchema,
    auth: true,
  }),
  enroll: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/auth/enroll',
    request: noBody,
    response: adminEnrollResponse,
    auth: true,
  }),
  login: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/auth/login',
    request: adminLoginBody,
    response: adminMeSchema,
    auth: true,
  }),
  logout: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/auth/logout',
    request: noBody,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
  me: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/auth/me',
    request: noBody,
    response: adminMeSchema,
    auth: true,
  }),
};

// ---------- credits console (docs/07 §5.1–5.2, M1.11) ----------

const isoDate = z.iso.datetime();

/** Credits in and out of all wallets over one window. */
export const creditFlowSchema = z.object({
  manualGranted: z.number().int(),
  manualDeducted: z.number().int(),
  purchased: z.number().int(),
  planMonthly: z.number().int(),
  autoGranted: z.number().int(),
  consumed: z.number().int(),
  expired: z.number().int(),
  reversed: z.number().int(),
  refunded: z.number().int(),
});
export type CreditFlow = z.infer<typeof creditFlowSchema>;

export const adminOverviewSchema = z.object({
  /** Platform liability: credits held by all wallets. */
  liability: z.object({
    balance: z.number().int(),
    reserved: z.number().int(),
    wallets: z.number().int(),
  }),
  windows: z.object({
    day: creditFlowSchema,
    week: creditFlowSchema,
    month: creditFlowSchema,
    range: creditFlowSchema.extend({ from: z.string(), to: z.string() }),
  }),
  /** Provider cost (GenerationTrace.providerCost, USD) against credits captured in the range. */
  providerCost: z.object({
    usd: z.string(),
    traces: z.number().int(),
    creditsCaptured: z.number().int(),
  }),
  topWallets: z.array(
    z.object({
      accountId: z.string(),
      ownerType: z.enum(['SHOP', 'USER']),
      label: z.string(),
      consumed: z.number().int(),
    }),
  ),
});
export type AdminOverview = z.infer<typeof adminOverviewSchema>;

export const adminAccountRowSchema = z.object({
  accountId: z.string(),
  ownerType: z.enum(['SHOP', 'USER']),
  shopId: z.string().nullable(),
  userId: z.string().nullable(),
  /** Shop name and slug, or the user's phone (console only; never logged). */
  label: z.string(),
  sublabel: z.string().nullable(),
  balance: z.number().int(),
  reserved: z.number().int(),
  frozen: z.boolean(),
  lowBalanceAt: z.number().int(),
});
export type AdminAccountRow = z.infer<typeof adminAccountRowSchema>;
export const adminAccountPageSchema = z.object({
  items: z.array(adminAccountRowSchema),
  nextCursor: z.string().nullable(),
});

export const adminAccountUsageSchema = z.object({
  usageByType: z.array(z.object({ type: z.string(), credits: z.number().int() })),
  usageByDay: z.array(z.object({ day: z.string(), credits: z.number().int() })),
  providerCostUsd: z.string(),
  running: z.array(
    z.object({ jobId: z.string(), type: z.string(), status: z.string(), createdAt: z.string() }),
  ),
});
export type AdminAccountUsage = z.infer<typeof adminAccountUsageSchema>;

export const adminGrantRowSchema = z.object({
  id: z.string(),
  direction: z.enum(['GRANT', 'DEDUCT']),
  amount: z.number().int(),
  /** What is left of the grant's lot (what a reversal could return). */
  remaining: z.number().int().nullable(),
  reasonCode: z.string(),
  reasonText: z.string(),
  recipientNote: z.string().nullable(),
  expiresAt: z.string().nullable(),
  batchId: z.string().nullable(),
  actorUserId: z.string(),
  reversedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminGrantRow = z.infer<typeof adminGrantRowSchema>;

/** Batch recipients chosen by a filter (docs/07 §5.1 item 5). */
export const batchFilterSchema = z
  .object({
    target: z.enum(['SHOPS', 'USERS']),
    planCode: z.string().min(1).max(20).optional(),
    createdFrom: isoDate.optional(),
    createdTo: isoDate.optional(),
    /** Active in the last N days (shops: an AI job; users: a login). */
    activeDays: z.number().int().min(1).max(365).optional(),
  })
  .strict();
export type BatchFilter = z.infer<typeof batchFilterSchema>;

const batchCommon = {
  name: z.string().trim().min(2).max(100),
  reasonCode: z.enum(['PROMO', 'COMPENSATION', 'PARTNERSHIP', 'TEST', 'CORRECTION', 'OTHER']),
  reasonText: z.string().trim().min(3).max(500),
  recipientNote: z.string().trim().max(300).optional(),
  expiresAt: isoDate.optional(),
};
/** A filter with one amount for everyone, or CSV `phone|shopSlug,amount` (Persian digits ok). */
export const adminBatchSelectBody = z.union([
  z
    .object({
      ...batchCommon,
      filter: batchFilterSchema,
      amount: z.number().int().positive().max(1_000_000),
    })
    .strict(),
  z.object({ ...batchCommon, csv: z.string().min(1).max(2_000_000) }).strict(),
]);

export const batchInvalidRowSchema = z.object({
  line: z.number().int(),
  raw: z.string(),
  reason: z.enum(['FORMAT', 'AMOUNT', 'NOT_FOUND', 'DUPLICATE']),
});
export type BatchInvalidRow = z.infer<typeof batchInvalidRowSchema>;

export const adminBatchSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(['DRAFT', 'PREVIEWED', 'RUNNING', 'DONE', 'FAILED', 'REVERSED']),
  source: z.enum(['LIST', 'FILTER', 'CSV']),
  reasonCode: z.string(),
  reasonText: z.string(),
  recipientNote: z.string().nullable(),
  expiresAt: z.string().nullable(),
  recipients: z.number().int(),
  previewCount: z.number().int().nullable(),
  previewTotal: z.number().int().nullable(),
  doneCount: z.number().int(),
  actorUserId: z.string(),
  createdAt: z.string(),
  invalidRows: z.array(batchInvalidRowSchema),
});
export type AdminBatch = z.infer<typeof adminBatchSchema>;
export const adminBatchReverseBody = z
  .object({ reasonText: z.string().trim().min(3).max(500) })
  .strict();

const payerSchema = z.enum(['SHOP', 'USER', 'SHOP_THEN_USER']);
/** Prices and policies (docs/07 §5.1 item 9). A change never touches a job already reserved. */
export const pricingSchema = z
  .object({
    costs: z.record(z.string().regex(/^[A-Z_]+$/), z.number().int().min(0).max(100_000)),
    cacheHitCost: z.number().int().min(0).max(1000),
    tryonPayer: payerSchema,
    tryonPayerByShop: z.record(z.string().min(1), payerSchema),
    tryonShopDailyQuota: z.number().int().min(0).max(1000),
    lowBalanceAt: z.number().int().min(0).max(1_000_000),
    confirmTypingAbove: z.number().int().min(1).max(10_000_000),
    unitNameFa: z.string().trim().min(1).max(30),
    packages: z
      .array(
        z.object({
          id: z.string().min(1).max(40),
          credits: z.number().int().positive(),
          priceRial: z.string().regex(/^\d{1,18}$/),
          placeholder: z.boolean().optional(),
        }),
      )
      .max(20),
  })
  .strict();
export type Pricing = z.infer<typeof pricingSchema>;

export const autoGrantRuleSchema = z.object({
  id: z.string(),
  trigger: z.string(),
  ownerType: z.enum(['SHOP', 'USER']),
  amount: z.number().int(),
  expiresInDays: z.number().int().nullable(),
  active: z.boolean(),
  updatedBy: z.string(),
  updatedAt: z.string(),
});
export type AutoGrantRuleView = z.infer<typeof autoGrantRuleSchema>;
export const autoGrantUpdateBody = z
  .object({
    amount: z.number().int().min(0).max(1_000_000),
    expiresInDays: z.number().int().min(1).max(3650).nullable(),
    active: z.boolean(),
  })
  .strict();
/** Plan monthly credits are edited with the plans (settings, part 2); shown here read-only. */
export const autoGrantsResponse = z.object({
  rules: z.array(autoGrantRuleSchema),
  plans: z.array(
    z.object({ code: z.string(), nameFa: z.string(), monthlyCredits: z.number().int() }),
  ),
});
export type AutoGrants = z.infer<typeof autoGrantsResponse>;

// ---------- shops and users (M1.11) ----------

export const adminShopRowSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  city: z.string().nullable(),
  status: z.enum(['DRAFT', 'ACTIVE', 'SUSPENDED']),
  tryOnEnabled: z.boolean(),
  /** M3.5 (ADR 0033): White Label and its SLA tier. */
  whiteLabel: z.boolean().default(false),
  whiteLabelTermsUrl: z.string().nullable().default(null),
  whiteLabelPrivacyUrl: z.string().nullable().default(null),
  slaTier: z.enum(['NONE', 'STANDARD', 'PREMIUM']).default('NONE'),
  createdAt: z.string(),
});
export type AdminShopRow = z.infer<typeof adminShopRowSchema>;

export const adminShopDetailSchema = adminShopRowSchema.extend({
  members: z.array(
    z.object({
      userId: z.string(),
      phone: z.string(),
      name: z.string().nullable(),
      role: z.string(),
    }),
  ),
  products: z.object({
    DRAFT: z.number().int(),
    ACTIVE: z.number().int(),
    ARCHIVED: z.number().int(),
  }),
  wallet: z
    .object({
      accountId: z.string(),
      balance: z.number().int(),
      reserved: z.number().int(),
      frozen: z.boolean(),
    })
    .nullable(),
});
export type AdminShopDetail = z.infer<typeof adminShopDetailSchema>;

export const adminSuspendBody = z.object({ reason: z.string().trim().min(3).max(500) }).strict();

/** ADR 0081: sign in as a user or a shop's owner (read-only); the reason is audited. */
export const adminImpersonateBody = z
  .object({ reason: z.string().trim().min(5).max(300) })
  .strict();
export const adminImpersonateResponse = z.object({
  accessToken: z.string().min(1),
  expiresAt: z.string(),
  userId: z.string(),
  shopId: z.string().nullable(),
});
export type AdminImpersonateResponse = z.infer<typeof adminImpersonateResponse>;

/** M3.5 (ADR 0033): White Label of a shop, SUPER_ADMIN only, audited with the reason. */
export const SLA_TIERS = ['NONE', 'STANDARD', 'PREMIUM'] as const;
export const adminWhiteLabelBody = z
  .object({
    whiteLabel: z.boolean(),
    termsUrl: z
      .url({ protocol: /^https$/ })
      .max(500)
      .nullable(),
    privacyUrl: z
      .url({ protocol: /^https$/ })
      .max(500)
      .nullable(),
    slaTier: z.enum(SLA_TIERS),
    reason: z.string().trim().min(3).max(500),
  })
  .strict()
  .refine((b) => !b.whiteLabel || (b.termsUrl !== null && b.privacyUrl !== null), {
    error: 'a White Label shop shows its own terms and privacy pages',
    path: ['termsUrl'],
  });

export const adminUserRowSchema = z.object({
  id: z.string(),
  phone: z.string(),
  name: z.string().nullable(),
  platformRole: platformRoleSchema,
  totpEnrolled: z.boolean(),
  createdAt: z.string(),
});
export type AdminUserRow = z.infer<typeof adminUserRowSchema>;

export const adminUserDetailSchema = adminUserRowSchema.extend({
  shops: z.array(
    z.object({ shopId: z.string(), name: z.string(), slug: z.string(), role: z.string() }),
  ),
  wallet: z
    .object({
      accountId: z.string(),
      balance: z.number().int(),
      reserved: z.number().int(),
      frozen: z.boolean(),
    })
    .nullable(),
});
export type AdminUserDetail = z.infer<typeof adminUserDetailSchema>;

/** The console gives or takes SUPPORT only; SUPER_ADMIN is set by the server CLI (docs/07 §6). */
export const adminRoleBody = z.object({ role: z.enum(['USER', 'SUPPORT']) }).strict();

// ---------- console endpoints (web client) ----------

const walletStateSchema = z.object({
  id: z.string(),
  ownerType: z.enum(['SHOP', 'USER']),
  shopId: z.string().nullable(),
  userId: z.string().nullable(),
  balance: z.number().int(),
  reserved: z.number().int(),
  frozen: z.boolean(),
  lowBalanceAt: z.number().int(),
});
export const adminAccountDetailSchema = creditSummarySchema.extend({
  shopId: z.string().nullable(),
  userId: z.string().nullable(),
  label: z.string(),
  sublabel: z.string().nullable(),
});
export type AdminAccountDetail = z.infer<typeof adminAccountDetailSchema>;
export const batchPreviewSchema = z.object({
  count: z.number().int(),
  total: z.number().int(),
  invalid: z.array(z.unknown()),
});
const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });

export const adminCreditEndpoints = {
  overview: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/credits/overview',
    request: noBody,
    response: adminOverviewSchema,
    auth: true,
  }),
  accounts: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/credits/accounts',
    request: noBody,
    response: adminAccountPageSchema,
    auth: true,
  }),
  account: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/credits/accounts/:accountId',
    request: noBody,
    response: adminAccountDetailSchema,
    auth: true,
  }),
  ledger: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/credits/accounts/:accountId/ledger',
    request: noBody,
    response: ledgerPageSchema,
    auth: true,
  }),
  usage: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/credits/accounts/:accountId/usage',
    request: noBody,
    response: adminAccountUsageSchema,
    auth: true,
  }),
  grants: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/credits/accounts/:accountId/grants',
    request: noBody,
    response: z.object({ items: z.array(adminGrantRowSchema) }),
    auth: true,
  }),
  grant: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/credits/grants',
    request: adminGrantBody,
    response: adminGrantResponse,
    auth: true,
  }),
  reverse: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/credits/grants/:grantId/reverse',
    request: adminReverseBody,
    response: adminReverseResponse,
    auth: true,
  }),
  freeze: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/credits/accounts/:accountId/freeze',
    request: adminFreezeBody,
    response: walletStateSchema,
    auth: true,
  }),
  unfreeze: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/credits/accounts/:accountId/unfreeze',
    request: noBody,
    response: walletStateSchema,
    auth: true,
  }),
  batches: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/credits/batches',
    request: noBody,
    response: page(adminBatchSchema),
    auth: true,
  }),
  batch: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/credits/batches/:batchId',
    request: noBody,
    response: adminBatchSchema,
    auth: true,
  }),
  createBatch: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/credits/batches',
    request: adminBatchSelectBody,
    response: adminBatchSchema,
    auth: true,
  }),
  previewBatch: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/credits/batches/:batchId/preview',
    request: noBody,
    response: batchPreviewSchema,
    auth: true,
  }),
  executeBatch: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/credits/batches/:batchId/execute',
    request: noBody,
    response: adminBatchSchema,
    auth: true,
  }),
  reverseBatch: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/credits/batches/:batchId/reverse',
    request: adminBatchReverseBody,
    response: z.object({
      grants: z.number().int(),
      reversed: z.number().int(),
      notReturned: z.number().int(),
    }),
    auth: true,
  }),
  pricing: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/credits/pricing',
    request: noBody,
    response: pricingSchema,
    auth: true,
  }),
  setPricing: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/credits/pricing',
    request: pricingSchema,
    response: pricingSchema,
    auth: true,
  }),
  autoGrants: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/credits/auto-grants',
    request: noBody,
    response: autoGrantsResponse,
    auth: true,
  }),
  updateAutoGrant: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/credits/auto-grants/:ruleId',
    request: autoGrantUpdateBody,
    response: autoGrantRuleSchema,
    auth: true,
  }),
  stepUp: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/auth/step-up',
    request: z.object({ code: totpCodeSchema }),
    response: z.object({ validUntil: z.string() }),
    auth: true,
  }),
};

export const adminDirectoryEndpoints = {
  shops: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/shops',
    request: noBody,
    response: page(adminShopRowSchema),
    auth: true,
  }),
  shop: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/shops/:shopId',
    request: noBody,
    response: adminShopDetailSchema,
    auth: true,
  }),
  suspend: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/shops/:shopId/suspend',
    request: adminSuspendBody,
    response: adminShopRowSchema,
    auth: true,
  }),
  unsuspend: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/shops/:shopId/unsuspend',
    request: adminSuspendBody,
    response: adminShopRowSchema,
    auth: true,
  }),
  impersonateShop: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/shops/:shopId/impersonate',
    request: adminImpersonateBody,
    response: adminImpersonateResponse,
    auth: true,
  }),
  impersonateUser: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/users/:userId/impersonate',
    request: adminImpersonateBody,
    response: adminImpersonateResponse,
    auth: true,
  }),
  whiteLabel: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/shops/:shopId/white-label',
    request: adminWhiteLabelBody,
    response: adminShopRowSchema,
    auth: true,
  }),
  users: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/users',
    request: noBody,
    response: page(adminUserRowSchema),
    auth: true,
  }),
  user: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/users/:userId',
    request: noBody,
    response: adminUserDetailSchema,
    auth: true,
  }),
  setRole: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/users/:userId/role',
    request: adminRoleBody,
    response: adminUserRowSchema,
    auth: true,
  }),
};
