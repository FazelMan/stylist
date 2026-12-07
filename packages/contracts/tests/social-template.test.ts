import { describe, expect, it } from 'vitest';
import { SOCIAL_ASPECTS, cropRect, saleAllowed } from '../src';

const src = { width: 1200, height: 1600 }; // a 3:4 product photo

describe('cropRect (M2.5)', () => {
  it('zoom 1 covers the output: the largest window of its ratio, centred', () => {
    expect(cropRect(src, SOCIAL_ASPECTS['1:1'], 1, 0, 0)).toEqual({
      x: 0,
      y: 200,
      width: 1200,
      height: 1200,
    });
    const story = cropRect(src, SOCIAL_ASPECTS['9:16'], 1, 0, 0);
    expect(story.height).toBe(1600);
    expect(story.width).toBeCloseTo(900);
    expect(story.x).toBeCloseTo(150);
  });

  it('pan moves edge to edge and never leaves the image', () => {
    const top = cropRect(src, SOCIAL_ASPECTS['1:1'], 1, 0, -1);
    const bottom = cropRect(src, SOCIAL_ASPECTS['1:1'], 1, 0, 1);
    expect(top.y).toBe(0);
    expect(bottom.y + bottom.height).toBe(1600);
    const wild = cropRect(src, SOCIAL_ASPECTS['4:5'], 2, 9, -9);
    expect(wild.x).toBeGreaterThanOrEqual(0);
    expect(wild.y).toBeGreaterThanOrEqual(0);
    expect(wild.x + wild.width).toBeLessThanOrEqual(1200 + 1e-9);
  });

  it('zoom shrinks the window and is capped', () => {
    expect(cropRect(src, SOCIAL_ASPECTS['1:1'], 2, 0, 0).width).toBe(600);
    expect(cropRect(src, SOCIAL_ASPECTS['1:1'], 10, 0, 0).width).toBe(400);
    expect(cropRect(src, SOCIAL_ASPECTS['1:1'], 0.2, 0, 0).width).toBe(1200);
  });
});

describe('saleAllowed', () => {
  it('only with an old price above the current one', () => {
    expect(saleAllowed([{ priceRial: '100', compareAtRial: null }])).toBe(false);
    expect(saleAllowed([{ priceRial: '100', compareAtRial: '100' }])).toBe(false);
    expect(saleAllowed([{ priceRial: '100', compareAtRial: '150' }])).toBe(true);
  });
});
