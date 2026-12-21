import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  type PublicProduct,
  jsonLdScript,
  orderIntentBody,
  productJsonLd,
  socialText,
  storefrontProductsQuery,
} from '../src/storefront';

const product = (over: Partial<PublicProduct> = {}): PublicProduct => ({
  id: 'p1',
  title: 'مانتو کتان',
  description: 'مانتو تابستانی',
  categoryId: 'outer.manteau',
  categoryName: 'مانتو',
  gender: 'FEMALE',
  modelHeightCm: 170,
  modelWearsSize: 'M',
  showAiBadge: false,
  imageExperiment: false,
  adviceExperiment: false,
  fitEvidence: [],
  images: [
    {
      id: 'm1',
      colorName: 'آبی',
      aiGenerated: false,
      width: 1200,
      height: 1600,
      w400: 'http://localhost:9000/public-media/a/w400.webp',
      w1200: 'http://localhost:9000/public-media/a/w1200.webp',
    },
  ],
  variants: [
    {
      id: 'v1',
      colorName: 'آبی',
      colorHex: null,
      size: 'M',
      priceRial: '12500000',
      compareAtRial: null,
      available: true,
    },
  ],
  colors: ['آبی'],
  sizes: ['M'],
  minPriceRial: '12500000',
  maxPriceRial: '12500000',
  measurementKeys: ['length'],
  measurements: [],
  sizeVerified: false,
  sizeChart: null,
  attributes: [],
  updatedAt: '2026-12-05T00:00:00.000Z',
  ...over,
});

/**
 * The Schema.org / Google rich-result requirements for Product + Offer that the storefront relies
 * on: name, image, offers with a numeric price string, ISO 4217 currency and a schema.org
 * availability URL.
 */
const schemaUrl = z.string().regex(/^https:\/\/schema\.org\/[A-Za-z]+$/);
const offerShape = z.object({
  '@type': z.literal('Offer'),
  url: z.url(),
  price: z.string().regex(/^\d+(\.\d+)?$/),
  priceCurrency: z.literal('IRR'),
  availability: schemaUrl,
  itemCondition: schemaUrl,
  seller: z.object({ '@type': z.literal('Organization'), name: z.string().min(1) }),
});
const aggregateShape = z.object({
  '@type': z.literal('AggregateOffer'),
  url: z.url(),
  lowPrice: z.string().regex(/^\d+$/),
  highPrice: z.string().regex(/^\d+$/),
  offerCount: z.number().int().positive(),
  priceCurrency: z.literal('IRR'),
  availability: schemaUrl,
});
const productShape = z.object({
  '@context': z.literal('https://schema.org'),
  '@type': z.literal('Product'),
  name: z.string().min(1),
  image: z.array(z.url()).min(1),
  url: z.url(),
  brand: z.object({ '@type': z.literal('Brand'), name: z.string().min(1) }),
  offers: z.union([offerShape, aggregateShape]),
});

describe('productJsonLd', () => {
  const url = 'http://localhost:3000/s/shop/p/p1';

  it('one price → Offer with the rial amount and IRR (Decision Q32)', () => {
    const ld = productJsonLd({ product: product(), shopName: 'فروشگاه', url });
    expect(productShape.parse(ld).offers).toMatchObject({
      '@type': 'Offer',
      price: '12500000',
      priceCurrency: 'IRR',
      availability: 'https://schema.org/InStock',
    });
    expect(ld.description).toBe('مانتو تابستانی');
  });

  it('a price range → AggregateOffer counting available variants', () => {
    const p = product({
      maxPriceRial: '13900000',
      variants: [
        ...product().variants,
        {
          id: 'v2',
          colorName: 'قرمز',
          colorHex: null,
          size: 'L',
          priceRial: '13900000',
          compareAtRial: null,
          available: true,
        },
        {
          id: 'v3',
          colorName: 'قرمز',
          colorHex: null,
          size: 'XL',
          priceRial: '13900000',
          compareAtRial: null,
          available: false,
        },
      ],
    });
    const ld = productShape.parse(productJsonLd({ product: p, shopName: 'فروشگاه', url }));
    expect(ld.offers).toMatchObject({
      '@type': 'AggregateOffer',
      lowPrice: '12500000',
      highPrice: '13900000',
      offerCount: 3,
    });
  });

  it('an out-of-stock product with a price range still has offerCount > 0', () => {
    const p = product({ maxPriceRial: '13900000' });
    p.variants = [
      { ...p.variants[0], id: 'v1', available: false },
      { ...p.variants[0], id: 'v2', size: 'L', priceRial: '13900000', available: false },
    ] as PublicProduct['variants'];
    const ld = productShape.parse(productJsonLd({ product: p, shopName: 'فروشگاه', url }));
    expect(ld.offers).toMatchObject({ '@type': 'AggregateOffer', offerCount: 2 });
    expect(ld.offers.availability).toBe('https://schema.org/OutOfStock');
  });

  it('a product without a published image has no image key (never an empty array)', () => {
    const ld = productJsonLd({ product: product({ images: [] }), shopName: 'فروشگاه', url });
    expect(ld).not.toHaveProperty('image');
  });

  it('no available variant → OutOfStock', () => {
    const p = product();
    p.variants = p.variants.slice(0, 1).map((v) => ({ ...v, available: false }));
    const ld = productShape.parse(productJsonLd({ product: p, shopName: 'فروشگاه', url }));
    expect(ld.offers.availability).toBe('https://schema.org/OutOfStock');
  });

  it('the inline script cannot close its own tag', () => {
    const text = jsonLdScript({ name: '</script><script>alert(1)</script>' });
    expect(text).not.toContain('</script>');
    expect(JSON.parse(text)).toEqual({ name: '</script><script>alert(1)</script>' });
  });
});

describe('socialText (Decision Q75)', () => {
  const input = {
    title: 'مانتو کتان',
    priceText: '۱٬۲۵۰٬۰۰۰ تومان',
    priceVaries: true,
    sizes: ['S', 'M', 'L'],
    url: 'http://localhost:3000/s/shop/p/p1',
  };

  it('has title, price, sizes and the storefront link', () => {
    expect(socialText('BALE', input)).toBe(
      'مانتو کتان\nقیمت: از ۱٬۲۵۰٬۰۰۰ تومان\nسایزها: S، M، L\nسفارش: http://localhost:3000/s/shop/p/p1',
    );
  });

  it('Instagram points to the bio link instead of an unclickable URL', () => {
    const text = socialText('INSTAGRAM', { ...input, priceVaries: false });
    expect(text).toContain('لینک خرید در بیو');
    expect(text).not.toContain('http');
    expect(text).toContain('قیمت: ۱٬۲۵۰٬۰۰۰ تومان');
  });
});

describe('storefrontProductsQuery', () => {
  it('defaults and Persian digits in prices', () => {
    expect(storefrontProductsQuery.parse({ min: '۱۰۰۰۰۰۰', max: '2000000' })).toEqual({
      min: '1000000',
      max: '2000000',
      sort: 'newest',
      limit: 24,
    });
  });

  it.each([{ sort: 'title' }, { min: '-5' }, { max: '12a' }, { limit: '100' }])(
    'rejects %o',
    (q) => {
      expect(storefrontProductsQuery.safeParse(q).success).toBe(false);
    },
  );
});

describe('orderIntentBody', () => {
  it('defaults: no variant, not after try-on', () => {
    expect(
      orderIntentBody.parse({ shopSlug: 'My-Shop', productId: 'p1', channel: 'WHATSAPP' }),
    ).toEqual({
      shopSlug: 'my-shop',
      productId: 'p1',
      variantId: null,
      channel: 'WHATSAPP',
      afterTryOn: false,
      fitToken: null,
      sizeAdvice: null,
      imageArm: null,
      searchLogId: null,
    });
  });

  it('carries no personal fields (unknown keys are dropped)', () => {
    const parsed = orderIntentBody.parse({
      shopSlug: 'shop',
      productId: 'p1',
      channel: 'TELEGRAM',
      phone: '09121234567',
      name: 'x',
    });
    expect(Object.keys(parsed).sort()).toEqual(
      [
        'afterTryOn',
        'channel',
        'fitToken',
        'imageArm', // M2.8: photo-order arm, not personal
        'searchLogId', // M2.9: the search log id only
        'productId',
        'shopSlug',
        'sizeAdvice', // M2.3: suggested size and confidence only (strict object)
        'variantId',
      ].sort(),
    );
  });

  it('rejects an unknown channel', () => {
    expect(
      orderIntentBody.safeParse({ shopSlug: 'shop', productId: 'p1', channel: 'SMS' }).success,
    ).toBe(false);
  });
});
