// M1.7 ب pure rules of StudioToolsService: when a reject gives credits back, and what a job tells
// the studio about itself.
import { describe, expect, it } from 'vitest';
import {
  autoGender,
  autoPersona,
  metaOf,
  refundable,
} from '../../src/modules/studio/studio-tools.service';

describe('reject refund rule', () => {
  const borderline = [{ verdict: 'PASS' }, { verdict: 'BORDERLINE' }];
  const clean = [{ verdict: 'PASS' }];
  it('only SHAPE_CHANGED or COLOR_WRONG, and only on a borderline QC', () => {
    expect(refundable('COLOR_WRONG', borderline)).toBe(true);
    expect(refundable('SHAPE_CHANGED', borderline)).toBe(true);
    expect(refundable('COLOR_WRONG', clean)).toBe(false);
    expect(refundable('LOOKS_AI', borderline)).toBe(false);
    expect(refundable('LENGTH_CHANGED', borderline)).toBe(false);
    expect(refundable('COLOR_WRONG', [])).toBe(false);
  });
});

describe('job meta', () => {
  it('reads the studio block of a dress or product-shot input', () => {
    const studio = {
      productId: 'p1',
      colorName: 'قرمز',
      personaId: 'public-persona-f1',
      noReferenceAngle: true,
      regenerateOf: null,
    };
    const input = {
      refs: [{ mediaId: 'm1', role: 'GARMENT' }],
      structured: { category: 'top.shirt' },
      studio,
    };
    // A job stored before M2.5 reads with the new fields' defaults (no batch, one product).
    expect(metaOf('STUDIO_DRESS', input)).toEqual({ ...studio, batchId: null, productIds: [] });
    expect(metaOf('STUDIO_DRESS', { ...input, studio: undefined })).toBeNull();
    expect(metaOf('STUDIO_DRESS', { nonsense: true })).toBeNull();
  });

  it('a model-create job points at its persona', () => {
    const description = {
      gender: 'MALE',
      ageBand: '26_35',
      heightCm: 180,
      bodyShape: 'ATHLETIC',
      skinTone: 'OLIVE',
      hair: 'SHORT',
    };
    expect(
      metaOf('STUDIO_MODEL_CREATE', { personaId: 'x1', description, text: null }),
    ).toMatchObject({ personaId: 'x1', productId: null, noReferenceAngle: false });
  });
});

describe('automatic model (ADR 0063)', () => {
  it("is an adult of the product's gender at the shop's model height", () => {
    expect(autoPersona('FEMALE', 172, null)).toEqual({
      gender: 'FEMALE',
      ageBand: '26_35',
      heightCm: 172,
      bodyShape: 'AVERAGE',
      skinTone: 'MEDIUM',
      hair: 'BANDANA',
    });
    expect(autoPersona('MALE', null, null)).toMatchObject({ heightCm: 180, hair: 'SHORT' });
  });
  it('reads the gender from the title when the product carries none', () => {
    const of = (title: string, gender: 'UNISEX' | 'MALE' | 'FEMALE' = 'UNISEX') =>
      autoGender({ title, gender });
    expect(of('بلوز مردانه A050')).toBe('MALE');
    expect(of('مانتو زنانه A012')).toBe('FEMALE');
    expect(of('هودی اسپرت A011')).toBe('FEMALE');
    expect(of('تیشرت زنانه و مردانه')).toBe('FEMALE');
    expect(of('بلوز زنانه', 'MALE')).toBe('MALE'); // the merchant's own value wins
    expect(autoGender(null)).toBe('FEMALE');
  });
  it('covers the hair under a headscarf, not under a cap', () => {
    expect(autoPersona('FEMALE', null, 'SCARF').hair).toBe('COVERED');
    expect(autoPersona('FEMALE', null, 'CAP').hair).toBe('LONG_STRAIGHT');
    // Owner request 2026-12-20: the bandana by default, the loose shawl when chosen.
    expect(autoPersona('FEMALE', null, 'BANDANA').hair).toBe('BANDANA');
    expect(autoPersona('FEMALE', null, 'LOOSE_SHAWL').hair).toBe('LOOSE_SHAWL');
  });
  it('takes the build of the chosen body size (ADR 0079)', () => {
    expect(autoPersona('FEMALE', null, null).bodyShape).toBe('AVERAGE');
    expect(autoPersona('FEMALE', null, null, 'S').bodyShape).toBe('SLIM');
    expect(autoPersona('MALE', null, null, 'L').bodyShape).toBe('AVERAGE');
    expect(autoPersona('FEMALE', null, null, '2XL').bodyShape).toBe('PLUS');
  });

  it('keeps the height inside the description bounds', () => {
    expect(autoPersona('FEMALE', 140, null).heightCm).toBe(168);
    expect(autoPersona('FEMALE', 175.4, null).heightCm).toBe(175);
  });
});
