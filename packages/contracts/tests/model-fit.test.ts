import { describe, expect, it } from 'vitest';
import { createStudioJobBody, modelBody, modelBodySize, modelFit } from '../src';
import type { SizingProduct } from '../src';

// ADR 0079 «پوشاندن بر اساس سایز تن مدل».
const SIZES = ['S', 'M', 'L', 'XL'];
const shirt: SizingProduct = {
  categoryId: 'top.shirt',
  gender: 'FEMALE',
  sizes: SIZES,
  measurements: SIZES.flatMap((size, i) => [
    { size, key: 'chest_flat', valueCm: 48 + 3 * i, source: 'MERCHANT_MEASURED' as const },
    { size, key: 'length', valueCm: 64 + 2 * i, source: 'MERCHANT_MEASURED' as const },
    { size, key: 'sleeve_length', valueCm: 58 + i, source: 'MERCHANT_MEASURED' as const },
  ]),
  attributes: [],
};
const slim = { gender: 'FEMALE' as const, heightCm: 165, bodyShape: 'SLIM' as const };

describe('model body size', () => {
  it('comes from the build unless the merchant sets it', () => {
    expect(modelBodySize('FEMALE', 'SLIM')).toBe('S');
    expect(modelBodySize('FEMALE', null)).toBe('M');
    expect(modelBodySize('MALE', 'ATHLETIC')).toBe('L');
    expect(modelBodySize('FEMALE', 'SLIM', 'XL')).toBe('XL');
  });

  it('a curvy body is wider at the hip than an average one of the same size', () => {
    const avg = modelBody('FEMALE', 'L', 'AVERAGE');
    const curvy = modelBody('FEMALE', 'L', 'CURVY');
    expect(curvy.hip).toBeGreaterThan(avg.hip);
    expect(curvy.waist).toBeLessThan(avg.waist);
  });
});

describe('modelFit', () => {
  const fit = (size: string | null, extra: object = {}) =>
    modelFit({
      product: shirt,
      garmentKind: 'TOP',
      size,
      modelWearsSize: null,
      model: { ...slim, bodySize: null },
      ...extra,
    });

  it('a larger size than suits the model sits loose; its own lengths give the hem', () => {
    const xl = fit('XL');
    expect(xl).toMatchObject({ wornSize: 'XL', modelSize: 'S', bestSize: 'M', step: 2 });
    expect(xl.ease).toEqual([{ key: 'chest', label: 'LOOSE', diffCm: 29 }]);
    expect(xl.lengths).toMatchObject({ lengthCm: 70, sleeveCm: 61 });
    expect(xl.hem).not.toBeNull();
    expect(xl.sleeve).toBe('PAST_WRIST');
    expect(fit('S').ease[0]?.label).toBe('TIGHT');
    expect(fit('S').step).toBe(-1);
  });

  it('no size: «مدل سایز … پوشیده», else the size that suits the model', () => {
    expect(fit(null).wornSize).toBe('M');
    expect(fit(null, { modelWearsSize: 'L' }).wornSize).toBe('L');
    // An unknown size is never used.
    expect(fit('3XL').wornSize).toBe('M');
  });

  it('without measurements: a size but no fit or hem (the garment image decides)', () => {
    const bare = modelFit({
      product: { ...shirt, measurements: [] },
      garmentKind: 'TOP',
      size: 'L',
      modelWearsSize: null,
      model: { ...slim, bodySize: null },
    });
    expect(bare).toMatchObject({ wornSize: 'L', bestSize: null, step: null, ease: [], hem: null });
  });

  it('the dress body takes a size and a model size, both optional', () => {
    const body = createStudioJobBody.parse({ tool: 'DRESS', productId: 'p1' });
    expect(body).toMatchObject({ size: null, modelSize: null });
    expect(
      createStudioJobBody.safeParse({ tool: 'DRESS', productId: 'p1', modelSize: 'XXL' }).success,
    ).toBe(false);
  });
});
