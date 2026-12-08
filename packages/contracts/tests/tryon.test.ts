// M1.9: shopper try-on contracts.
import { describe, expect, it } from 'vitest';
import {
  buildOrderText,
  TRYON_LAYERED_VERSION,
  TRYON_MULTI_MIN_ACCEPTANCE,
  createTryonJobBody,
  tryonLayerOf,
  tryonMultiOffered,
  sizeFitBody,
  TRYON_PHOTO_MAX_BYTES,
  tryonFeedbackBody,
  tryonUploadBody,
} from '../src';

describe('createTryonJobBody', () => {
  const base = { shopSlug: 'shop', productId: 'p1' };
  it('needs exactly one of photoId and personaId', () => {
    expect(createTryonJobBody.safeParse({ ...base, photoId: 'ph1' }).success).toBe(true);
    expect(createTryonJobBody.safeParse({ ...base, personaId: 'pe1' }).success).toBe(true);
    expect(createTryonJobBody.safeParse(base).success).toBe(false);
    expect(
      createTryonJobBody.safeParse({ ...base, photoId: 'ph1', personaId: 'pe1' }).success,
    ).toBe(false);
  });
  it('refuses unknown fields', () => {
    expect(createTryonJobBody.safeParse({ ...base, photoId: 'x', userId: 'u' }).success).toBe(
      false,
    );
  });
});

describe('tryonUploadBody', () => {
  it('accepts jpeg/png/webp up to the size limit only', () => {
    const ok = { shopSlug: 'shop', contentType: 'image/jpeg', bytes: 1000 };
    expect(tryonUploadBody.safeParse(ok).success).toBe(true);
    expect(tryonUploadBody.safeParse({ ...ok, contentType: 'image/gif' }).success).toBe(false);
    expect(tryonUploadBody.safeParse({ ...ok, bytes: TRYON_PHOTO_MAX_BYTES + 1 }).success).toBe(
      false,
    );
  });
});

describe('feedback and size fit', () => {
  it('rating 1–4 with coded reasons; retain consent defaults to false', () => {
    expect(tryonFeedbackBody.parse({ rating: 3 })).toEqual({
      rating: 3,
      reasons: [],
      comment: null,
      retainConsent: false,
    });
    expect(tryonFeedbackBody.safeParse({ rating: 5 }).success).toBe(false);
    expect(tryonFeedbackBody.safeParse({ rating: 2, reasons: ['NOPE'] }).success).toBe(false);
  });
  it('size fit is SMALL, OK or LARGE', () => {
    expect(sizeFitBody.safeParse({ fit: 'OK' }).success).toBe(true);
    expect(sizeFitBody.safeParse({ fit: 'HUGE' }).success).toBe(false);
  });
});

describe('order text with a size-fit link', () => {
  it('appends the after-delivery question only when a link is given', () => {
    const order = { title: 'پیراهن', color: null, size: null, productUrl: 'https://x.test/p/1' };
    expect(buildOrderText(order)).not.toContain('سایز مناسب بود');
    expect(buildOrderText({ ...order, fitUrl: 'https://x.test/fit/abc' })).toContain(
      'https://x.test/fit/abc',
    );
  });
});

describe('M3.4 layered try-on (ADR 0032)', () => {
  it('layers: bottom, inner (t-shirt, crop), top, outer; others are not layered', () => {
    expect(tryonLayerOf('bottom.trousers', 'BOTTOM')).toBe('BOTTOM');
    expect(tryonLayerOf('top.tshirt', 'TOP')).toBe('INNER');
    expect(tryonLayerOf('top.crop', 'TOP')).toBe('INNER');
    expect(tryonLayerOf('top.shirt', 'TOP')).toBe('TOP');
    expect(tryonLayerOf('one.dress', 'ONE_PIECE')).toBe('TOP');
    expect(tryonLayerOf('outer.manteau', 'OUTERWEAR')).toBe('OUTER');
    expect(tryonLayerOf('set.full', 'FULL_SET')).toBeNull();
    expect(tryonLayerOf('acc.scarf', 'ACCESSORY')).toBeNull();
    expect(tryonLayerOf('x', null)).toBeNull();
  });

  it('public only after ≥ 70 % on the golden set; before that only the research shops', () => {
    const at = (
      mode: 'OFF' | 'RESEARCH' | 'PUBLIC',
      goldenAcceptance: number | null,
      goldenVersion: string | null = TRYON_LAYERED_VERSION,
      goldenItems: number | null = 60,
    ) => ({ mode, shopIds: ['s1'], goldenAcceptance, goldenVersion, goldenItems });
    expect(tryonMultiOffered(at('OFF', 0.9), 's1')).toBe(false);
    expect(tryonMultiOffered(at('RESEARCH', null), 's1')).toBe(true);
    expect(tryonMultiOffered(at('RESEARCH', 0.9), 's2')).toBe(false);
    expect(tryonMultiOffered(at('PUBLIC', 0.69), 's2')).toBe(false);
    expect(tryonMultiOffered(at('PUBLIC', 0.69), 's1')).toBe(true);
    expect(tryonMultiOffered(at('PUBLIC', TRYON_MULTI_MIN_ACCEPTANCE), 's2')).toBe(true);
    expect(tryonMultiOffered(at('PUBLIC', null), 's2')).toBe(false);
    // Measured on another version, or on too few results: not proven.
    expect(tryonMultiOffered(at('PUBLIC', 0.9, 'layered-old'), 's2')).toBe(false);
    expect(tryonMultiOffered(at('PUBLIC', 0.9, TRYON_LAYERED_VERSION, 49), 's2')).toBe(false);
  });

  it('several pieces only on the shopper’s own photo; at most 2 extra', () => {
    const base = { shopSlug: 'shop-one', productId: 'p1', personaId: 'x', photoId: null };
    expect(createTryonJobBody.safeParse({ ...base, extra: [{ productId: 'p2' }] }).success).toBe(
      false,
    );
    const own = { ...base, personaId: null, photoId: 'ph' };
    const three = [{ productId: 'a' }, { productId: 'b' }, { productId: 'c' }];
    expect(createTryonJobBody.safeParse({ ...own, extra: three }).success).toBe(false);
    expect(createTryonJobBody.safeParse({ ...own, startFromJobId: 'j1' }).success).toBe(false);
    expect(
      createTryonJobBody.safeParse({ ...own, extra: [{ productId: 'b' }], startFromJobId: 'j1' })
        .success,
    ).toBe(true);
  });
});
