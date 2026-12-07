import { describe, expect, it } from 'vitest';
import {
  type DataSource,
  type SizingProduct,
  adviseSize,
  bodyOf,
  sizeDistance,
  sizeProfileSchema,
  sizingGroup,
} from '../src';

function tee(
  over: Partial<SizingProduct> = {},
  source: DataSource = 'MERCHANT_MEASURED',
  fit: string | null = 'REGULAR',
): SizingProduct {
  const flats = { S: 50, M: 53, L: 56, XL: 59 } as const;
  return {
    categoryId: 'top.tshirt',
    gender: 'MALE',
    sizes: ['L', 'S', 'XL', 'M'],
    measurements: Object.entries(flats).flatMap(([size, chest]) => [
      { size, key: 'chest_flat', valueCm: chest, source },
      { size, key: 'length', valueCm: 66 + Object.keys(flats).indexOf(size) * 2, source },
    ]),
    attributes: fit ? [{ key: 'fit', value: fit }] : [],
    ...over,
  };
}

describe('sizingGroup', () => {
  it('groups categories and refuses sets, accessories and restricted ones', () => {
    expect(sizingGroup('top.tshirt')).toBe('TOP');
    expect(sizingGroup('outer.manteau')).toBe('OUTER');
    expect(sizingGroup('bottom.jeans')).toBe('BOTTOM');
    expect(sizingGroup('one.dress')).toBe('DRESS');
    expect(sizingGroup('one.jumpsuit')).toBe('JUMPSUIT');
    expect(sizingGroup('set.full')).toBeNull();
    expect(sizingGroup('acc.bag')).toBeNull();
    expect(sizingGroup('restricted.swimwear')).toBeNull();
  });
});

describe('adviseSize (body)', () => {
  it('picks the size whose ease fits, with a neighbor as second and a reason', () => {
    const a = adviseSize(tee(), { chestCm: 95 });
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.size).toBe('M'); // 106 - 95 = 11 cm, regular knit 6..14
    expect(['S', 'L']).toContain(a.second);
    expect(a.confidence).toBe('HIGH');
    expect(a.reasons).toEqual([]);
    expect(a.because).toMatchObject({ key: 'chest', label: 'FIT', diffCm: 11 });
    expect(a.because.lowCm).toBeLessThan(11);
    expect(a.because.highCm).toBeGreaterThan(11);
    // Sizes in size order, each with a label.
    expect(a.sizes.map((s) => s.size)).toEqual(['S', 'M', 'L', 'XL']);
    expect(a.sizes[0]?.checks[0]?.label).toBe('TIGHT'); // 100 - 95 = 5 < 6
    expect(a.sizes[3]?.checks[0]?.label).toBe('LOOSE');
  });

  it('labels a too small size tight and prefers loose over tight', () => {
    const a = adviseSize(tee(), { chestCm: 112 });
    expect(a.ok && a.size).toBe('XL');
    if (!a.ok) return;
    expect(a.sizes.find((s) => s.size === 'S')?.checks[0]?.label).toBe('TIGHT');
  });

  it('stretch lowers the floor: a stretchy garment may be smaller', () => {
    const body = { chestCm: 102 };
    const plain = adviseSize(tee(), body);
    const stretchy = adviseSize(
      tee({
        attributes: [
          { key: 'fit', value: 'REGULAR' },
          { key: 'stretch', value: 'HIGH' },
        ],
      }),
      body,
    );
    expect(plain.ok && plain.size).toBe('L');
    expect(stretchy.ok && stretchy.sizes.find((s) => s.size === 'M')?.checks[0]?.label).toBe('FIT');
  });

  it('the fit attribute moves the advice: oversized wants more ease', () => {
    const regular = adviseSize(tee(), { chestCm: 90 });
    const oversized = adviseSize(tee({}, 'MERCHANT_MEASURED', 'OVERSIZED'), { chestCm: 90 });
    expect(regular.ok && regular.size).toBe('S');
    expect(oversized.ok && oversized.size).toBe('XL');
  });

  it('confidence: high only with merchant-measured sizes, entered body and a known fit', () => {
    const declared = adviseSize(tee({}, 'MERCHANT_DECLARED'), { chestCm: 95 });
    expect(declared.ok && declared.confidence).toBe('MEDIUM');
    expect(declared.ok && declared.reasons).toEqual(['MEASUREMENTS_DECLARED']);

    const noFit = adviseSize(tee({}, 'MERCHANT_MEASURED', null), { chestCm: 95 });
    expect(noFit.ok && noFit.confidence).toBe('MEDIUM');
    expect(noFit.ok && noFit.fitAssumed).toBe(true);
    expect(noFit.ok && noFit.reasons).toContain('FIT_UNKNOWN');

    const ai = adviseSize(tee({}, 'AI_EXTRACTED'), { chestCm: 95 });
    expect(ai.ok && ai.confidence).toBe('LOW');

    const estimated = adviseSize(tee(), { heightCm: 178, weightKg: 75, gender: 'MALE' });
    expect(estimated.ok && estimated.confidence).toBe('LOW');
    expect(estimated.ok && estimated.reasons).toContain('BODY_ESTIMATED');

    const fromSize = adviseSize(tee(), { reference: { kind: 'SIZE', size: 'm' } });
    expect(fromSize.ok && fromSize.confidence).toBe('LOW');
    expect(fromSize.ok && fromSize.reasons).toContain('BODY_FROM_SIZE');
  });

  it('uncertainty is wider for less certain sources', () => {
    const measured = adviseSize(tee(), { chestCm: 95 });
    const ai = adviseSize(tee({}, 'AI_EXTRACTED'), { chestCm: 95 });
    if (!measured.ok || !ai.ok) throw new Error('advice expected');
    const width = (c: { lowCm: number; highCm: number }) => c.highCm - c.lowCm;
    expect(width(ai.because)).toBeGreaterThan(width(measured.because));
  });

  it('a usual EU size maps to a body: women 38 is M', () => {
    const body = bodyOf(
      { reference: { kind: 'SIZE', size: '38' }, gender: 'FEMALE' },
      tee({ gender: 'FEMALE' }),
    );
    expect(body.chest).toEqual({ cm: 90, origin: 'FROM_SIZE' });
  });

  it('entered values win over estimates; gender falls back to the product', () => {
    const body = bodyOf({ chestCm: 100, heightCm: 170, weightKg: 70 }, tee());
    expect(body.chest?.origin).toBe('ENTERED');
    expect(body.waist?.origin).toBe('ESTIMATED');
  });

  it('bottoms use waist and hip', () => {
    const jeans: SizingProduct = {
      categoryId: 'bottom.jeans',
      gender: 'FEMALE',
      sizes: ['S', 'M', 'L'],
      measurements: [
        ['S', 35, 48],
        ['M', 37, 50],
        ['L', 39.5, 52.5],
      ].flatMap(([size, w, h]) => [
        {
          size: size as string,
          key: 'waist_flat',
          valueCm: w as number,
          source: 'MERCHANT_MEASURED' as const,
        },
        {
          size: size as string,
          key: 'hip_flat',
          valueCm: h as number,
          source: 'MERCHANT_MEASURED' as const,
        },
      ]),
      attributes: [{ key: 'fit', value: 'REGULAR' }],
    };
    const a = adviseSize(jeans, { waistCm: 71, hipCm: 96 });
    expect(a.ok && a.size).toBe('M');
    expect(a.ok && a.sizes[0]?.checks.map((c) => c.key)).toEqual(['waist', 'hip']);
  });

  it('no advice: category, missing measurements, missing body', () => {
    expect(adviseSize(tee({ categoryId: 'set.full' }), { chestCm: 95 })).toEqual({
      ok: false,
      reason: 'CATEGORY',
    });
    expect(adviseSize(tee({ measurements: [] }), { chestCm: 95 })).toEqual({
      ok: false,
      reason: 'NO_MEASUREMENTS',
    });
    expect(adviseSize(tee(), { waistCm: 80 })).toEqual({ ok: false, reason: 'NEED_BODY' });
    expect(adviseSize(tee(), {})).toEqual({ ok: false, reason: 'NEED_BODY' });
  });

  it('a size missing a needed measurement takes no part', () => {
    const p = tee();
    const a = adviseSize(
      {
        ...p,
        measurements: p.measurements.filter((m) => !(m.size === 'M' && m.key === 'chest_flat')),
      },
      { chestCm: 95 },
    );
    expect(a.ok && a.sizes.map((s) => s.size)).toEqual(['S', 'L', 'XL']);
  });
});

describe('adviseSize (garment reference)', () => {
  it('compares key by key with the shopper own garment, medium confidence at most', () => {
    const a = adviseSize(tee(), {
      reference: { kind: 'GARMENT', measurements: { chest_flat: 55.5, length: 70 } },
    });
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.mode).toBe('GARMENT');
    expect(a.size).toBe('L');
    expect(a.confidence).toBe('MEDIUM');
    expect(a.reasons).toEqual(['GARMENT_REFERENCE']);
    const s = a.sizes.find((v) => v.size === 'S');
    expect(s?.checks.find((c) => c.key === 'chest_flat')?.label).toBe('TIGHT');
    expect(s?.checks.find((c) => c.key === 'length')?.label).toBe('SHORTER');
    const xl = a.sizes.find((v) => v.size === 'XL');
    expect(xl?.checks.find((c) => c.key === 'length')?.label).toBe('LONGER');
  });

  it('no shared key → no advice', () => {
    const a = adviseSize(tee(), { reference: { kind: 'GARMENT', measurements: { inseam: 80 } } });
    expect(a).toEqual({ ok: false, reason: 'NO_MEASUREMENTS' });
  });
});

describe('profile schema and distance', () => {
  it('rejects impossible values', () => {
    expect(sizeProfileSchema.safeParse({ chestCm: 20 }).success).toBe(false);
    expect(sizeProfileSchema.safeParse({ heightCm: 175, weightKg: 70 }).success).toBe(true);
  });
  it('distance in size order', () => {
    expect(sizeDistance(['L', 'S', 'M'], 'S', 'L')).toBe(2);
    expect(sizeDistance(['S'], 'S', 'M')).toBeNull();
  });
});
