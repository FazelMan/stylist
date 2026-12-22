import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

/**
 * ADR 0075: outbound proxies run by the egress service (sing-box). The link is write-only: it
 * goes to Vault and only the type and host:port come back.
 */

export const EGRESS_TYPES = [
  'vless',
  'vmess',
  'trojan',
  'shadowsocks',
  'hysteria2',
  'tuic',
  'wireguard',
  'ssh',
  'socks',
  'http',
] as const;
export const egressTypeSchema = z.enum(EGRESS_TYPES);
export type EgressType = z.infer<typeof egressTypeSchema>;

/**
 * Sites every proxy is checked against (any HTTP answer but 403/502/504 counts as open; for APInex
 * a 403 too, because it refuses every request without a key and the check sends none).
 */
export const EGRESS_TARGETS = [
  { key: 'apinex', url: 'https://api.apinex.bond/v1/models', title: 'APInex' },
  { key: 'openrouter', url: 'https://openrouter.ai/api/v1/models', title: 'OpenRouter' },
  { key: 'huggingface', url: 'https://huggingface.co/api/whoami-v2', title: 'Hugging Face' },
  { key: 'gstatic', url: 'https://www.gstatic.com/generate_204', title: 'Google' },
] as const;

const proxyName = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[\p{L}\p{N} ._-]+$/u);
/** A share link, a wg-quick file, or sing-box outbound JSON. */
const proxyLink = z.string().trim().min(8).max(8000);

const targetResult = z.object({
  target: z.string(),
  ok: z.boolean(),
  status: z.number().int().nullable(),
  ms: z.number().int().nullable(),
  error: z.string().nullable(),
});
const sample = z.object({
  at: z.string(),
  ok: z.number().int(),
  total: z.number().int(),
  ms: z.number().int().nullable(),
});

export const egressProxySchema = z.object({
  id: z.string(),
  name: z.string(),
  type: egressTypeSchema,
  host: z.string(),
  port: z.number().int(),
  autoEnabled: z.boolean(),
  /** The proxy manual mode uses. */
  active: z.boolean(),
  /** Traffic goes through it now. */
  inUse: z.boolean(),
  configError: z.string().nullable(),
  health: z
    .object({
      checkedAt: z.string(),
      okCount: z.number().int(),
      targetCount: z.number().int(),
      latencyMs: z.number().int().nullable(),
      error: z.string().nullable(),
      /** Share of open targets over the stored samples, 0–100. */
      stability: z.number().int().nullable(),
      targets: z.array(targetResult),
      samples: z.array(sample),
    })
    .nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EgressProxy = z.infer<typeof egressProxySchema>;

export const egressSwitchSchema = z.object({
  at: z.string(),
  fromId: z.string().nullable(),
  fromName: z.string().nullable(),
  toId: z.string().nullable(),
  toName: z.string().nullable(),
  reason: z.string(),
});

export const egressDnsSetSchema = z.object({
  id: z.string(),
  name: z.string(),
  servers: z.array(z.string()),
  active: z.boolean(),
});
export type EgressDnsSet = z.infer<typeof egressDnsSetSchema>;

export const egressOverviewSchema = z.object({
  vault: z.enum(['ok', 'unavailable']),
  mode: z.enum(['AUTO', 'MANUAL']),
  /** null = direct (no proxy). */
  selectedProxyId: z.string().nullable(),
  selectedName: z.string().nullable(),
  selectedAt: z.string().nullable(),
  selectedReason: z.string().nullable(),
  heartbeatAt: z.string().nullable(),
  /** No heartbeat for 90 s: the egress service is not running. */
  stale: z.boolean(),
  checkRequestedAt: z.string().nullable(),
  lastCheckAt: z.string().nullable(),
  proxies: z.array(egressProxySchema),
  switches: z.array(egressSwitchSchema),
  dnsSets: z.array(egressDnsSetSchema),
  targets: z.array(z.object({ key: z.string(), url: z.string(), title: z.string() })),
});
export type EgressOverview = z.infer<typeof egressOverviewSchema>;

export const egressAddSchema = z
  .object({ name: proxyName, link: proxyLink, autoEnabled: z.boolean().default(true) })
  .strict();
export type EgressAdd = z.input<typeof egressAddSchema>;
export const egressUpdateSchema = z
  .object({
    name: proxyName.optional(),
    link: proxyLink.optional(),
    autoEnabled: z.boolean().optional(),
  })
  .strict();
export type EgressUpdate = z.infer<typeof egressUpdateSchema>;
export const egressModeSchema = z
  .object({ mode: z.enum(['AUTO', 'MANUAL']), proxyId: z.string().nullable().optional() })
  .strict();
export type EgressMode = z.infer<typeof egressModeSchema>;

const dnsServer = z
  .string()
  .trim()
  .regex(/^(\d{1,3}\.){3}\d{1,3}(:\d{1,5})?$/);
export const egressDnsAddSchema = z
  .object({ name: proxyName, servers: z.array(dnsServer).min(1).max(4) })
  .strict();

const proxyPath = '/v1/admin/egress/proxies/:id';
export const egressEndpoints = {
  overview: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/egress',
    request: noBody,
    response: egressOverviewSchema,
    auth: true,
  }),
  add: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/egress/proxies',
    request: egressAddSchema,
    response: egressProxySchema,
    auth: true,
  }),
  update: defineEndpoint({
    method: 'PATCH',
    path: proxyPath,
    request: egressUpdateSchema,
    response: egressProxySchema,
    auth: true,
  }),
  remove: defineEndpoint({
    method: 'DELETE',
    path: proxyPath,
    request: noBody,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
  mode: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/egress/mode',
    request: egressModeSchema,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
  check: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/egress/check',
    request: noBody,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
  dnsAdd: defineEndpoint({
    method: 'POST',
    path: '/v1/admin/egress/dns',
    request: egressDnsAddSchema,
    response: egressDnsSetSchema,
    auth: true,
  }),
  dnsActivate: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/egress/dns/:id/active',
    request: z.object({ active: z.boolean() }).strict(),
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
  dnsRemove: defineEndpoint({
    method: 'DELETE',
    path: '/v1/admin/egress/dns/:id',
    request: noBody,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
};
