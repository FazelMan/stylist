import { z } from 'zod';
import { toAsciiDigits } from './common';
import { defineEndpoint, noBody } from './endpoint';
import { messengerTypeSchema } from './messenger';
import { dataSourceSchema, genderSchema } from './catalog';
import { productSizeChartSchema } from './size-chart';
import { fitEvidenceSchema } from './returns';
import { SIZE_CONFIDENCES } from './sizing';
import {
  CURRENCY_INFO,
  type Currency,
  currencySchema,
  localeSchema,
  marketSchema,
  marketsConfigSchema,
} from './markets';

// Public storefront (phase-1 M1.4): no login, cacheable responses, no private signed URLs.

const rialString = z.string().regex(/^\d+$/);

export const publicChannelSchema = z.object({
  type: messengerTypeSchema,
  value: z.string(),
  link: z.string(),
});
export type PublicChannel = z.infer<typeof publicChannelSchema>;

export const publicShopSchema = z.object({
  slug: z.string(),
  name: z.string(),
  /** Decision Q72: a DRAFT shop is a 404; SUSPENDED shows the "temporarily inactive" page only. */
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  logoUrl: z.string().nullable(),
  brandColor: z.string().nullable(),
  bio: z.string().nullable(),
  city: z.string().nullable(),
  channels: z.array(publicChannelSchema),
  /** M2.6 (ADR 0025): the shop takes orders on the site; online payment is a platform switch. */
  checkout: z.object({ enabled: z.boolean(), onlinePayment: z.boolean() }),
  /** Facets for the filter: only values that an active, available product has. */
  categories: z.array(z.object({ id: z.string(), nameFa: z.string() })),
  colors: z.array(z.string()),
  sizes: z.array(z.string()),
  /**
   * M3.5 (ADR 0033): a White Label storefront names no platform and links the brand's own terms
   * and privacy pages; null = the platform's.
   */
  whiteLabel: z
    .object({ termsUrl: z.string(), privacyUrl: z.string() })
    .nullable()
    .default(null),
  /**
   * M3.7 (ADR 0035): the shop's market fixes the storefront language and the currency of every
   * amount (its base unit). `display` lists the currencies a visitor may see prices in, with the
   * operator's rates; a converted price is always approximate («≈»).
   */
  market: marketSchema.default('IR'),
  locale: localeSchema.default('fa'),
  currency: currencySchema.default('IRR'),
  display: z
    .object({ currencies: z.array(currencySchema), rates: marketsConfigSchema.shape.rates })
    .default({ currencies: ['IRR'], rates: {} }),
});
export type PublicShop = z.infer<typeof publicShopSchema>;

/** One published image: public-media WebP versions for `srcset` (Decision Q73). */
export const publicImageSchema = z.object({
  id: z.string(),
  colorName: z.string().nullable(),
  aiGenerated: z.boolean(),
  width: z.number().int(),
  height: z.number().int(),
  w400: z.string(),
  w1200: z.string(),
});
export type PublicImage = z.infer<typeof publicImageSchema>;

export const publicProductCardSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** Decision Q76: lowest price of an available variant. */
  minPriceRial: rialString,
  priceVaries: z.boolean(),
  image: publicImageSchema.nullable(),
  colors: z.array(z.string()),
});
export type PublicProductCard = z.infer<typeof publicProductCardSchema>;

export const STOREFRONT_SORTS = ['newest', 'price_asc', 'price_desc'] as const;
export type StorefrontSort = (typeof STOREFRONT_SORTS)[number];
export const STOREFRONT_PAGE_SIZE = 24;

const priceQuery = z
  .string()
  .trim()
  .transform((v) => toAsciiDigits(v))
  .pipe(z.string().regex(/^\d{1,15}$/));

/** Query string of the public product list; prices are rial (UI converts toman ↔ rial). */
export const storefrontProductsQuery = z.object({
  category: z.string().trim().max(60).optional(),
  color: z.string().trim().max(40).optional(),
  size: z.string().trim().max(20).optional(),
  min: priceQuery.optional(),
  max: priceQuery.optional(),
  sort: z.enum(STOREFRONT_SORTS).default('newest'),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(48).default(STOREFRONT_PAGE_SIZE),
});
export type StorefrontProductsQuery = z.output<typeof storefrontProductsQuery>;

export const publicVariantSchema = z.object({
  id: z.string(),
  colorName: z.string(),
  colorHex: z.string().nullable(),
  size: z.string(),
  priceRial: rialString,
  compareAtRial: rialString.nullable(),
  available: z.boolean(),
});
export type PublicVariant = z.infer<typeof publicVariantSchema>;

export const publicProductSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  categoryId: z.string(),
  categoryName: z.string(),
  gender: genderSchema,
  modelHeightCm: z.number().int().nullable(),
  modelWearsSize: z.string().nullable(),
  /** Decision Q10: the AI label is shown only when the seller turned it on. */
  showAiBadge: z.boolean(),
  /**
   * M2.8 (ADR 0027): the shop runs the photo-order A/B test and this product has both an AI and
   * an original photo; the page orders them by the shopper's group.
   */
  imageExperiment: z.boolean(),
  /**
   * M3.3 (ADR 0031): the shop runs the size-advice A/B test; the shopper's group
   * (`adviceArmOf(session, shopSlug)`) decides whether the size advisor is shown.
   */
  adviceExperiment: z.boolean(),
  /** M3.3: sizes the size model is sure run small, large, short or long (empty = none). */
  fitEvidence: z.array(fitEvidenceSchema),
  images: z.array(publicImageSchema),
  variants: z.array(publicVariantSchema),
  /** Colors and sizes in display order. */
  colors: z.array(z.string()),
  sizes: z.array(z.string()),
  minPriceRial: rialString,
  maxPriceRial: rialString,
  /** Only the category's keys, in its order. */
  measurementKeys: z.array(z.string()),
  measurements: z.array(
    z.object({ size: z.string(), key: z.string(), valueCm: z.number(), source: dataSourceSchema }),
  ),
  sizeVerified: z.boolean(),
  /** ADR 0076: the seller's own size table, shown as written (circumferences stay circumferences). */
  sizeChart: productSizeChartSchema.nullable(),
  /** Decision Q77: merchant-confirmed attributes only. */
  attributes: z.array(z.object({ key: z.string(), value: z.unknown() })),
  updatedAt: z.string(),
});
export type PublicProduct = z.infer<typeof publicProductSchema>;

export const orderIntentBody = z.object({
  shopSlug: z.string().trim().toLowerCase().min(3).max(40),
  productId: z.string().min(1).max(60),
  variantId: z.string().min(1).max(60).nullable().default(null),
  channel: messengerTypeSchema,
  afterTryOn: z.boolean().default(false),
  /** M2.8: the photo-order group of the product page, when the shop runs the A/B test. */
  imageArm: z.enum(['ORIGINAL_FIRST', 'AI_FIRST']).nullable().default(null),
  /** M2.9: the public search the shopper came from (`?sl=`); checked on the server. */
  searchLogId: z
    .string()
    .regex(/^\d{1,18}$/)
    .nullable()
    .default(null),
  /** M1.9 task 8: random token of the «سایز مناسب بود؟» link written into the order text. */
  fitToken: z.uuid().nullable().default(null),
  /**
   * M2.3: the size the advisor suggested and its confidence, if the shopper used it. Only the
   * result: body measurements never leave the device (ADR 0022).
   */
  sizeAdvice: z
    .object({ size: z.string().min(1).max(12), confidence: z.enum(SIZE_CONFIDENCES) })
    .strict()
    .nullable()
    .default(null),
});

export const storefrontEndpoints = {
  shop: defineEndpoint({
    method: 'GET',
    path: '/v1/public/shops/:slug',
    request: noBody,
    response: publicShopSchema,
    auth: false,
  }),
  products: defineEndpoint({
    method: 'GET',
    path: '/v1/public/shops/:slug/products', // ?cursor&category&color&size&min&max&sort
    request: noBody,
    response: z.object({
      items: z.array(publicProductCardSchema),
      nextCursor: z.string().nullable(),
    }),
    auth: false,
  }),
  product: defineEndpoint({
    method: 'GET',
    path: '/v1/public/shops/:slug/products/:productId',
    request: noBody,
    response: publicProductSchema,
    auth: false,
  }),
  /** Product ids for the shop's sitemap.xml (task 3). */
  sitemap: defineEndpoint({
    method: 'GET',
    path: '/v1/public/shops/:slug/sitemap',
    request: noBody,
    response: z.object({
      products: z.array(z.object({ id: z.string(), updatedAt: z.string() })),
    }),
    auth: false,
  }),
  orderIntent: defineEndpoint({
    method: 'POST',
    path: '/v1/public/order-intents',
    request: orderIntentBody,
    response: z.object({ id: z.string() }),
    auth: false,
  }),
};

// ---------- social kit (task 5) ----------

export const socialKitSchema = z.object({
  images: z.array(
    z.object({
      mediaId: z.string(),
      colorName: z.string().nullable(),
      /** Signed URLs (10 minutes) of the 1:1 and 9:16 crops (Decision Q74). */
      square: z.string(),
      story: z.string(),
    }),
  ),
});
export type SocialKit = z.infer<typeof socialKitSchema>;

/** Seller route: the panel's share tab (OWNER, EDITOR, VIEWER). */
export const socialKitEndpoint = defineEndpoint({
  method: 'GET',
  path: '/v1/shops/:shopId/products/:productId/social-kit',
  request: noBody,
  response: socialKitSchema,
  auth: true,
});

export const SOCIAL_PLATFORMS = ['INSTAGRAM', 'RUBIKA', 'EITAA', 'BALE'] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export interface SocialTextInput {
  title: string;
  /** Already formatted for display, e.g. "۱٬۲۵۰٬۰۰۰ تومان". */
  priceText: string;
  priceVaries: boolean;
  sizes: readonly string[];
  url: string;
}

/**
 * Ready-to-post text (Decision Q75). Instagram captions do not make links clickable, so the
 * Instagram text points to the bio link instead.
 */
export function socialText(platform: SocialPlatform, input: SocialTextInput): string {
  const lines = [input.title, `قیمت: ${input.priceVaries ? 'از ' : ''}${input.priceText}`];
  if (input.sizes.length > 0) lines.push(`سایزها: ${input.sizes.join('، ')}`);
  lines.push(platform === 'INSTAGRAM' ? 'لینک خرید در بیو' : `سفارش: ${input.url}`);
  return lines.join('\n');
}

// ---------- JSON-LD (task 3, Decision Q32) ----------

export interface JsonLdInput {
  product: PublicProduct;
  shopName: string;
  url: string;
  /** M3.7: the shop's currency (amounts in its base unit); default IRR. */
  currency?: Currency;
}

/** A base-unit amount as the major-unit decimal Schema.org expects («149990» kuruş → «1499.90»). */
function majorPrice(amount: string, currency: Currency): string {
  const d = CURRENCY_INFO[currency].baseDecimals;
  if (d === 0) return amount;
  const padded = amount.padStart(d + 1, '0');
  return `${padded.slice(0, -d)}.${padded.slice(-d)}`;
}

const AVAILABILITY = {
  in: 'https://schema.org/InStock',
  out: 'https://schema.org/OutOfStock',
} as const;

/**
 * Schema.org `Product` with an `Offer` (one price) or `AggregateOffer` (price range). `price` is
 * the rial amount and `priceCurrency` is IRR (Decision Q32); toman is for the UI only.
 */
export function productJsonLd({
  product,
  shopName,
  url,
  currency = 'IRR',
}: JsonLdInput): Record<string, unknown> {
  const anyAvailable = product.variants.some((v) => v.available);
  const availability = anyAvailable ? AVAILABILITY.in : AVAILABILITY.out;
  const seller = { '@type': 'Organization', name: shopName };
  const offers =
    product.minPriceRial === product.maxPriceRial
      ? {
          '@type': 'Offer',
          url,
          price: majorPrice(product.minPriceRial, currency),
          priceCurrency: currency,
          availability,
          itemCondition: 'https://schema.org/NewCondition',
          seller,
        }
      : {
          '@type': 'AggregateOffer',
          url,
          lowPrice: majorPrice(product.minPriceRial, currency),
          highPrice: majorPrice(product.maxPriceRial, currency),
          // Every variant is an offer (out-of-stock ones too), so the count is never 0.
          offerCount: product.variants.length,
          priceCurrency: currency,
          availability,
          seller,
        };
  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': url,
    name: product.title,
    productID: product.id,
    url,
    category: product.categoryName,
    brand: { '@type': 'Brand', name: shopName },
    offers,
  };
  // Google requires `image`; an empty array is invalid, so it is left out when there is none.
  if (product.images.length > 0) ld.image = product.images.map((i) => i.w1200);
  if (product.description) ld.description = product.description;
  const colors = product.colors;
  if (colors.length > 0) ld.color = colors.join(', ');
  if (product.sizes.length > 0) ld.size = product.sizes.join(', ');
  return ld;
}

/** Serializes JSON-LD for an inline `<script>`: `<` is escaped so the text cannot close the tag. */
export function jsonLdScript(ld: unknown): string {
  return JSON.stringify(ld).replace(/</g, '\\u003c');
}
