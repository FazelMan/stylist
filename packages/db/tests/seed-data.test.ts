import { describe, expect, it } from 'vitest';
import { CATEGORY_SEED, PERSONA_SEED, PLAN_SEED, SETTING_SEED } from '../src/seed-data';

describe('seed data', () => {
  it('lists every parent before its children and has unique ids', () => {
    const seen = new Set<string>();
    for (const c of CATEGORY_SEED) {
      expect(seen.has(c.id)).toBe(false);
      if (c.parentId !== null) expect(seen.has(c.parentId)).toBe(true);
      seen.add(c.id);
    }
  });

  it('never allows consumer try-on for restricted, kids or accessory categories (CLAUDE.md, Q21)', () => {
    const blocked = CATEGORY_SEED.filter((c) => /^(restricted|kids|acc)(\.|$)/.test(c.id));
    expect(blocked.map((c) => c.id)).toContain('restricted.sleepwear');
    expect(blocked.every((c) => !c.consumerTryOnAllowed)).toBe(true);
  });

  it('keeps the docs/02 measurement keys for trousers', () => {
    const trousers = CATEGORY_SEED.find((c) => c.id === 'bottom.trousers');
    expect(trousers?.measurementKeys).toEqual([
      'waist_flat',
      'hip_flat',
      'inseam',
      'leg_opening_flat',
      'rise',
    ]);
  });

  it('stores plan prices as bigint rial (CLAUDE.md rule 4)', () => {
    for (const p of PLAN_SEED) expect(typeof p.priceRialMonthly).toBe('bigint');
  });

  it('has the docs/03 and docs/08 job costs and 24 public personas', () => {
    expect(SETTING_SEED['credits.costs']).toMatchObject({ STUDIO_DRESS: 7, PHOTOSHOOT_SHOT: 10 });
    // 12 everyday models plus 12 sport/loungewear samples (owner request 2026-12-08): both
    // genders, with and without hijab, each with its library photo.
    // Plus 14 catalogue models (owner request 2026-12-20, ADR 0077): 9 women, 5 men; four more
    // were left out because their faces were too close to another model's for face QC.
    expect(PERSONA_SEED).toHaveLength(38);
    expect(PERSONA_SEED.filter((p) => p.gender === 'FEMALE')).toHaveLength(21);
    expect(PERSONA_SEED.filter((p) => p.gender === 'MALE')).toHaveLength(17);
    const hair = PERSONA_SEED.filter((p) => p.gender === 'FEMALE').map((p) => p.description.hair);
    expect(hair).toContain('COVERED');
    expect(hair.some((h) => h !== 'COVERED')).toBe(true);
    expect(new Set(PERSONA_SEED.map((p) => p.id)).size).toBe(38);
    for (const look of ['BANDANA', 'LOOSE_SHAWL'] as const) expect(hair).toContain(look);
  });

  it('has a measurement range for every key a category uses (Q64)', () => {
    const ranges = SETTING_SEED['catalog.measurementRanges'] as Record<
      string,
      { min: number; max: number }
    >;
    const keys = new Set(CATEGORY_SEED.flatMap((c) => c.measurementKeys));
    for (const key of keys) {
      expect({ key, range: ranges[key] }).toEqual({
        key,
        range: { min: expect.any(Number) as number, max: expect.any(Number) as number },
      });
    }
  });

  it('has health weights that add up to 100 (docs/02 §4)', () => {
    const weights = SETTING_SEED['catalog.healthWeights'] as Record<string, number>;
    expect(Object.values(weights).reduce((a, b) => a + b, 0)).toBe(100);
  });
});
