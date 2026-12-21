import { createHash } from 'node:crypto';
import type { FeatureChangeBody, FeatureState } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import {
  applyChange,
  assertFeatureTarget,
  featureEditor,
  switchOf,
} from '../../src/modules/admin/admin-features.controller';

const empty: FeatureState = { global: {}, shops: {}, users: {} };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

describe('featureEditor (ADR 0074)', () => {
  it('needs SUPER_ADMIN, and a listed phone when the list is set', () => {
    const none = { FEATURE_ADMIN_PHONES_SHA256: [] as string[] };
    const listed = { FEATURE_ADMIN_PHONES_SHA256: [sha('+989120000001')] };
    expect(featureEditor(none, 'SUPER_ADMIN', '+989120000009')).toBe(true);
    expect(featureEditor(none, 'SUPPORT', '+989120000009')).toBe(false);
    expect(featureEditor(none, null, null)).toBe(false);
    expect(featureEditor(listed, 'SUPER_ADMIN', '+989120000001')).toBe(true);
    expect(featureEditor(listed, 'SUPER_ADMIN', '+989120000009')).toBe(false);
    expect(featureEditor(listed, 'SUPER_ADMIN', null)).toBe(false);
    expect(featureEditor(listed, 'SUPPORT', '+989120000001')).toBe(false);
  });
});

describe('applyChange', () => {
  const on: FeatureChangeBody = {
    feature: 'studio.dress',
    target: { kind: 'SHOP', id: 'shop1' },
    enabled: true,
  };

  it('sets a shop switch, then removes it and drops the empty bucket', () => {
    const state = applyChange(empty, on);
    expect(state.shops).toEqual({ shop1: { 'studio.dress': true } });
    expect(switchOf(state, on)).toBe(true);
    const back = applyChange(state, { ...on, enabled: null });
    expect(back.shops).toEqual({});
    expect(switchOf(back, on)).toBeNull();
  });

  it('refuses a target kind the feature has no switch for', () => {
    expect(() => {
      assertFeatureTarget(on);
    }).not.toThrow();
    expect(() => {
      assertFeatureTarget({ ...on, target: { kind: 'USER', id: 'u1' } });
    }).toThrow(DomainError);
  });
});
