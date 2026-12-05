import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MEASUREMENT_RANGES,
  type HealthInput,
  canOverwrite,
  computeHealth,
  dataSourceSchema,
  isInRange,
  isSizeVerified,
  mainAttributeKeys,
  measurementWarnings,
  normalizeSize,
  parseToman,
  putAttributesBody,
  rialSchema,
  rialToToman,
  sizeRank,
  sizeSchema,
  sortSizes,
  tomanToRial,
} from '../src/catalog';
import {
  catalogEndpoints,
  putMeasurementsBody,
  putVariantsBody,
  uploadUrlBody,
} from '../src/products';

describe('provenance priority (CLAUDE.md rule 6)', () => {
  const sources = dataSourceSchema.options;

  it('AI, size charts, feedback and unknown never overwrite a merchant value', () => {
    for (const existing of ['MERCHANT_MEASURED', 'MERCHANT_DECLARED'] as const) {
      for (const incoming of ['SIZE_CHART', 'AI_EXTRACTED', 'USER_FEEDBACK', 'UNKNOWN'] as const) {
        expect({ existing, incoming, ok: canOverwrite(existing, incoming) }).toEqual({
          existing,
          incoming,
          ok: false,
        });
      }
    }
  });

  it('AI never overwrites a size chart, but may replace AI or unknown', () => {
    expect(canOverwrite('SIZE_CHART', 'AI_EXTRACTED')).toBe(false);
    expect(canOverwrite('AI_EXTRACTED', 'AI_EXTRACTED')).toBe(true);
    expect(canOverwrite('UNKNOWN', 'AI_EXTRACTED')).toBe(true);
  });

  it('the merchant may always state a value', () => {
    for (const existing of sources) {
      expect(canOverwrite(existing, 'MERCHANT_DECLARED')).toBe(true);
      expect(canOverwrite(existing, 'MERCHANT_MEASURED')).toBe(true);
    }
  });
});

describe('sizes', () => {
  it('normalizes typed sizes', () => {
    expect(normalizeSize(' xl ')).toBe('XL');
    expect(normalizeSize('XXL')).toBe('2XL');
    expect(normalizeSize('۳۸')).toBe('38');
    expect(normalizeSize('فری سایز')).toBe('FREE');
    expect(sizeSchema.safeParse('M/L').success).toBe(true);
    expect(sizeSchema.safeParse('بزرگ').success).toBe(false);
  });

  it('orders alpha and numeric sizes; FREE is not comparable', () => {
    expect(sortSizes(['XL', 'S', 'M', 'FREE', 'L'])).toEqual(['S', 'M', 'L', 'XL', 'FREE']);
    expect(sortSizes(['42', '38', '40'])).toEqual(['38', '40', '42']);
    expect(sizeRank('FREE')).toBeNull();
  });

  it('warns when a larger size has a smaller measurement (task 3)', () => {
    expect(
      measurementWarnings([
        { size: 'M', key: 'chest_flat', valueCm: 52 },
        { size: 'S', key: 'chest_flat', valueCm: 50 },
        { size: 'L', key: 'chest_flat', valueCm: 51 },
        { size: 'FREE', key: 'chest_flat', valueCm: 10 },
        { size: 'S', key: 'length', valueCm: 60 },
        { size: 'M', key: 'length', valueCm: 62 },
      ]),
    ).toEqual([{ key: 'chest_flat', smallerSize: 'M', largerSize: 'L' }]);
  });

  it('checks the configured range (Q64)', () => {
    expect(isInRange(DEFAULT_MEASUREMENT_RANGES, 'chest_flat', 52)).toBe(true);
    expect(isInRange(DEFAULT_MEASUREMENT_RANGES, 'chest_flat', 520)).toBe(false);
    expect(isInRange(DEFAULT_MEASUREMENT_RANGES, 'unknown_key', 10)).toBe(false);
  });
});

describe('money (CLAUDE.md rule 4)', () => {
  it('parses toman as typed and converts to rial BigInt', () => {
    expect(parseToman('۱٬۲۵۰٬۰۰۰')).toBe(1_250_000n);
    expect(parseToman('1,250,000')).toBe(1_250_000n);
    expect(parseToman('12.5')).toBeNull();
    expect(parseToman('-5')).toBeNull();
    expect(tomanToRial(1_250_000n)).toBe(12_500_000n);
    expect(rialToToman('12500000')).toBe(1_250_000n);
  });

  it('carries rial as a digit string and refuses floats and tiny prices', () => {
    expect(rialSchema.parse('12500000')).toBe(12_500_000n);
    expect(rialSchema.safeParse(12500000).success).toBe(false);
    expect(rialSchema.safeParse('12.5').success).toBe(false);
    expect(rialSchema.safeParse('999').success).toBe(false);
  });
});

describe('request bodies', () => {
  const v = (colorName: string, size: string) => ({ colorName, size, priceRial: '1000000' });

  it('variants: a duplicate color × size is refused with VARIANT_DUPLICATE', () => {
    const res = putVariantsBody.safeParse({ variants: [v('مشکی', 'M'), v(' مشکی ', 'm')] });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0]?.message).toBe('VARIANT_DUPLICATE');
    expect(putVariantsBody.parse({ variants: [v('مشکی', 'M')] }).variants[0]).toMatchObject({
      priceRial: 1_000_000n,
      isAvailable: true,
      stock: null,
    });
  });

  it('variants: at most 200', () => {
    const many = Array.from({ length: 201 }, (_, i) => v(`c${String(i)}`, 'M'));
    expect(putVariantsBody.safeParse({ variants: many }).error?.issues[0]?.message).toBe(
      'VARIANT_LIMIT',
    );
  });

  it('measurements: rounds to one decimal and refuses unknown keys', () => {
    expect(
      putMeasurementsBody.parse({ values: [{ size: 'm', key: 'length', valueCm: 70.26 }] }),
    ).toEqual({ measured: false, values: [{ size: 'M', key: 'length', valueCm: 70.3 }] });
    expect(
      putMeasurementsBody.safeParse({ values: [{ size: 'M', key: 'neck', valueCm: 4 }] }).error
        ?.issues[0]?.message,
    ).toBe('MEASUREMENT_KEY_INVALID');
  });

  it('attributes: enum values only, unknown keys refused, null removes', () => {
    expect(putAttributesBody.parse({ attributes: { fit: 'SLIM', pattern: null } })).toEqual({
      attributes: { fit: 'SLIM', pattern: null },
    });
    expect(putAttributesBody.safeParse({ attributes: { fit: 'TIGHT' } }).success).toBe(false);
    expect(putAttributesBody.safeParse({ attributes: { colour: 'red' } }).success).toBe(false);
    expect(
      putAttributesBody.safeParse({
        attributes: {
          material: [
            { name: 'پنبه', pct: 80 },
            { name: 'پلی‌استر', pct: 30 },
          ],
        },
      }).success,
    ).toBe(false);
  });

  it('upload: only JPEG, PNG or WebP up to 15 MB (docs/03 §2, Q61)', () => {
    expect(
      uploadUrlBody.safeParse({ contentType: 'image/heic', bytes: 10 }).error?.issues[0]?.message,
    ).toBe('MEDIA_TOO_LARGE'.replace('TOO_LARGE', 'TYPE_UNSUPPORTED'));
    expect(
      uploadUrlBody.safeParse({ contentType: 'image/png', bytes: 15 * 1024 * 1024 + 1 }).error
        ?.issues[0]?.message,
    ).toBe('MEDIA_TOO_LARGE');
  });

  it('every catalog seller endpoint lives under /v1/shops/:shopId', () => {
    for (const [name, e] of Object.entries(catalogEndpoints)) {
      if (name === 'categories') continue;
      expect(e.path.startsWith('/v1/shops/:shopId/')).toBe(true);
    }
  });
});

describe('health score (docs/02 §4, Q66)', () => {
  const complete: HealthInput = {
    title: 'شلوار جین راسته',
    description: 'جین نخی با دوخت دوبل و جیب‌های پشت، مناسب استفاده روزمره',
    categoryIsLeaf: true,
    garmentKind: 'BOTTOM',
    measurementKeys: ['waist_flat', 'inseam'],
    images: [{ colorName: 'آبی' }, { colorName: 'آبی' }],
    attributes: ['fit', 'leg_shape', 'pattern', 'material'].map((key) => ({
      key,
      source: 'MERCHANT_DECLARED' as const,
    })),
    activeSizes: ['38', '40'],
    measurements: ['38', '40'].flatMap((size) =>
      ['waist_flat', 'inseam'].map((key) => ({ size, key })),
    ),
  };

  it('a complete product scores 100', () => {
    const h = computeHealth(complete);
    expect(h.score).toBe(100);
    expect(h.items.every((i) => i.done)).toBe(true);
  });

  it('each missing part costs its weight', () => {
    expect(computeHealth({ ...complete, description: null }).score).toBe(90);
    expect(computeHealth({ ...complete, categoryIsLeaf: false }).score).toBe(90);
    expect(computeHealth({ ...complete, images: [{ colorName: 'آبی' }] }).score).toBe(85);
    expect(
      computeHealth({ ...complete, images: [{ colorName: null }, { colorName: 'آبی' }] }).score,
    ).toBe(95);
    expect(computeHealth({ ...complete, measurements: complete.measurements.slice(1) }).score).toBe(
      65,
    );
  });

  it('main attributes count only when the merchant confirmed them', () => {
    const ai = complete.attributes.map((a) => ({ ...a, source: 'AI_EXTRACTED' as const }));
    expect(computeHealth({ ...complete, attributes: ai }).score).toBe(85);
    expect(mainAttributeKeys('TOP')).toContain('length_class');
  });

  it('uses configured weights', () => {
    const h = computeHealth(
      { ...complete, measurements: [] },
      {
        title: 20,
        description: 20,
        exactCategory: 20,
        twoImages: 10,
        imageColors: 10,
        mainAttributes: 10,
        measurements: 10,
      },
    );
    expect(h.score).toBe(90);
  });

  it('the verified-size badge needs merchant sources for every available size', () => {
    const m = complete.measurements.map((x) => ({ ...x, source: 'MERCHANT_MEASURED' as const }));
    expect(isSizeVerified(complete.measurementKeys, complete.activeSizes, m)).toBe(true);
    const withAi = [
      ...m.slice(1),
      { size: '38', key: 'waist_flat', source: 'AI_EXTRACTED' as const },
    ];
    expect(isSizeVerified(complete.measurementKeys, complete.activeSizes, withAi)).toBe(false);
  });
});
