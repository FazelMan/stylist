import { describe, expect, it } from 'vitest';
import { betaEndpoints } from '../src/private-beta';

const state = betaEndpoints.state.response;
const base = { remaining: 30, cap: 30, day: '2026-12-19' };

describe('private beta state', () => {
  it('keeps the worker reason codes and the refusing checks', () => {
    const parsed = state.parse({
      ...base,
      status: 'review_unavailable',
      reason: {
        stage: 'review',
        error: 'RATE_LIMITED',
        detail: null,
        tries: 3,
        seconds: 9.2,
        paid: false,
      },
      results: [
        {
          model: 'nano-banana-3',
          status: 'quality',
          cents: 3,
          seconds: 30,
          face: 0.61,
          color: 1.2,
          failed: ['face_preservation'],
          image: 'data:image/webp;base64,AA==',
          review_only: true,
          checks: { face_preservation: 0.61, garment_similarity: null },
        },
      ],
    });
    expect(parsed.reason?.error).toBe('RATE_LIMITED');
    expect(parsed.results?.[0]?.failed).toEqual(['face_preservation']);
    expect(parsed.results?.[0]?.review_only).toBe(true);
  });

  it('accepts states written before the reason codes', () => {
    expect(state.parse({ ...base, status: 'idle' }).reason).toBeUndefined();
  });

  it('rejects a review flag other than true', () => {
    const row = {
      model: 'nano-banana-3',
      status: 'quality',
      cents: 3,
      seconds: 1,
      face: null,
      color: null,
    };
    expect(() =>
      state.parse({ ...base, status: 'done', results: [{ ...row, review_only: false }] }),
    ).toThrow();
  });

  it('rejects an unknown stage and free text in place of a code', () => {
    expect(() =>
      state.parse({ ...base, status: 'photo', reason: { stage: 'model', error: 'X' } }),
    ).toThrow();
    expect(() =>
      state.parse({ ...base, status: 'photo', reason: { stage: 'review', error: 'x'.repeat(41) } }),
    ).toThrow();
  });
});
