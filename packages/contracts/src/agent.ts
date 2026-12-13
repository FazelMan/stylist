import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';
import { CART_MAX_QUANTITY, ORDER_STATUSES, orderAddressSchema, orderViewSchema } from './orders';

// M4.4 (ADR 0039): agentic shopping. The shopping agent turns a look (the stylist's outfit, items
// from several shops) into one order per shop, re-checking price and stock. It never pays: each
// shop's order is placed only when the buyer confirms that shop's total there and then, and the
// payment itself happens on the facilitator's page the buyer opens. One page tracks every shop.

export const AGENT_MAX_LINES = 12;
export const AGENT_MAX_SHOPS = 5;
/** A plan is a quote: after this it must be made again (prices and stock move). */
export const AGENT_PLAN_TTL_MINUTES = 30;

const rialString = z.string().regex(/^\d+$/);

export const agentPlanBody = z.object({
  lines: z
    .array(
      z.object({
        shopSlug: z.string().trim().min(3).max(40),
        productId: z.string().min(8).max(40),
        variantId: z.string().min(8).max(40),
        quantity: z.number().int().min(1).max(CART_MAX_QUANTITY).default(1),
      }),
    )
    .min(1)
    .max(AGENT_MAX_LINES),
  /** The look's origin; the stylist is the only one today (the table also allows WISHLIST). */
  source: z.enum(['STYLIST']).default('STYLIST'),
});
export type AgentPlanBody = z.input<typeof agentPlanBody>;

/** Why a shop's part cannot be bought by the agent (the buyer can still open the shop). */
export const AGENT_BLOCKS = [
  'CHECKOUT_DISABLED',
  'ONLINE_PAYMENT_UNAVAILABLE',
  'ITEM_UNAVAILABLE',
  'SHOP_UNAVAILABLE',
] as const;
export type AgentBlock = (typeof AGENT_BLOCKS)[number];

export const agentGroupSchema = z.object({
  shop: z.object({ slug: z.string(), name: z.string() }),
  lines: z.array(
    z.object({
      productId: z.string(),
      variantId: z.string(),
      title: z.string(),
      colorName: z.string(),
      size: z.string(),
      unitPriceRial: rialString,
      quantity: z.number().int(),
      available: z.boolean(),
    }),
  ),
  totalRial: rialString,
  /** Null: the buyer can confirm this shop's order. */
  blocked: z.enum(AGENT_BLOCKS).nullable(),
  /** Set once the buyer confirmed this shop: its live status. */
  order: z
    .object({ id: z.string(), code: z.string(), status: z.enum(ORDER_STATUSES), pay: z.boolean() })
    .nullable(),
});
export type AgentGroup = z.infer<typeof agentGroupSchema>;

export const agentPlanViewSchema = z.object({
  id: z.string(),
  expiresAt: z.string(),
  expired: z.boolean(),
  groups: z.array(agentGroupSchema),
  /** Sum of the groups the buyer can still confirm. */
  openRial: rialString,
  createdAt: z.string(),
});
export type AgentPlanView = z.infer<typeof agentPlanViewSchema>;

/**
 * The buyer's confirmation of ONE shop's order: the exact total they saw. A changed total is
 * refused (AGENT_TOTAL_CHANGED) and shown again; nothing is ever bought on a stale quote.
 */
export const agentConfirmBody = orderAddressSchema.extend({
  shopSlug: z.string().trim().min(3).max(40),
  expectedTotalRial: rialString,
  confirm: z.literal(true),
});

export const agentConfirmResponse = z.object({
  order: orderViewSchema,
  /** The facilitator's page: the buyer pays there, the agent never does. */
  payUrl: z.string(),
});

export const agentPlansPage = z.object({ items: z.array(agentPlanViewSchema) });

export const agentEndpoints = {
  plan: defineEndpoint({
    method: 'POST',
    path: '/v1/me/agent/plans',
    request: agentPlanBody,
    response: agentPlanViewSchema,
    auth: true,
  }),
  get: defineEndpoint({
    method: 'GET',
    path: '/v1/me/agent/plans/:planId',
    request: noBody,
    response: agentPlanViewSchema,
    auth: true,
  }),
  list: defineEndpoint({
    method: 'GET',
    path: '/v1/me/agent/plans',
    request: noBody,
    response: agentPlansPage,
    auth: true,
  }),
  confirm: defineEndpoint({
    method: 'POST',
    path: '/v1/me/agent/plans/:planId/confirm',
    request: agentConfirmBody,
    response: agentConfirmResponse,
    auth: true,
  }),
};
