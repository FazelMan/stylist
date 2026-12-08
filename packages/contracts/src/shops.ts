import { z } from 'zod';
import { phoneSchema } from './common';
import { defineEndpoint, emptyResponse, noBody } from './endpoint';
import { messengerTypeSchema, normalizeChannelValue } from './messenger';
import { SLUG_PATTERN, checkSlug } from './slug';
import { marketSchema } from './markets';

export const shopRoleSchema = z.enum(['OWNER', 'EDITOR', 'VIEWER']);
export type ShopRoleName = z.infer<typeof shopRoleSchema>;
export const shopStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'SUSPENDED']);

/** Lower-cases and validates a slug; the message is the domain error code. */
export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .superRefine((slug, ctx) => {
    const problem = checkSlug(slug);
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  });

const nameSchema = z.string().trim().min(2).max(60);
const brandColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .transform((v) => v.toUpperCase());

export const shopSchema = z.object({
  id: z.string(),
  slug: z.string().regex(SLUG_PATTERN),
  name: z.string(),
  logoUrl: z.string().nullable(),
  brandColor: z.string().nullable(),
  bio: z.string().nullable(),
  city: z.string().nullable(),
  status: shopStatusSchema,
  showAiBadgeOnProductPhotos: z.boolean(),
  /** M1.9 task 1: shopper try-on settings. */
  tryOnEnabled: z.boolean(),
  tryOnMonthlyCap: z.number().int(),
  tryOnShowCount: z.boolean(),
  /** M2.6: cart and order on the storefront (ADR 0025). */
  checkoutEnabled: z.boolean(),
  /** M2.8: photo-order A/B test on product pages (ADR 0027). */
  imageAbTest: z.boolean(),
  /** M3.3: «اجازه ثبت سفارش و مرجوعی برای تحلیل سایز» (ADR 0031). */
  returnsConsent: z.boolean(),
  /** M3.3: size-advice A/B test; half of the shoppers see no size advisor. */
  adviceExperiment: z.boolean(),
  /** M3.5: White Label (set by the platform console only; ADR 0033). */
  whiteLabel: z.boolean().default(false),
  whiteLabelTermsUrl: z.string().nullable().default(null),
  whiteLabelPrivacyUrl: z.string().nullable().default(null),
  /** M3.7: the shop's regional market (set by the platform console only; ADR 0035). */
  market: marketSchema.default('IR'),
  /** Role of the calling user in this shop. */
  role: shopRoleSchema,
});
export type ShopView = z.infer<typeof shopSchema>;

export const createShopBody = z.object({ name: nameSchema, slug: slugSchema });

export const updateShopBody = z
  .object({
    name: nameSchema,
    slug: slugSchema,
    brandColor: brandColorSchema.nullable(),
    bio: z.string().trim().max(300).nullable(),
    city: z.string().trim().max(40).nullable(),
    showAiBadgeOnProductPhotos: z.boolean(),
    tryOnEnabled: z.boolean(),
    tryOnMonthlyCap: z.number().int().min(0).max(100_000),
    tryOnShowCount: z.boolean(),
    checkoutEnabled: z.boolean(),
    /** M2.8: original-first vs AI-first photo order on product pages (ADR 0027). */
    imageAbTest: z.boolean(),
    /** M3.3 (ADR 0031): consent to record order and return events for size analysis. */
    returnsConsent: z.boolean(),
    /** M3.3: size-advice A/B test (needs `returnsConsent` to be measured). */
    adviceExperiment: z.boolean(),
  })
  .partial();

export const slugAvailabilityResponse = z.object({
  slug: z.string(),
  available: z.boolean(),
  reason: z.enum(['SHOP_SLUG_INVALID', 'SHOP_SLUG_RESERVED', 'SHOP_SLUG_TAKEN']).optional(),
  suggestions: z.array(z.string()),
});

export const memberSchema = z.object({
  userId: z.string(),
  phone: z.string(),
  name: z.string().nullable(),
  role: shopRoleSchema,
});
export type MemberView = z.infer<typeof memberSchema>;

/** Decision Q53: members are invited as EDITOR or VIEWER; a shop has exactly one OWNER. */
export const inviteMemberBody = z.object({
  phone: phoneSchema,
  role: z.enum(['EDITOR', 'VIEWER']),
});

export const MAX_CHANNELS = 10;

export const channelSchema = z.object({
  id: z.string(),
  type: messengerTypeSchema,
  value: z.string(),
  enabled: z.boolean(),
  position: z.number().int(),
  link: z.string(),
});
export type ChannelView = z.infer<typeof channelSchema>;

/** One channel as typed by the seller; `value` is normalized (Q54) or rejected. */
export const channelInputSchema = z
  .object({
    type: messengerTypeSchema,
    value: z.string().max(200),
    enabled: z.boolean().default(true),
  })
  .transform((c, ctx) => {
    const value = normalizeChannelValue(c.type, c.value);
    if (value === null) {
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'CHANNEL_VALUE_INVALID' });
      return z.NEVER;
    }
    return { ...c, value };
  });

/** Full replacement of the channel list; the array order is the display order (Q55). */
export const putChannelsBody = z.object({
  channels: z
    .array(channelInputSchema)
    .max(MAX_CHANNELS, 'CHANNEL_LIMIT')
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((c, i) => {
        const key = `${c.type}:${c.value.toLowerCase()}`;
        if (seen.has(key)) {
          ctx.addIssue({ code: 'custom', path: [i, 'value'], message: 'CHANNEL_DUPLICATE' });
        }
        seen.add(key);
      });
    }),
});

const shopPath = '/v1/shops/:shopId';

export const shopEndpoints = {
  create: defineEndpoint({
    method: 'POST',
    path: '/v1/shops',
    request: createShopBody,
    response: shopSchema,
    auth: true,
  }),
  mine: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/mine',
    request: noBody,
    response: z.object({ shops: z.array(shopSchema) }),
    auth: true,
  }),
  slugAvailability: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/slug-availability', // ?slug=
    request: noBody,
    response: slugAvailabilityResponse,
    auth: true,
  }),
  get: defineEndpoint({
    method: 'GET',
    path: shopPath,
    request: noBody,
    response: shopSchema,
    auth: true,
  }),
  update: defineEndpoint({
    method: 'PATCH',
    path: shopPath,
    request: updateShopBody,
    response: shopSchema,
    auth: true,
  }),
  /** multipart/form-data with one `file` field (PNG, JPEG or WebP, at most 2 MB; Q51). */
  uploadLogo: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/logo`,
    request: noBody,
    response: shopSchema,
    auth: true,
  }),
  /** Decision Q72: DRAFT → ACTIVE (needs an enabled channel); OWNER only. */
  publish: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/publish`,
    request: noBody,
    response: shopSchema,
    auth: true,
  }),
  unpublish: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/unpublish`,
    request: noBody,
    response: shopSchema,
    auth: true,
  }),
  deleteLogo: defineEndpoint({
    method: 'DELETE',
    path: `${shopPath}/logo`,
    request: noBody,
    response: shopSchema,
    auth: true,
  }),
  members: defineEndpoint({
    method: 'GET',
    path: `${shopPath}/members`,
    request: noBody,
    response: z.object({ members: z.array(memberSchema) }),
    auth: true,
  }),
  inviteMember: defineEndpoint({
    method: 'POST',
    path: `${shopPath}/members`,
    request: inviteMemberBody,
    response: memberSchema,
    auth: true,
  }),
  removeMember: defineEndpoint({
    method: 'DELETE',
    path: `${shopPath}/members/:userId`,
    request: noBody,
    response: emptyResponse, // 204
    auth: true,
  }),
  channels: defineEndpoint({
    method: 'GET',
    path: `${shopPath}/channels`,
    request: noBody,
    response: z.object({ channels: z.array(channelSchema) }),
    auth: true,
  }),
  putChannels: defineEndpoint({
    method: 'PUT',
    path: `${shopPath}/channels`,
    request: putChannelsBody,
    response: z.object({ channels: z.array(channelSchema) }),
    auth: true,
  }),
} as const;
