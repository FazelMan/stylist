import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

// ---------- credits (docs/07), plans and payments (docs/02 Plan, Subscription, Payment) ----------

export const ledgerKindSchema = z.enum([
  'PURCHASE',
  'PLAN_MONTHLY',
  'AUTO_GRANT',
  'ADMIN_GRANT',
  'ADMIN_DEDUCT',
  'RESERVE',
  'CAPTURE',
  'RELEASE',
  'EXPIRE',
  'REVERSAL',
  'REFUND',
]);
export type LedgerKind = z.infer<typeof ledgerKindSchema>;
export const lotSourceSchema = z.enum([
  'PURCHASE',
  'PLAN_MONTHLY',
  'AUTO_GRANT',
  'ADMIN_GRANT',
  'REFUND',
]);
export const grantReasonSchema = z.enum([
  'PROMO',
  'COMPENSATION',
  'PARTNERSHIP',
  'TEST',
  'CORRECTION',
  'OTHER',
]);

/** Rial amounts travel as decimal strings (BigInt; CLAUDE.md rule 4). Toman only in the UI. */
export const rialStringSchema = z.string().regex(/^\d{1,18}$/);

export const creditSummarySchema = z.object({
  accountId: z.string(),
  ownerType: z.enum(['SHOP', 'USER']),
  balance: z.number().int(),
  reserved: z.number().int(),
  available: z.number().int(),
  frozen: z.boolean(),
  lowBalanceAt: z.number().int(),
  nextExpiry: z.object({ amount: z.number().int(), expiresAt: z.string() }).nullable(),
  lots: z.array(
    z.object({
      id: z.string(),
      source: lotSourceSchema,
      amount: z.number().int(),
      remaining: z.number().int(),
      expiresAt: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  usageByType: z.array(z.object({ type: z.string(), credits: z.number().int() })),
  usageByDay: z.array(z.object({ day: z.string(), credits: z.number().int() })),
  /** Active plan of the wallet (shop wallets), or null. */
  plan: z
    .object({
      code: z.string(),
      nameFa: z.string(),
      discountPct: z.number().int(),
      endsAt: z.string(),
    })
    .nullable(),
});
export type CreditSummary = z.infer<typeof creditSummarySchema>;

export const ledgerEntrySchema = z.object({
  id: z.string(),
  kind: ledgerKindSchema,
  amount: z.number().int(),
  jobId: z.string().nullable(),
  paymentId: z.string().nullable(),
  grantId: z.string().nullable(),
  balanceAfter: z.number().int(),
  reservedAfter: z.number().int(),
  noteFa: z.string().nullable(),
  createdAt: z.string(),
});
export type LedgerEntry = z.infer<typeof ledgerEntrySchema>;
export const ledgerPageSchema = z.object({
  items: z.array(ledgerEntrySchema),
  nextCursor: z.string().nullable(),
});

export const creditPackageSchema = z.object({
  id: z.string().min(1).max(40),
  credits: z.number().int().positive(),
  priceRial: rialStringSchema,
  placeholder: z.boolean().optional(),
});
export type CreditPackage = z.infer<typeof creditPackageSchema>;

export const planSchema = z.object({
  code: z.string(),
  nameFa: z.string(),
  priceRialMonthly: rialStringSchema,
  monthlyCredits: z.number().int(),
  discountPct: z.number().int(),
  placeholder: z.boolean(),
});
export type PlanView = z.infer<typeof planSchema>;
export const plansResponse = z.object({
  gateway: z.enum(['fake', 'none', 'zarinpal']).optional(),
  plans: z.array(planSchema),
  packages: z.array(creditPackageSchema),
});

/** Shops buy a package or a plan (OWNER only, Q122); users buy packages. */
export const shopPaymentBody = z.union([
  z.object({ packageId: z.string().min(1).max(40) }).strict(),
  z.object({ planCode: z.string().min(1).max(20) }).strict(),
]);
export const userPaymentBody = z.object({ packageId: z.string().min(1).max(40) }).strict();
export const startPaymentResponse = z.object({ paymentId: z.string(), redirectUrl: z.string() });

export const fakePaymentView = z.object({
  authority: z.string(),
  amountRial: rialStringSchema,
  state: z.enum(['PENDING', 'PAID', 'CANCELED']),
});
export const fakeCompleteBody = z.object({ result: z.enum(['OK', 'NOK']) });
export const fakeCompleteResponse = z.object({ callbackUrl: z.string() });

/** SSE event `credits.changed` of GET /v1/credits/stream. */
export const creditsChangedEvent = z.object({
  accountId: z.string(),
  ownerType: z.enum(['SHOP', 'USER']),
  shopId: z.string().nullable(),
  balance: z.number().int(),
  reserved: z.number().int(),
  available: z.number().int(),
  frozen: z.boolean(),
});
export type CreditsChanged = z.infer<typeof creditsChangedEvent>;

export const creditEndpoints = {
  shopSummary: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/:shopId/credits',
    request: noBody,
    response: creditSummarySchema,
    auth: true,
  }),
  shopLedger: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/:shopId/credits/ledger',
    request: noBody,
    response: ledgerPageSchema,
    auth: true,
  }),
  mySummary: defineEndpoint({
    method: 'GET',
    path: '/v1/me/credits',
    request: noBody,
    response: creditSummarySchema,
    auth: true,
  }),
  myLedger: defineEndpoint({
    method: 'GET',
    path: '/v1/me/credits/ledger',
    request: noBody,
    response: ledgerPageSchema,
    auth: true,
  }),
  plans: defineEndpoint({
    method: 'GET',
    path: '/v1/plans',
    request: noBody,
    response: plansResponse,
    auth: false,
  }),
  shopPayment: defineEndpoint({
    method: 'POST',
    path: '/v1/shops/:shopId/payments',
    request: shopPaymentBody,
    response: startPaymentResponse,
    auth: true,
  }),
  myPayment: defineEndpoint({
    method: 'POST',
    path: '/v1/me/payments',
    request: userPaymentBody,
    response: startPaymentResponse,
    auth: true,
  }),
  /** Development only (FakeGateway, Q117). */
  fakePayment: defineEndpoint({
    method: 'GET',
    path: '/v1/payments/fake/:authority',
    request: noBody,
    response: fakePaymentView,
    auth: false,
  }),
  fakeComplete: defineEndpoint({
    method: 'POST',
    path: '/v1/payments/fake/:authority/complete',
    request: fakeCompleteBody,
    response: fakeCompleteResponse,
    auth: false,
  }),
  /** text/event-stream (`credits.changed`); read with fetch, not EventSource (Q91). */
  stream: defineEndpoint({
    method: 'GET',
    path: '/v1/credits/stream',
    request: noBody,
    response: creditsChangedEvent,
    auth: true,
  }),
} as const;

// ---------- admin credits API (docs/07 §5–6; API only in M1.6, UI in M1.11: Q113) ----------

const reasonTextSchema = z.string().trim().min(3).max(500);
const ownerSchema = z.union([
  z.object({ shopId: z.string().min(1) }),
  z.object({ userId: z.string().min(1) }),
]);

export const adminGrantBody = z
  .object({
    shopId: z.string().min(1).optional(),
    userId: z.string().min(1).optional(),
    direction: z.enum(['GRANT', 'DEDUCT']),
    amount: z.number().int().positive().max(1_000_000),
    reasonCode: grantReasonSchema,
    reasonText: reasonTextSchema,
    recipientNote: z.string().trim().max(300).optional(),
    expiresAt: z.iso.datetime().optional(),
    /** In-app notification to the recipient (shop owners or the user), and optionally an SMS. */
    notify: z.boolean().optional(),
    notifySms: z.boolean().optional(),
  })
  .strict()
  .refine((b) => (b.shopId === undefined) !== (b.userId === undefined), {
    error: 'exactly one of shopId and userId',
    path: ['shopId'],
  });
export const adminGrantResponse = z.object({
  grantId: z.string(),
  lotId: z.string().nullable(),
  accountId: z.string(),
});
export const adminReverseBody = z.object({ reasonText: reasonTextSchema }).strict();
export const adminReverseResponse = z.object({
  reversed: z.number().int(),
  notReturned: z.number().int(),
});
export const adminFreezeBody = z.object({ reason: reasonTextSchema }).strict();
export const adminBatchBody = z
  .object({
    name: z.string().trim().min(2).max(100),
    recipients: z
      .array(z.object({ owner: ownerSchema, amount: z.number().int().positive().max(1_000_000) }))
      .min(1)
      .max(100_000),
    reasonCode: grantReasonSchema,
    reasonText: reasonTextSchema,
    recipientNote: z.string().trim().max(300).optional(),
    expiresAt: z.iso.datetime().optional(),
  })
  .strict();
export const stepUpBody = z.object({ code: z.string().regex(/^\d{6}$/) }).strict();
export const stepUpResponse = z.object({ validUntil: z.string() });
