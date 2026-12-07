// M1.9: shopper try-on contracts.
import { describe, expect, it } from 'vitest';
import {
  buildOrderText,
  createTryonJobBody,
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
