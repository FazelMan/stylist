import { describe, expect, it } from 'vitest';
import {
  FEATURES,
  FEATURE_KEYS,
  featureChangeBody,
  featureDefault,
  featureStateSchema,
  resolveFeature,
  studioFeature,
} from '../src/features';
import { aiStatusStudioType } from '../src/jobs';

const empty = featureStateSchema.parse({});

describe('feature registry (ADR 0074)', () => {
  it('lists every key once and starts only READY features', () => {
    expect(FEATURES.map((f) => f.key).sort()).toEqual([...FEATURE_KEYS].sort());
    for (const f of FEATURES) {
      expect(featureDefault(f.key)).toBe(f.readiness === 'READY');
      // A feature that is not READY says what is missing.
      if (f.readiness !== 'READY') expect(f.missing.length).toBeGreaterThan(0);
    }
    expect(resolveFeature(empty, 'tryon')).toBe(false);
    expect(resolveFeature(empty, 'studio.dress')).toBe(false);
    expect(resolveFeature(empty, 'publicSearch')).toBe(true);
  });

  it('a user switch beats a shop switch, which beats the global value', () => {
    const state = featureStateSchema.parse({
      global: { 'studio.dress': true },
      shops: { s1: { 'studio.dress': false } },
      users: { u1: { 'studio.dress': true } },
    });
    expect(resolveFeature(state, 'studio.dress')).toBe(true);
    expect(resolveFeature(state, 'studio.dress', { shopId: 's1' })).toBe(false);
    expect(resolveFeature(state, 'studio.dress', { shopId: 's1', userId: 'u1' })).toBe(true);
    expect(resolveFeature(state, 'studio.dress', { shopId: 's2' })).toBe(true);
  });

  it('refuses unknown keys and removing a global value', () => {
    expect(featureStateSchema.safeParse({ global: { nope: true } }).success).toBe(false);
    expect(
      featureChangeBody.safeParse({ feature: 'tryon', target: { kind: 'GLOBAL' }, enabled: null })
        .success,
    ).toBe(false);
    expect(
      featureChangeBody.safeParse({
        feature: 'tryon',
        target: { kind: 'SHOP', id: 's1' },
        enabled: null,
      }).success,
    ).toBe(true);
  });
});

describe('studio switches (ADR 0074, ADR 0082)', () => {
  it('DRESS, RESTYLE and RACK have their own switch, every other tool shares one', () => {
    expect(studioFeature('DRESS')).toBe('studio.dress');
    expect(studioFeature('RESTYLE')).toBe('studio.restyle');
    expect(studioFeature('RACK')).toBe('studio.rack');
    for (const tool of ['MODEL_CREATE', 'PRODUCT_SHOT', 'GARMENT_EXTRACT']) {
      expect(studioFeature(tool)).toBe('studio.tools');
    }
    // A switch that is not READY starts off for every shop.
    for (const key of ['studio.restyle', 'studio.rack', 'photoshoot'] as const) {
      expect(resolveFeature(empty, key, { shopId: 's1' })).toBe(false);
    }
  });

  it('ai-status answers alone only for the switched studio types', () => {
    expect(aiStatusStudioType('STUDIO_DRESS')).toBe('STUDIO_DRESS');
    expect(aiStatusStudioType('STUDIO_RESTYLE')).toBe('STUDIO_RESTYLE');
    expect(aiStatusStudioType('STUDIO_RACK')).toBe('STUDIO_RACK');
    expect(aiStatusStudioType('PHOTOSHOOT_SHOT')).toBe('PHOTOSHOOT_SHOT');
    expect(aiStatusStudioType('IDENTITY_PACK_CREATE')).toBe('IDENTITY_PACK_CREATE');
    expect(aiStatusStudioType('CONSUMER_TRYON')).toBeUndefined();
    expect(aiStatusStudioType('STUDIO_MODEL_CREATE')).toBeUndefined();
    expect(aiStatusStudioType(undefined)).toBeUndefined();
  });
});
