import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

/**
 * Dev panel (ADR 0023): development only. A phone listed in DEV_PANEL_PHONES switches its own
 * platform role and its role in a dev test shop, and reads its console TOTP code. The API does
 * not load this module when NODE_ENV=production.
 */

export const DEV_PLATFORM_ROLES = ['USER', 'SUPPORT', 'SUPER_ADMIN'] as const;
export const DEV_SHOP_ROLES = ['OWNER', 'EDITOR', 'VIEWER', 'NONE'] as const;
export type DevShopRole = (typeof DEV_SHOP_ROLES)[number];

export const devConfigSchema = z.object({
  /** E.164 phones allowed on the dev panel (for the quick login button). */
  phones: z.array(z.string()),
});

export const devStateSchema = z.object({
  phone: z.string(),
  platformRole: z.enum(DEV_PLATFORM_ROLES),
  totpEnrolled: z.boolean(),
  shop: z.object({
    id: z.string(),
    slug: z.string(),
    name: z.string(),
    status: z.string(),
    myRole: z.enum(DEV_SHOP_ROLES),
  }),
  /** Other shops the tester belongs to (created through the normal panel). */
  otherShops: z.array(
    z.object({ id: z.string(), slug: z.string(), name: z.string(), role: z.string() }),
  ),
});
export type DevState = z.infer<typeof devStateSchema>;

export const devPlatformRoleBody = z.object({ role: z.enum(DEV_PLATFORM_ROLES) }).strict();
export const devShopRoleBody = z.object({ role: z.enum(DEV_SHOP_ROLES) }).strict();
export const devTotpSchema = z.object({ code: z.string(), secondsLeft: z.number().int() });

export const devEndpoints = {
  config: defineEndpoint({
    method: 'GET',
    path: '/v1/dev/panel/config',
    request: noBody,
    response: devConfigSchema,
    auth: false,
  }),
  state: defineEndpoint({
    method: 'GET',
    path: '/v1/dev/panel',
    request: noBody,
    response: devStateSchema,
    auth: true,
  }),
  platformRole: defineEndpoint({
    method: 'POST',
    path: '/v1/dev/panel/platform-role',
    request: devPlatformRoleBody,
    response: devStateSchema,
    auth: true,
  }),
  shopRole: defineEndpoint({
    method: 'POST',
    path: '/v1/dev/panel/shop-role',
    request: devShopRoleBody,
    response: devStateSchema,
    auth: true,
  }),
  totp: defineEndpoint({
    method: 'POST',
    path: '/v1/dev/panel/totp',
    request: noBody,
    response: devTotpSchema,
    auth: true,
  }),
} as const;
