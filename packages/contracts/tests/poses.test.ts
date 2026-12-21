// The pose library (owner request 2026-12-20, ADR 0078).
import { describe, expect, it } from 'vitest';
import { POSE_GROUPS, STUDIO_POSES, posesFor } from '../src/jobs';
import { createStudioJobBody } from '../src/studio';

describe('pose library', () => {
  it('every pose is in exactly one group', () => {
    const grouped = Object.values(POSE_GROUPS).flat();
    expect(grouped.length).toBe(STUDIO_POSES.length);
    expect(new Set(grouped)).toEqual(new Set(STUDIO_POSES));
    expect(STUDIO_POSES.length).toBeGreaterThanOrEqual(25);
  });

  it('kind-bound poses are offered only where they suit the garment', () => {
    expect(posesFor('OUTERWEAR')).toContain('OPEN_JACKET');
    expect(posesFor('TOP')).not.toContain('OPEN_JACKET');
    expect(posesFor('TOP')).toContain('HALF_BODY_SMILE');
    expect(posesFor('BOTTOM')).not.toContain('HALF_BODY_SMILE');
    expect(posesFor(null)).not.toContain('OPEN_JACKET');
    expect(posesFor(null)).toContain('HAND_ON_HIP');
  });

  it('a dress job takes an optional pose', () => {
    const body = createStudioJobBody.parse({ tool: 'DRESS', productId: 'p1' });
    expect(body).toMatchObject({ pose: null });
    expect(
      createStudioJobBody.parse({ tool: 'DRESS', productId: 'p1', pose: 'LEAN_WALL' }),
    ).toMatchObject({ pose: 'LEAN_WALL' });
    expect(() =>
      createStudioJobBody.parse({ tool: 'DRESS', productId: 'p1', pose: 'SITTING' }),
    ).toThrow();
  });
});
