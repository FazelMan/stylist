import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';
import { SLUG_PATTERN } from './slug';

// Subdomains and custom domains of a storefront (phase-2 M2.6, ADR 0025).

/** Subdomains of the platform domain that never name a shop. */
export const RESERVED_SUBDOMAINS: ReadonlySet<string> = new Set([
  'www',
  'app',
  'api',
  'admin',
  'panel',
  'dashboard',
  'static',
  'media',
  'cdn',
  'mail',
  'shop',
  'shops',
]);

/** TXT record that proves ownership of a custom domain: `_stylist.{host}` = this value. */
export const DOMAIN_TXT_PREFIX = '_stylist';
export const domainTxtValue = (token: string): string => `stylist-verify=${token}`;

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/**
 * Lower-cases a host and drops a scheme, path, port and trailing dot. Returns null for anything
 * that is not a plain DNS name with at least two labels (IP addresses and `localhost` included).
 */
export function normalizeHostname(input: string): string | null {
  let h = input.trim().toLowerCase();
  h = h.replace(/^[a-z]+:\/\//, '');
  h = h.split('/')[0] ?? '';
  h = h.replace(/:\d+$/, '').replace(/\.$/, '');
  if (h.length === 0 || h.length > 253) return null;
  const labels = h.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null;
  if (/^\d+$/.test(labels[labels.length - 1] ?? '')) return null; // IPv4
  return h;
}

export type StorefrontHost =
  { kind: 'platform' } | { kind: 'subdomain'; slug: string } | { kind: 'custom'; hostname: string };

/**
 * What a request's Host names: the platform itself, a shop subdomain of `rootDomain`, or another
 * host that may be a shop's custom domain. Without a root domain every host is the platform.
 */
export function classifyHost(host: string, rootDomain: string | null | undefined): StorefrontHost {
  const root = rootDomain ? normalizeHostname(rootDomain) : null;
  const h = normalizeHostname(host);
  if (!root || !h || h === root) return { kind: 'platform' };
  if (h.endsWith(`.${root}`)) {
    const sub = h.slice(0, -(root.length + 1));
    if (!sub.includes('.') && !RESERVED_SUBDOMAINS.has(sub) && SLUG_PATTERN.test(sub)) {
      return { kind: 'subdomain', slug: sub };
    }
    return { kind: 'platform' };
  }
  return { kind: 'custom', hostname: h };
}

/** Paths a shop host serves as they are (sign-in, account, payment, legal, try-on, links). */
const PASS_THROUGH = ['/login', '/account', '/pay', '/legal', '/tryon', '/shops', '/s'];

/**
 * Where a request on a shop host (subdomain or custom domain) goes inside the app: `/` is the
 * shop page, `/p/x` its product, and so on. Returns null when the path is served as it is.
 */
export function storefrontRewritePath(pathname: string, slug: string): string | null {
  if (PASS_THROUGH.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;
  return pathname === '/' ? `/s/${slug}` : `/s/${slug}${pathname}`;
}

export const domainHostnameSchema = z
  .string()
  .max(260)
  .transform((v, ctx) => {
    const h = normalizeHostname(v);
    if (h === null) {
      ctx.addIssue({ code: 'custom', message: 'DOMAIN_INVALID' });
      return z.NEVER;
    }
    return h;
  });

export const shopDomainViewSchema = z.object({
  hostname: z.string(),
  verified: z.boolean(),
  verifiedAt: z.string().nullable(),
  /** DNS records the seller adds at their registrar. */
  txtName: z.string(),
  txtValue: z.string(),
  cnameTarget: z.string().nullable(),
});
export type ShopDomainView = z.infer<typeof shopDomainViewSchema>;

export const shopDomainResponse = z.object({
  domain: shopDomainViewSchema.nullable(),
  /** `{slug}.{root}` when the platform has a storefront root domain. */
  subdomain: z.string().nullable(),
});

export const domainEndpoints = {
  get: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/:shopId/domain',
    request: noBody,
    response: shopDomainResponse,
    auth: true,
  }),
  put: defineEndpoint({
    method: 'PUT',
    path: '/v1/shops/:shopId/domain',
    request: z.object({ hostname: domainHostnameSchema }),
    response: shopDomainResponse,
    auth: true,
  }),
  remove: defineEndpoint({
    method: 'DELETE',
    path: '/v1/shops/:shopId/domain',
    request: noBody,
    response: z.undefined(),
    auth: true,
  }),
  verify: defineEndpoint({
    method: 'POST',
    path: '/v1/shops/:shopId/domain/verify',
    request: z.object({}),
    response: shopDomainResponse,
    auth: true,
  }),
  /** The web proxy and the TLS `ask` hook: 200 with the slug, or 404. */
  resolve: defineEndpoint({
    method: 'GET',
    path: '/v1/public/domains',
    request: noBody,
    response: z.object({ slug: z.string() }),
    auth: false,
  }),
} as const;
