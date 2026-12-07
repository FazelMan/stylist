// M1.7 ب pure rules of StudioToolsService: when a reject gives credits back, and what a job tells
// the studio about itself.
import { describe, expect, it } from 'vitest';
import { metaOf, refundable } from '../../src/modules/studio/studio-tools.service';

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
