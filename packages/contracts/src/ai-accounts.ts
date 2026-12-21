import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

/**
 * ADR 0075: provider accounts for the Model Router. The key never leaves Vault through this API:
 * it is accepted on add/rotate and only a masked form (`sk-ap…299d`) comes back.
 */

/** Providers the platform can hold accounts for. A new provider needs a worker adapter first. */
export const AI_PROVIDERS = {
  apinex: {
    title: 'APInex',
    description:
      'اشتراک (مدل‌های free/) و کیف پول دلاری برای مدل‌های پولی؛ هر حساب سقف RPM خودش را دارد.',
    balance: true,
  },
  openrouter: {
    title: 'OpenRouter',
    description: 'اعتبار دلاری؛ فقط برای کارهایی که عکس شخصی ندارند (ADR 0011).',
    balance: true,
  },
} as const;
export type AiProvider = keyof typeof AI_PROVIDERS;
export const aiProviderSchema = z.enum(Object.keys(AI_PROVIDERS) as [AiProvider, ...AiProvider[]]);

export const AI_ACCOUNT_HEALTH = [
  'ok',
  'low',
  'empty',
  'quota',
  'invalid',
  'error',
  'unknown',
] as const;
export const aiAccountHealthSchema = z.enum(AI_ACCOUNT_HEALTH);
export type AiAccountHealth = z.infer<typeof aiAccountHealthSchema>;

export const aiAccountStrategySchema = z.enum(['PRIORITY', 'ROUND_ROBIN']);
export type AiAccountStrategy = z.infer<typeof aiAccountStrategySchema>;

/** API key as pasted: printable ASCII, no spaces. */
const apiKey = z
  .string()
  .trim()
  .regex(/^[!-~]{16,512}$/);
const accountName = z.string().trim().min(1).max(60);
const usage = z.object({
  calls: z.number().int(),
  ok: z.number().int(),
  failed: z.number().int(),
});

export const aiAccountSchema = z.object({
  id: z.string(),
  provider: aiProviderSchema,
  name: z.string(),
  priority: z.number().int(),
  enabled: z.boolean(),
  pausedUntil: z.string().nullable(),
  pauseReason: z.string().nullable(),
  maskedKey: z.string(),
  health: aiAccountHealthSchema,
  healthMessage: z.string().nullable(),
  freeUsable: z.boolean().nullable(),
  paidUsable: z.boolean().nullable(),
  /** Millionths of a US dollar, as the provider reports them. */
  balanceMicroUsd: z.number().int().nullable(),
  reservedMicroUsd: z.number().int().nullable(),
  spentMicroUsd: z.number().int().nullable(),
  rpm: z.number().int().nullable(),
  plan: z.string().nullable(),
  planExpiresAt: z.string().nullable(),
  quotaLimit: z.number().nullable(),
  quotaRemaining: z.number().nullable(),
  quotaResetsAt: z.string().nullable(),
  checkedAt: z.string().nullable(),
  lastOkAt: z.string().nullable(),
  lastFailAt: z.string().nullable(),
  cooldownUntil: z.string().nullable(),
  cooldownReason: z.string().nullable(),
  freeCooldownUntil: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  usage24h: usage,
  usage7d: usage,
});
export type AiAccount = z.infer<typeof aiAccountSchema>;

export const aiProviderViewSchema = z.object({
  provider: aiProviderSchema,
  title: z.string(),
  description: z.string(),
  strategy: aiAccountStrategySchema,
  lowBalanceMicroUsd: z.number().int(),
  /** No account in the table and an env key: the router still uses the env key. */
  envFallback: z.boolean(),
  accounts: z.array(aiAccountSchema),
  ready: z.number().int(),
  totalBalanceMicroUsd: z.number().int().nullable(),
  totalRpm: z.number().int().nullable(),
});
export type AiProviderView = z.infer<typeof aiProviderViewSchema>;

export const aiAccountsDashboardSchema = z.object({
  vault: z.enum(['ok', 'unavailable']),
  checkIntervalMinutes: z.number().int(),
  lastSweepAt: z.string().nullable(),
  providers: z.array(aiProviderViewSchema),
});
export type AiAccountsDashboard = z.infer<typeof aiAccountsDashboardSchema>;

export const aiAccountAddSchema = z
  .object({ provider: aiProviderSchema, name: accountName, key: apiKey })
  .strict();
export type AiAccountAdd = z.infer<typeof aiAccountAddSchema>;

export const aiAccountUpdateSchema = z
  .object({
    name: accountName.optional(),
    enabled: z.boolean().optional(),
    /** Pause until (ISO) or null to resume; at most 30 days ahead. */
    pausedUntil: z.iso.datetime().nullable().optional(),
    pauseReason: z.string().trim().max(200).nullable().optional(),
  })
  .strict();
export type AiAccountUpdate = z.infer<typeof aiAccountUpdateSchema>;

export const aiAccountKeySchema = z.object({ key: apiKey }).strict();
export const aiAccountOrderSchema = z
  .object({ provider: aiProviderSchema, ids: z.array(z.string().min(1)).min(1).max(64) })
  .strict();
export const aiProviderPolicySchema = z
  .object({
    strategy: aiAccountStrategySchema,
    lowBalanceMicroUsd: z.number().int().min(0).max(1_000_000_000),
  })
  .strict();
export type AiProviderPolicy = z.infer<typeof aiProviderPolicySchema>;

const accountPath = '/v1/admin/ai-accounts/:id';
export const aiAccountsEndpoints = {
  dashboard: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/ai-accounts',
    request: noBody,
    response: aiAccountsDashboardSchema,
    auth: true,
  }),
  add: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/ai-accounts',
    request: aiAccountAddSchema,
    response: aiAccountSchema,
    auth: true,
  }),
  update: defineEndpoint({
    method: 'PATCH',
    path: accountPath,
    request: aiAccountUpdateSchema,
    response: aiAccountSchema,
    auth: true,
  }),
  rotateKey: defineEndpoint({
    method: 'PUT',
    path: `${accountPath}/key`,
    request: aiAccountKeySchema,
    response: aiAccountSchema,
    auth: true,
  }),
  check: defineEndpoint({
    method: 'POST',
    path: `${accountPath}/check`,
    request: noBody,
    response: aiAccountSchema,
    auth: true,
  }),
  checkAll: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/ai-accounts/check-all',
    request: noBody,
    response: z.object({ checked: z.number().int() }),
    auth: true,
  }),
  remove: defineEndpoint({
    method: 'DELETE',
    path: accountPath,
    request: noBody,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
  reorder: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/ai-accounts/order',
    request: aiAccountOrderSchema,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
  policy: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/ai-providers/:provider/policy',
    request: aiProviderPolicySchema,
    response: aiProviderPolicySchema,
    auth: true,
  }),
};

/** Masked form shown in the console: first 5 and last 4 characters (`****` when short). */
export function maskKey(key: string): string {
  return key.length <= 12 ? '****' : `${key.slice(0, 5)}…${key.slice(-4)}`;
}
