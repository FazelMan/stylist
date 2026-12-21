// «فقط تصاویر با حجاب», the loose shawl «شال رها» and the bandana «بندانا» (owner request 2026-12-20).
import { describe, expect, it } from 'vitest';
import {
  FULL_COVER_HEADWEAR,
  HEADWEAR,
  HEAD_COVER_HAIR,
  defaultModelHair,
  effectiveHeadwear,
  personaDescriptionSchema,
} from '../src/jobs';

describe('headwear', () => {
  it('the loose shawl is selectable but never counts as full cover', () => {
    expect(HEADWEAR).toContain('LOOSE_SHAWL');
    expect(FULL_COVER_HEADWEAR).not.toContain('LOOSE_SHAWL');
  });

  it('a hijab-only shop turns the loose shawl (and bare heads) into a scarf', () => {
    expect(effectiveHeadwear('LOOSE_SHAWL', false)).toBe('LOOSE_SHAWL');
    expect(effectiveHeadwear('LOOSE_SHAWL', true)).toBe('SCARF');
    expect(effectiveHeadwear(null, true)).toBe('SCARF');
    expect(effectiveHeadwear('SHAWL', true)).toBe('SHAWL');
  });

  it('a model can be described as wearing a loose shawl', () => {
    const d = personaDescriptionSchema.parse({
      gender: 'FEMALE',
      ageBand: '26_35',
      heightCm: 166,
      bodyShape: 'AVERAGE',
      skinTone: 'OLIVE',
      hair: 'LOOSE_SHAWL',
    });
    expect(d.hair).toBe('LOOSE_SHAWL');
  });

  it('the bandana is selectable, partial, and the default look of a new woman model', () => {
    expect(HEADWEAR).toContain('BANDANA');
    expect(FULL_COVER_HEADWEAR).not.toContain('BANDANA');
    expect(effectiveHeadwear('BANDANA', true)).toBe('SCARF');
    expect(defaultModelHair('FEMALE')).toBe('BANDANA');
    expect(defaultModelHair('MALE')).toBe('SHORT');
    // First in the form, and counted as a covered head by the library filters.
    expect(personaDescriptionSchema.shape.hair.options[0]).toBe('BANDANA');
    expect(HEAD_COVER_HAIR).toContain('BANDANA');
  });
});
