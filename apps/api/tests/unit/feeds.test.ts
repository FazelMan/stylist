import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PublicProduct } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import {
  aggregatorJson,
  exportItems,
  feedCsv,
  googleXml,
} from '../../src/modules/integrations/feeds/feed-export';
import {
  type MapCounts,
  attributeValue,
  centimeters,
  feedPriceToRial,
  mapFeed,
  measurementKeyOf,
  parseMaterial,
} from '../../src/modules/integrations/feeds/feed-mapper';
import {
  FeedParseError,
  detectFormat,
  parseFeed,
} from '../../src/modules/integrations/feeds/feed-parser';

const DIR = path.join(__dirname, '..', 'fixtures', 'feeds');
const BASE = 'https://cdn.example-shop.ir/img';
const fixture = (name: string) =>
  Buffer.from(readFileSync(path.join(DIR, name), 'utf8').replaceAll('{{BASE}}', BASE));
const counts = (): MapCounts => ({ droppedVariants: 0, droppedAttributes: 0, invalid: 0 });

describe('feed parser (M2.7)', () => {
  it.each([
    ['merchant.xml', 'XML'],
    ['merchant.json', 'JSON'],
    ['merchant.csv', 'CSV'],
  ] as const)('reads %s: 24 items with an id, 1 without', (file, format) => {
    const body = fixture(file);
    expect(detectFormat(body, 'AUTO')).toBe(format);
    const feed = parseFeed(body, format);
    expect(feed.invalid).toBe(1);
    expect(feed.items).toHaveLength(24);
    const first = feed.items[0];
    expect(first).toMatchObject({
      id: 'HD-2041-001',
      itemGroupId: 'HD-2041',
      title: 'هودی دورس زنانه یقه گرد',
      imageLink: `${BASE}/garment-1200x1600.jpg`,
      additionalImageLinks: [`${BASE}/garment-600x800.jpg`],
      price: '28900000 IRR',
      color: 'طوسی ملانژ',
      size: 'S',
      productType: 'پوشاک زنانه > هودی و سویشرت',
    });
    expect(first?.details).toEqual([
      { section: 'ابعاد', name: 'length', value: '66' },
      { section: 'ابعاد', name: 'chest_flat', value: '54' },
      { section: 'ویژگی‌ها', name: 'fit', value: 'OVERSIZED' },
    ]);
  });

  it('refuses a DTD (no entity expansion, no external entities)', () => {
    const xml = Buffer.from(
      '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "aaaa">]><rss><channel><item><g:id>1</g:id><title>&a;</title></item></channel></rss>',
    );
    expect(() => parseFeed(xml, 'XML')).toThrow(FeedParseError);
  });

  it('reads Atom entries and an empty channel', () => {
    const atom = Buffer.from(
      '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:g="http://base.google.com/ns/1.0"><entry><g:id>A1</g:id><title>تیشرت</title><g:price>100000 IRR</g:price><link href="https://x.ir/a1"/></entry></feed>',
    );
    expect(parseFeed(atom, 'XML').items[0]).toMatchObject({
      id: 'A1',
      link: 'https://x.ir/a1',
    });
    expect(parseFeed(Buffer.from('<rss><channel></channel></rss>'), 'XML').items).toEqual([]);
  });

  it('a format it cannot tell is an error, not a guess', () => {
    expect(() => detectFormat(Buffer.from('hello world'), 'AUTO')).toThrow(FeedParseError);
    expect(() => parseFeed(Buffer.from('{"nothing": 1}'), 'JSON')).toThrow(FeedParseError);
  });
});

describe('feed mapping (M2.7)', () => {
  it('prices to rial without a float', () => {
    expect(feedPriceToRial('28900000 IRR', 'IRR')).toBe(28_900_000n);
    expect(feedPriceToRial('IRT 129,000', 'IRR')).toBe(1_290_000n);
    expect(feedPriceToRial('12900.5 IRT', 'IRR')).toBe(129_005n);
    expect(feedPriceToRial('۱۲۹۰۰۰ تومان', 'IRR')).toBe(1_290_000n);
    expect(feedPriceToRial('1290000', 'IRT')).toBe(12_900_000n);
    expect(feedPriceToRial('12.50 USD', 'IRR')).toBeNull();
    expect(feedPriceToRial('', 'IRR')).toBeNull();
    expect(feedPriceToRial(null, 'IRR')).toBeNull();
  });

  it('measurement names, values, materials and enums', () => {
    expect(measurementKeyOf('عرض سینه')).toBe('chest_flat');
    expect(measurementKeyOf('length')).toBe('length');
    expect(measurementKeyOf('رنگ')).toBeNull();
    expect(centimeters('۵۲ سانتی‌متر')).toBe(52);
    expect(centimeters('52.5 cm')).toBe(52.5);
    expect(parseMaterial('پنبه ۹۵٪، الاستان ۵٪')).toEqual([
      { name: 'پنبه', pct: 95 },
      { name: 'الاستان', pct: 5 },
    ]);
    expect(parseMaterial('95% cotton / 5% elastane')).toEqual([
      { name: 'cotton', pct: 95 },
      { name: 'elastane', pct: 5 },
    ]);
    expect(parseMaterial('پنبه 80%، پلی‌استر 40%')).toBeNull();
    expect(attributeValue('pattern', 'راه‌راه')).toBe('STRIPED');
    expect(attributeValue('fit', 'oversized')).toBe('OVERSIZED');
    expect(attributeValue('fit', 'خیلی گشاد')).toBeNull();
  });

  it.each(['merchant.xml', 'merchant.json', 'merchant.csv'])(
    '%s → the same 7 products',
    (file) => {
      const c = counts();
      const format = detectFormat(fixture(file), 'AUTO');
      const products = mapFeed(parseFeed(fixture(file), format).items, 'IRR', c);
      expect(products.map((p) => p.product.externalId)).toEqual([
        'HD-2041',
        'SL-1180',
        'TS-3302',
        'ST-0907',
        'TM-5521',
        'LG-7710',
        'KD-0303',
      ]);
      // The dollar item has no rial price: its variant and its product are dropped and counted.
      expect(c).toEqual({ droppedVariants: 1, droppedAttributes: 0, invalid: 1 });

      const hoodie = products[0];
      expect(hoodie?.feedCategory).toBe('پوشاک زنانه > هودی و سویشرت');
      expect(hoodie?.product).toMatchObject({
        title: 'هودی دورس زنانه یقه گرد',
        description: 'هودی دورس پنبه‌ای با کلاه و جیب کانگورویی، مناسب ورزش و پیاده‌روی.',
        gender: 'FEMALE',
        kids: false,
        publish: true,
        attributes: {
          fit: 'OVERSIZED',
          material: [
            { name: 'پنبه', pct: 80 },
            { name: 'پلی‌استر', pct: 20 },
          ],
          pattern: 'SOLID',
        },
      });
      expect(hoodie?.product.variants).toHaveLength(6);
      const blackS = hoodie?.product.variants.find(
        (v) => v.colorName === 'مشکی' && v.size === 'S',
      );
      expect(blackS).toMatchObject({ priceRial: 24_500_000n, compareAtRial: 28_900_000n });
      const greyM = hoodie?.product.variants.find(
        (v) => v.colorName === 'طوسی ملانژ' && v.size === 'M',
      );
      expect(greyM).toMatchObject({ priceRial: 28_900_000n, compareAtRial: null });
      expect(hoodie?.product.measurements).toContainEqual({
        size: 'L',
        key: 'chest_flat',
        valueCm: 58,
      });
      expect(hoodie?.images.map((i) => i.url)).toEqual([
        `${BASE}/garment-1200x1600.jpg`,
        `${BASE}/garment-600x800.jpg`,
      ]);

      expect(products[3]?.product.attributes?.pattern).toBe('STRIPED');
      const leggings = products[5]?.product.variants ?? [];
      expect(leggings.find((v) => v.size === 'L')?.isAvailable).toBe(false);
      expect(products[6]?.product.kids).toBe(true);
    },
  );

  it('the content hash changes only when the product does', () => {
    const items = parseFeed(fixture('merchant.json'), 'JSON').items;
    const a = mapFeed(items, 'IRR', counts());
    const b = mapFeed(items, 'IRR', counts());
    expect(a.map((p) => p.hash)).toEqual(b.map((p) => p.hash));
    const changed = items.map((i) => (i.id === 'SL-1180-007' ? { ...i, price: '1 IRR' } : i));
    const c = mapFeed(changed, 'IRR', counts());
    expect(c[1]?.hash).not.toBe(a[1]?.hash);
    expect(c[0]?.hash).toBe(a[0]?.hash);
  });
});

describe('feed export (M2.7)', () => {
  const shop = { slug: 'tanpoosh', name: 'تن‌پوش آریا', siteUrl: 'https://stylist.ir' };
  const image = (id: string, colorName: string | null) => ({
    id,
    colorName,
    aiGenerated: false,
    width: 1200,
    height: 1600,
    w400: `https://media.stylist.ir/${id}-400.webp`,
    w1200: `https://media.stylist.ir/${id}-1200.webp`,
  });
  const product: PublicProduct = {
    id: 'p1',
    title: 'هودی دورس زنانه یقه گرد',
    description: 'هودی دورس پنبه‌ای & گرم <نرم>',
    categoryId: 'top.hoodie',
    categoryName: 'هودی و سویشرت',
    gender: 'FEMALE',
    modelHeightCm: 170,
    modelWearsSize: 'M',
    showAiBadge: false,
    imageExperiment: false,
    images: [image('i1', 'مشکی'), image('i2', 'طوسی')],
    variants: [
      {
        id: 'v1',
        colorName: 'مشکی',
        colorHex: '#111111',
        size: 'M',
        priceRial: '24500000',
        compareAtRial: '28900000',
        available: true,
      },
      {
        id: 'v2',
        colorName: 'طوسی',
        colorHex: null,
        size: 'L',
        priceRial: '28900000',
        compareAtRial: null,
        available: false,
      },
    ],
    colors: ['مشکی', 'طوسی'],
    sizes: ['M', 'L'],
    minPriceRial: '24500000',
    maxPriceRial: '28900000',
    measurementKeys: ['length', 'chest_flat'],
    measurements: [
      { size: 'M', key: 'length', valueCm: 68, source: 'MERCHANT_MEASURED' },
      { size: 'L', key: 'length', valueCm: 70, source: 'MERCHANT_MEASURED' },
    ],
    sizeVerified: true,
    attributes: [{ key: 'fit', value: 'OVERSIZED' }],
    updatedAt: '2026-12-08T10:00:00.000Z',
  };
  const items = exportItems(shop, [product]);

  it('one item per variant, sale price from compareAt, images of its color first', () => {
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: 'v1',
      itemGroupId: 'p1',
      link: 'https://stylist.ir/s/tanpoosh/p/p1',
      imageLink: 'https://media.stylist.ir/i1-1200.webp',
      priceRial: '28900000',
      salePriceRial: '24500000',
      available: true,
    });
    expect(items[1]).toMatchObject({ priceRial: '28900000', salePriceRial: null, available: false });
  });

  it('Google XML reads back through our own parser (round trip)', () => {
    const xml = googleXml(shop, items);
    expect(xml).toContain('xmlns:g="http://base.google.com/ns/1.0"');
    expect(xml).toContain('&amp; گرم &lt;نرم&gt;');
    const back = parseFeed(Buffer.from(xml), 'XML');
    expect(back.items).toHaveLength(2);
    const mapped = mapFeed(back.items, 'IRR', counts());
    expect(mapped).toHaveLength(1);
    expect(mapped[0]?.product).toMatchObject({
      externalId: 'p1',
      title: 'هودی دورس زنانه یقه گرد',
      gender: 'FEMALE',
      attributes: { fit: 'OVERSIZED' },
    });
    expect(mapped[0]?.product.variants.map((v) => [v.size, v.priceRial, v.compareAtRial])).toEqual(
      [
        ['M', 24_500_000n, 28_900_000n],
        ['L', 28_900_000n, null],
      ],
    );
    expect(mapped[0]?.product.measurements).toEqual([
      { size: 'M', key: 'length', valueCm: 68 },
      { size: 'L', key: 'length', valueCm: 70 },
    ]);
  });

  it('CSV reads back too; JSON for aggregators names its currency', () => {
    const back = parseFeed(Buffer.from(feedCsv(items)), 'CSV');
    expect(back.items.map((i) => [i.id, i.price, i.salePrice])).toEqual([
      ['v1', '28900000 IRR', '24500000 IRR'],
      ['v2', '28900000 IRR', null],
    ]);
    const json = JSON.parse(aggregatorJson(shop, items)) as {
      currency: string;
      products: { page_unique: string; price: string; old_price: string | null }[];
    };
    expect(json.currency).toBe('IRR');
    expect(json.products[0]).toMatchObject({
      page_unique: 'v1',
      price: '24500000',
      old_price: '28900000',
    });
  });
});
