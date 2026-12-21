// M1.10 pure parts: signature (the vector shared with the PHP plugin), price and attribute
// mapping, category suggestion, SSRF guard of the site URL, sealed secrets.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { open, seal } from '../../src/common/secret-box';
import { WooClient, checkSiteUrl } from '../../src/modules/integrations/woocommerce/woo-client';
import {
  FREE_SIZE,
  SINGLE_COLOR,
  attributeKind,
  mapProduct,
  mappedCategory,
  parseMeasurements,
  toRial,
} from '../../src/modules/integrations/woocommerce/woo-mapper';
import {
  wooProductSchema,
  wooVariationSchema,
} from '../../src/modules/integrations/woocommerce/woo-schemas';
import { canonical, sign, verify } from '../../src/modules/integrations/woocommerce/woo-signature';
import { suggestCategory } from '../../src/modules/integrations/woocommerce/woo-suggest';

/** Same vector as apps/wp-plugin/fashion-ai-connector/tests/SignerTest.php. */
const VECTOR = {
  secret: 'test-shared-secret-0123456789',
  parts: {
    timestamp: '1765000000',
    method: 'POST',
    path: '/v1/integrations/woocommerce/webhook',
    delivery: 'd-0001',
    body: Buffer.from(
      '{"topic":"product.updated","resourceId":"42","dateModified":"2026-12-01T10:00:00Z"}',
    ),
  },
  signature: 'acd76d5683deb8213174db04a272fdad36206db6f198d252a0c796c19c2034fe',
};

describe('signature (Q193)', () => {
  it('matches the shared vector', () => {
    expect(sign(VECTOR.secret, VECTOR.parts)).toBe(VECTOR.signature);
    expect(canonical(VECTOR.parts).split('\n')).toHaveLength(5);
  });

  it('verifies inside the 5-minute window only', () => {
    const now = Number(VECTOR.parts.timestamp);
    expect(verify(VECTOR.secret, VECTOR.parts, VECTOR.signature, now + 299)).toBe(true);
    expect(verify(VECTOR.secret, VECTOR.parts, VECTOR.signature, now + 301)).toBe(false);
    expect(verify(VECTOR.secret, VECTOR.parts, VECTOR.signature, now - 301)).toBe(false);
  });

  it('refuses any change of body, path, method, delivery or secret', () => {
    const now = Number(VECTOR.parts.timestamp);
    const changed = [
      { ...VECTOR.parts, body: Buffer.from('{}') },
      { ...VECTOR.parts, path: '/v1/integrations/woocommerce/plugin/status' },
      { ...VECTOR.parts, method: 'PUT' },
      { ...VECTOR.parts, delivery: 'd-0002' },
    ];
    for (const p of changed) expect(verify(VECTOR.secret, p, VECTOR.signature, now)).toBe(false);
    expect(verify('other-secret', VECTOR.parts, VECTOR.signature, now)).toBe(false);
    expect(verify(VECTOR.secret, VECTOR.parts, 'zz', now)).toBe(false);
    expect(
      verify(VECTOR.secret, { ...VECTOR.parts, timestamp: 'abc' }, VECTOR.signature, now),
    ).toBe(false);
  });
});

describe('prices (rule 4: never a float)', () => {
  it('IRT is toman ×10, IRR as is, decimals without rounding errors', () => {
    expect(toRial('1250000', 'IRT')).toBe(12_500_000n);
    expect(toRial('12500000', 'IRR')).toBe(12_500_000n);
    expect(toRial('1250000.5', 'IRT')).toBe(12_500_005n);
    expect(toRial('999999999999999', 'IRT')).toBe(9_999_999_999_999_990n);
    expect(toRial('', 'IRT')).toBeNull();
    expect(toRial('12,000', 'IRT')).toBeNull();
    expect(() => toRial('10', 'USD')).toThrow('CURRENCY_UNSUPPORTED');
  });
});

describe('mapping (Q196, Q197)', () => {
  it('recognises colour and size by name or slug, in Persian too', () => {
    expect(attributeKind('رنگ')).toBe('color');
    expect(attributeKind('Colour')).toBe('color');
    expect(attributeKind('x', 'pa_size')).toBe('size');
    expect(attributeKind('سایز')).toBe('size');
    expect(attributeKind('جنس')).toBeNull();
  });

  it('a simple product without attributes is one colour, free size', () => {
    const p = wooProductSchema.parse({
      id: 7,
      name: 'شال',
      regular_price: '300000',
      status: 'draft',
    });
    const r = mapProduct(p, [], 'IRT');
    expect(r.product?.variants).toEqual([
      expect.objectContaining({ colorName: SINGLE_COLOR, size: FREE_SIZE, priceRial: 3_000_000n }),
    ]);
    expect(r.product?.publish).toBe(false);
  });

  it('variable product: sale price, stock, duplicates dropped, measurements per size', () => {
    const p = wooProductSchema.parse({
      id: 8,
      name: 'مانتو',
      type: 'variable',
      date_modified_gmt: '2026-12-01T10:00:00',
      meta_data: [{ key: 'fai_model_height', value: '172' }],
    });
    const vs = [
      {
        id: 1,
        regular_price: '100000',
        sale_price: '80000',
        attributes: [
          { name: 'Color', option: 'آبی' },
          { name: 'Size', option: 'M' },
        ],
        meta_data: [{ key: 'fai_measurements', value: '{"length":95,"bad key":3}' }],
      },
      {
        id: 2,
        regular_price: '100000',
        attributes: [
          { name: 'Color', option: 'آبی' },
          { name: 'Size', option: 'M' },
        ],
      },
      {
        id: 3,
        regular_price: '',
        attributes: [
          { name: 'Color', option: 'آبی' },
          { name: 'Size', option: 'L' },
        ],
      },
      {
        id: 4,
        regular_price: '100000',
        stock_status: 'outofstock',
        stock_quantity: -3,
        attributes: [
          { name: 'Color', option: 'قرمز' },
          { name: 'Size', option: 'L' },
        ],
      },
    ].map((v) => wooVariationSchema.parse(v));
    const r = mapProduct(p, vs, 'IRT');
    expect(r.droppedVariants).toBe(1);
    expect(r.product?.variants).toEqual([
      expect.objectContaining({
        colorName: 'آبی',
        size: 'M',
        priceRial: 800_000n,
        compareAtRial: 1_000_000n,
        isAvailable: true,
      }),
      expect.objectContaining({ colorName: 'قرمز', size: 'L', isAvailable: false, stock: 0 }),
    ]);
    expect(r.product?.measurements).toEqual([{ size: 'M', key: 'length', valueCm: 95 }]);
    expect(r.product?.modelHeightCm).toBe(172);
    expect(r.product?.modifiedAt?.toISOString()).toBe('2026-12-01T10:00:00.000Z');
  });

  it('no title or no priced variant is skipped with a reason', () => {
    expect(mapProduct(wooProductSchema.parse({ id: 1, name: ' ' }), [], 'IRT').skip).toBe(
      'NO_TITLE',
    );
    expect(mapProduct(wooProductSchema.parse({ id: 1, name: 'ok name' }), [], 'IRT').skip).toBe(
      'NO_VARIANTS',
    );
  });

  it('the first mapped category wins; none mapped → null', () => {
    const p = wooProductSchema.parse({
      id: 1,
      categories: [
        { id: 3, name: 'a' },
        { id: 4, name: 'b' },
      ],
    });
    expect(mappedCategory(p, new Map([['4', 'top.shirt']]))).toBe('top.shirt');
    expect(mappedCategory(p, new Map())).toBeNull();
  });

  it('measurements meta: object or JSON string, junk dropped', () => {
    expect(parseMeasurements({ chest_flat: '52.26', x: 'a', neg: -1 })).toEqual({
      chest_flat: 52.3,
    });
    expect(parseMeasurements('not json')).toEqual({});
    expect(parseMeasurements([1, 2])).toEqual({});
  });
});

describe('real WooCommerce REST responses (fixtures from tests/smoke of the plugin)', () => {
  const fixture = (name: string): unknown =>
    JSON.parse(readFileSync(path.join(__dirname, '../fixtures/woo', name), 'utf8')) as unknown;
  for (const v of ['wc8', 'wc11']) {
    it(`maps the variable product of WooCommerce ${v}`, () => {
      const p = wooProductSchema.parse(fixture(`product-${v}.json`));
      const vs = wooVariationSchema.array().parse(fixture(`variations-${v}.json`));
      const r = mapProduct(p, vs, 'IRT');
      expect(r.skip).toBeNull();
      expect(r.product?.title).toBe('پیراهن آزمایشی');
      expect(r.product?.modelHeightCm).toBe(180);
      expect(r.product?.publish).toBe(true);
      expect([...(r.product?.variants ?? [])].sort((a, b) => a.size.localeCompare(b.size))).toEqual(
        [
          expect.objectContaining({ colorName: SINGLE_COLOR, size: 'L', priceRial: 13_000_000n }),
          expect.objectContaining({ colorName: SINGLE_COLOR, size: 'M', priceRial: 12_500_000n }),
        ],
      );
      expect(r.product?.measurements).toContainEqual({ size: 'M', key: 'length', valueCm: 70 });
      expect(r.product?.measurements).toContainEqual({
        size: 'L',
        key: 'chest_flat',
        valueCm: 52.5,
      });
      expect(r.product?.modifiedAt).toBeInstanceOf(Date);
      expect(attributeKind('x', '%d8%b3%d8%a7%db%8c%d8%b2')).toBe('size');
    });
  }
});

describe('category suggestion (Q198)', () => {
  const cats = [
    { id: 'top', nameFa: 'بالاتنه', isLeaf: false },
    { id: 'top.shirt', nameFa: 'پیراهن', isLeaf: true },
    { id: 'top.tshirt', nameFa: 'تی‌شرت', isLeaf: true },
    { id: 'bottom.jeans', nameFa: 'شلوار جین', isLeaf: true },
  ];
  it('suggests a leaf by shared words, Arabic letters normalised', () => {
    expect(suggestCategory('پیراهن‌های مردانه', cats)).toBe('top.shirt');
    expect(suggestCategory('شلوار جين', cats)).toBe('bottom.jeans');
    expect(suggestCategory('کفش', cats)).toBeNull();
  });

  // The platform's categories and the category names of a real Iranian WooCommerce shop.
  const platform = [
    ['acc.bag', 'کیف'],
    ['acc.hat', 'کلاه'],
    ['acc.other', 'سایر اکسسوری‌ها'],
    ['acc.scarf', 'شال و روسری'],
    ['acc.shoes', 'کفش'],
    ['bottom.jeans', 'شلوار جین'],
    ['bottom.shorts', 'شلوارک'],
    ['bottom.skirt', 'دامن'],
    ['bottom.trousers', 'شلوار'],
    ['kids.bottom', 'پایین‌تنه کودک'],
    ['kids.one_piece', 'یک‌تکه کودک'],
    ['kids.outerwear', 'رویی کودک'],
    ['kids.set', 'ست کودک'],
    ['kids.top', 'بالاتنه کودک'],
    ['one.dress', 'پیراهن زنانه یک‌تکه'],
    ['one.jumpsuit', 'سرهمی'],
    ['outer.coat', 'پالتو'],
    ['outer.jacket', 'کت و کاپشن'],
    ['outer.manteau', 'مانتو'],
    ['restricted.sleepwear', 'لباس خواب'],
    ['restricted.swimwear', 'مایو'],
    ['restricted.underwear', 'لباس زیر'],
    ['set.full', 'ست'],
    ['top.blouse', 'بلوز'],
    ['top.crop', 'نیم‌تنه'],
    ['top.knit', 'بافت'],
    ['top.shirt', 'پیراهن'],
    ['top.sweatshirt', 'سویشرت و هودی'],
    ['top.tshirt', 'تیشرت'],
  ].map(([id, nameFa]) => ({ id: id ?? '', nameFa: nameFa ?? '', isLeaf: true }));

  it('needs a garment word: sections and audiences alone suggest nothing', () => {
    for (const section of [
      'لباس زنانه',
      'لباس مردانه',
      'لباس اسپرت',
      'لباس ورزشی زنانه',
      'محصولات جدید',
    ]) {
      expect(suggestCategory(section, platform), section).toBeNull();
    }
    expect(suggestCategory('کتانی زنانه', platform)).toBe('acc.shoes');
    expect(suggestCategory('پولوشرت مردانه', platform)).toBe('top.tshirt');
    expect(suggestCategory('تیشرت زنانه', platform)).toBe('top.tshirt');
    expect(suggestCategory('شلوار زنانه', platform)).toBe('bottom.trousers');
    expect(suggestCategory('سویشرت زنانه', platform)).toBe('top.sweatshirt');
    expect(suggestCategory('هودی مردانه', platform)).toBe('top.sweatshirt');
    expect(suggestCategory('پیراهن مردانه', platform)).toBe('top.shirt');
    expect(suggestCategory('پیراهن زنانه', platform)).toBe('one.dress');
    expect(suggestCategory('تونیک زنانه', platform)).toBe('top.blouse');
  });

  it('keeps restricted categories to their own words', () => {
    expect(suggestCategory('لباس زیر مردانه', platform)).toBe('restricted.underwear');
    expect(suggestCategory('مایو زنانه', platform)).toBe('restricted.swimwear');
    expect(suggestCategory('لباس خواب', platform)).toBe('restricted.sleepwear');
  });

  it("suggests only kids leaves for a children's category", () => {
    expect(suggestCategory('شلوار بچگانه', platform)).toBe('kids.bottom');
    expect(suggestCategory('تیشرت پسرانه', platform)).toBe('kids.top');
    expect(suggestCategory('ست دخترانه', platform)).toBe('kids.set');
    expect(suggestCategory('لباس بچه گانه', platform)).toBeNull();
    expect(suggestCategory('لباس خواب کودک', platform)).toBeNull();
  });
});

describe('site URL (SSRF, docs/04)', () => {
  it('refuses private, loopback and odd URLs unless http is allowed for development', async () => {
    for (const bad of [
      'http://example.com',
      'https://127.0.0.1',
      'https://10.1.2.3/shop',
      'https://192.168.1.10',
      'https://169.254.169.254',
      'https://[::1]',
      'https://user:pw@example.com',
      'https://example.com/?x=1',
      'ftp://example.com',
      'not a url',
    ]) {
      await expect(checkSiteUrl(bad, false), bad).rejects.toMatchObject({
        code: 'WOO_SITE_INVALID',
      });
    }
    expect(await checkSiteUrl('https://8.8.8.8/shop/', false)).toBe('https://8.8.8.8/shop');
    expect(await checkSiteUrl('http://127.0.0.1:8080', true)).toBe('http://127.0.0.1:8080');
  });
});

describe('product images (SSRF, docs/04)', () => {
  it('only fetches images from the connected site itself, over https', async () => {
    const client = new WooClient('https://shop.example.com', 'ck', 'cs', {
      timeoutMs: 1000,
      retries: 0,
      allowHttp: false,
    });
    const calls: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = ((input: string | URL) => {
      calls.push(String(input));
      return Promise.reject(new Error('no network in unit tests'));
    }) as typeof fetch;
    try {
      for (const src of [
        'https://169.254.169.254/latest/meta-data/x.jpg',
        'https://127.0.0.1/wp-content/uploads/a.jpg',
        'https://10.0.0.5/a.jpg',
        'https://evil.example.net/a.jpg',
        'https://shop.example.com.evil.net/a.jpg',
        'http://shop.example.com/wp-content/uploads/a.jpg',
        'file:///etc/passwd',
        'not a url',
      ]) {
        expect(await client.image(src), src).toBeNull();
      }
      expect(calls).toEqual([]);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('secret box', () => {
  it('round-trips, is randomised, and refuses a wrong key or tampering', () => {
    const a = seal('ck_abc', 'key-1');
    expect(a).not.toBe(seal('ck_abc', 'key-1'));
    expect(open(a, 'key-1')).toBe('ck_abc');
    expect(() => open(a, 'key-2')).toThrow();
    const parts = a.split(':');
    parts[3] = Buffer.from('xxxxxx').toString('base64');
    expect(() => open(parts.join(':'), 'key-1')).toThrow();
  });
});
