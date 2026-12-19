import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';
import { sizeProfileSchema } from './sizing';
import { publicImageSchema } from './storefront';

// Buyer account (phase-2 M2.6, ADR 0025): the same phone login as sellers; wishlist, try-on
// history and, only with explicit consent, the size profile (amends ADR 0022).

const rialString = z.string().regex(/^\d+$/);

export const wishlistItemSchema = z.object({
  productId: z.string(),
  shop: z.object({ slug: z.string(), name: z.string() }),
  title: z.string(),
  minPriceRial: rialString.nullable(),
  image: publicImageSchema.nullable(),
  /** false once the product is no longer on sale (archived, or the shop is not active). */
  available: z.boolean(),
  addedAt: z.string(),
});
export type WishlistItem = z.infer<typeof wishlistItemSchema>;

export const wishlistBody = z.object({
  shopSlug: z.string().min(1).max(60),
  productId: z.string().min(1).max(40),
});

/** A try-on of the buyer's linked sessions; the result URL is a short signed URL (rule 7). */
export const tryonHistoryItemSchema = z.object({
  jobId: z.string(),
  shop: z.object({ slug: z.string(), name: z.string() }),
  productId: z.string().nullable(),
  productTitle: z.string().nullable(),
  status: z.string(),
  resultUrl: z.string().nullable(),
  createdAt: z.string(),
});
export type TryonHistoryItem = z.infer<typeof tryonHistoryItemSchema>;

/** Saving the profile on the server needs `consent: true` every time (owner decision). */
export const saveSizeProfileBody = z.object({
  consent: z.literal(true),
  profile: sizeProfileSchema,
});
export const sizeProfileResponse = z.object({
  privateFitting: z.literal(true).optional(),
  profile: sizeProfileSchema.nullable(),
  consentAt: z.string().nullable(),
});

export const buyerEndpoints = {
  wishlist: defineEndpoint({
    method: 'GET',
    path: '/v1/me/wishlist',
    request: noBody,
    response: z.object({ items: z.array(wishlistItemSchema) }),
    auth: true,
  }),
  wishlistIds: defineEndpoint({
    method: 'GET',
    path: '/v1/me/wishlist/ids',
    request: noBody,
    response: z.object({ productIds: z.array(z.string()) }),
    auth: true,
  }),
  wishlistAdd: defineEndpoint({
    method: 'POST',
    path: '/v1/me/wishlist',
    request: wishlistBody,
    response: z.undefined(),
    auth: true,
  }),
  wishlistRemove: defineEndpoint({
    method: 'DELETE',
    path: '/v1/me/wishlist/:productId',
    request: noBody,
    response: z.undefined(),
    auth: true,
  }),
  tryonHistory: defineEndpoint({
    method: 'GET',
    path: '/v1/me/tryon-history',
    request: noBody,
    response: z.object({ items: z.array(tryonHistoryItemSchema), linkedSessions: z.number() }),
    auth: true,
  }),
  tryonClaim: defineEndpoint({
    method: 'POST',
    path: '/v1/me/tryon-history/claim',
    request: z.object({}),
    response: z.object({ linked: z.boolean() }),
    auth: true,
  }),
  tryonForget: defineEndpoint({
    method: 'DELETE',
    path: '/v1/me/tryon-history',
    request: noBody,
    response: z.undefined(),
    auth: true,
  }),
  sizeProfile: defineEndpoint({
    method: 'GET',
    path: '/v1/me/size-profile',
    request: noBody,
    response: sizeProfileResponse,
    auth: true,
  }),
  sizeProfileSave: defineEndpoint({
    method: 'PUT',
    path: '/v1/me/size-profile',
    request: saveSizeProfileBody,
    response: sizeProfileResponse,
    auth: true,
  }),
  sizeProfileDelete: defineEndpoint({
    method: 'DELETE',
    path: '/v1/me/size-profile',
    request: noBody,
    response: z.undefined(),
    auth: true,
  }),
} as const;
