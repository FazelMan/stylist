import { z } from 'zod';
import { phoneSchema, toAsciiDigits } from './common';
import { defineEndpoint, noBody } from './endpoint';
import { adviceArmSchema } from './returns';

// Storefront orders (phase-2 M2.6, ADR 0025): a small cart, an address, the order status and an
// online payment through a licensed payment facilitator (T16). Amounts are rial strings (rule 4).

const rialString = z.string().regex(/^\d+$/);

export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PLACED',
  'CONFIRMED',
  'SHIPPED',
  'DELIVERED',
  'CANCELED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const ORDER_PAYMENT_METHODS = ['ONLINE', 'ARRANGE'] as const;
export type OrderPaymentMethod = (typeof ORDER_PAYMENT_METHODS)[number];

/** Cart limits [پیکربندی]. */
export const CART_MAX_LINES = 10;
export const CART_MAX_QUANTITY = 5;
/** A rating average is shown only from this many ratings on [پیکربندی] (ADR 0025). */
export const RATING_MIN_COUNT = 3;
/** localStorage key of one shop's cart (the cart lives in the browser, ADR 0025). */
export const cartStorageKey = (shopSlug: string): string => `stylist.cart.v1.${shopSlug}`;

/** Status changes the seller may make (ADR 0025); payment moves PENDING_PAYMENT to PLACED. */
export const SELLER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING_PAYMENT: [],
  PLACED: ['CONFIRMED', 'CANCELED'],
  CONFIRMED: ['SHIPPED', 'CANCELED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELED: [],
};
/** The buyer may cancel before the seller confirms. */
export const BUYER_CANCELABLE: readonly OrderStatus[] = ['PENDING_PAYMENT', 'PLACED'];

export function canSellerMove(from: OrderStatus, to: OrderStatus): boolean {
  return SELLER_TRANSITIONS[from].includes(to);
}

/**
 * Totals of an order in rial (BigInt only, rule 4). `feeBps` is the facilitator fee in basis
 * points, taken only from an online payment; the rest is the seller's net.
 */
export function orderTotals(
  lines: readonly { unitPriceRial: bigint; quantity: number }[],
  online: boolean,
  feeBps: number,
): { itemsRial: bigint; totalRial: bigint; feeRial: bigint; sellerNetRial: bigint } {
  const itemsRial = lines.reduce((sum, l) => sum + l.unitPriceRial * BigInt(l.quantity), 0n);
  const feeRial = online ? (itemsRial * BigInt(Math.max(0, Math.trunc(feeBps)))) / 10_000n : 0n;
  return { itemsRial, totalRial: itemsRial, feeRial, sellerNetRial: itemsRial - feeRial };
}

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const postalCode = z
  .string()
  .transform((v) => toAsciiDigits(v).replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^\d{10}$/));

export const cartLineSchema = z.object({
  productId: z.string().min(1).max(40),
  variantId: z.string().min(1).max(40),
  quantity: z.number().int().min(1).max(CART_MAX_QUANTITY),
});
export type CartLine = z.infer<typeof cartLineSchema>;
export const cartSchema = z.array(cartLineSchema).max(CART_MAX_LINES);

/**
 * A cart line as the browser keeps it (localStorage): the line plus a display snapshot. The
 * server never trusts the snapshot; it reads price and stock again on order.
 */
export const localCartLineSchema = cartLineSchema.extend({
  title: z.string().max(200),
  colorName: z.string().max(40),
  size: z.string().max(20),
  priceRial: rialString,
  image: z.string().max(2000).nullable(),
});
export type LocalCartLine = z.infer<typeof localCartLineSchema>;
export const localCartSchema = z.array(localCartLineSchema).max(CART_MAX_LINES);

export const orderAddressSchema = z.object({
  recipientName: text(2, 60),
  phone: phoneSchema,
  province: text(2, 30),
  city: text(2, 40),
  address: text(10, 300),
  postalCode,
});
export type OrderAddress = z.output<typeof orderAddressSchema>;

export const createOrderBody = orderAddressSchema.extend({
  items: z.array(cartLineSchema).min(1).max(CART_MAX_LINES),
  note: text(1, 200).nullable().default(null),
  payment: z.enum(ORDER_PAYMENT_METHODS),
  /** M3.3: the buyer's size-advice test group; kept only while the shop runs the test. */
  adviceArm: adviceArmSchema.nullable().default(null),
});
export type CreateOrderBody = z.input<typeof createOrderBody>;

export const orderItemViewSchema = z.object({
  productId: z.string(),
  variantId: z.string(),
  title: z.string(),
  colorName: z.string(),
  size: z.string(),
  unitPriceRial: rialString,
  quantity: z.number().int(),
});

export const orderViewSchema = z.object({
  id: z.string(),
  code: z.string(),
  status: z.enum(ORDER_STATUSES),
  paymentMethod: z.enum(ORDER_PAYMENT_METHODS),
  shop: z.object({ slug: z.string(), name: z.string() }),
  items: z.array(orderItemViewSchema),
  itemsRial: rialString,
  totalRial: rialString,
  recipient: orderAddressSchema.extend({ phone: z.string(), postalCode: z.string() }),
  note: z.string().nullable(),
  createdAt: z.string(),
  paidAt: z.string().nullable(),
  /** What the reader may do now (buyer or seller view). */
  actions: z.object({
    pay: z.boolean(),
    cancel: z.boolean(),
    rate: z.boolean(),
    next: z.array(z.enum(ORDER_STATUSES)),
  }),
  rating: z.number().int().min(1).max(5).nullable(),
});
export type OrderView = z.infer<typeof orderViewSchema>;

export const orderSummarySchema = orderViewSchema.pick({
  id: true,
  code: true,
  status: true,
  paymentMethod: true,
  shop: true,
  totalRial: true,
  createdAt: true,
});
export type OrderSummary = z.infer<typeof orderSummarySchema>;

export const createOrderResponse = z.object({
  order: orderViewSchema,
  /** The facilitator's payment page, for an online payment. */
  payUrl: z.string().nullable(),
});

export const orderStatusBody = z.object({ status: z.enum(ORDER_STATUSES) });
export const rateOrderBody = z.object({ stars: z.number().int().min(1).max(5) });
export const ordersPage = z.object({
  items: z.array(orderSummarySchema),
  nextCursor: z.string().nullable(),
});
export const ordersQuery = z.object({
  cursor: z.string().max(40).optional(),
  status: z.enum(ORDER_STATUSES).optional(),
});

export const orderEndpoints = {
  create: defineEndpoint({
    method: 'POST',
    path: '/v1/me/shops/:slug/orders',
    request: createOrderBody,
    response: createOrderResponse,
    auth: true,
  }),
  mine: defineEndpoint({
    method: 'GET',
    path: '/v1/me/orders',
    request: noBody,
    response: ordersPage,
    auth: true,
  }),
  get: defineEndpoint({
    method: 'GET',
    path: '/v1/me/orders/:orderId',
    request: noBody,
    response: orderViewSchema,
    auth: true,
  }),
  pay: defineEndpoint({
    method: 'POST',
    path: '/v1/me/orders/:orderId/pay',
    request: z.object({}),
    response: z.object({ payUrl: z.string() }),
    auth: true,
  }),
  cancel: defineEndpoint({
    method: 'POST',
    path: '/v1/me/orders/:orderId/cancel',
    request: z.object({}),
    response: orderViewSchema,
    auth: true,
  }),
  rate: defineEndpoint({
    method: 'POST',
    path: '/v1/me/orders/:orderId/rating',
    request: rateOrderBody,
    response: orderViewSchema,
    auth: true,
  }),
  shopList: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/:shopId/orders',
    request: noBody,
    response: ordersPage,
    auth: true,
  }),
  shopGet: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/:shopId/orders/:orderId',
    request: noBody,
    response: orderViewSchema,
    auth: true,
  }),
  shopStatus: defineEndpoint({
    method: 'POST',
    path: '/v1/shops/:shopId/orders/:orderId/status',
    request: orderStatusBody,
    response: orderViewSchema,
    auth: true,
  }),
} as const;

// ---------- shop directory and public profile ----------

export const shopRatingSchema = z.object({
  count: z.number().int(),
  /** null until RATING_MIN_COUNT ratings: no average from one or two votes. */
  average: z.number().nullable(),
});
export type ShopRatingSummary = z.infer<typeof shopRatingSchema>;

export const directoryShopSchema = z.object({
  slug: z.string(),
  name: z.string(),
  logoUrl: z.string().nullable(),
  city: z.string().nullable(),
  bio: z.string().nullable(),
  productCount: z.number().int(),
  rating: shopRatingSchema,
});
export type DirectoryShop = z.infer<typeof directoryShopSchema>;

export const shopsDirectoryQuery = z.object({
  city: z.string().trim().max(40).optional(),
  cursor: z.string().max(40).optional(),
});
export const shopsDirectoryPage = z.object({
  items: z.array(directoryShopSchema),
  nextCursor: z.string().nullable(),
});

export const shopProfileSchema = directoryShopSchema.extend({
  memberSince: z.string(),
  checkoutEnabled: z.boolean(),
});
export type ShopProfile = z.infer<typeof shopProfileSchema>;

export const directoryEndpoints = {
  list: defineEndpoint({
    method: 'GET',
    path: '/v1/public/shops',
    request: noBody,
    response: shopsDirectoryPage,
    auth: false,
  }),
  profile: defineEndpoint({
    method: 'GET',
    path: '/v1/public/shops/:slug/profile',
    request: noBody,
    response: shopProfileSchema,
    auth: false,
  }),
} as const;
