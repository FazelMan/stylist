import { describe, expect, it } from 'vitest';
import { RESERVED_SLUGS, checkSlug, slugCandidates, suggestSlug } from '../src/slug';

describe('checkSlug', () => {
  it.each(['abc', 'my-shop', 'shop123', 'a'.repeat(40), '123'])('accepts %s', (slug) => {
    expect(checkSlug(slug)).toBeNull();
  });

  it.each([
    'ab',
    'a'.repeat(41),
    'My-Shop',
    'my_shop',
    'my shop',
    '-shop',
    'shop-',
    'my--shop',
    'مزون',
  ])('rejects %s as invalid', (slug) => {
    expect(checkSlug(slug)).toBe('SHOP_SLUG_INVALID');
  });

  it.each([...RESERVED_SLUGS].filter((s) => s.length >= 3))('rejects reserved %s', (slug) => {
    expect(checkSlug(slug)).toBe('SHOP_SLUG_RESERVED');
  });

  it('reserves the paths the web app and API use', () => {
    for (const s of ['admin', 'api', 'dashboard', 'login', 'www', 'stylist']) {
      expect(RESERVED_SLUGS.has(s)).toBe(true);
    }
  });
});

describe('suggestSlug', () => {
  it.each(['Holiday Tricot', '  My   Shop!! ', 'مزون رز', 'پوشاک ۱۲۳'])(
    '%s → a valid slug',
    (name) => {
      const slug = suggestSlug(name);
      expect(checkSlug(slug)).toBeNull();
    },
  );

  it('keeps Latin names readable', () => {
    expect(suggestSlug('Holiday Tricot')).toBe('holiday-tricot');
    expect(suggestSlug('Shop #1 — Tehran')).toBe('shop-1-tehran');
  });

  it('transliterates Persian letters and digits', () => {
    expect(suggestSlug('پوشاک ۱۲۳')).toMatch(/^p[a-z]*-123$/);
    expect(suggestSlug('چ ش خ')).toBe('ch-sh-kh');
  });

  it('pads names that are too short and never returns a reserved slug', () => {
    expect(checkSlug(suggestSlug('ا'))).toBeNull();
    expect(checkSlug(suggestSlug('admin'))).toBeNull();
    expect(checkSlug(suggestSlug(''))).toBeNull();
  });

  it('cuts long names at 40 characters without a trailing dash', () => {
    const slug = suggestSlug('word '.repeat(20));
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(checkSlug(slug)).toBeNull();
  });
});

describe('slugCandidates', () => {
  it('returns distinct valid alternatives for a taken slug', () => {
    const list = slugCandidates('my-shop');
    expect(list.length).toBeGreaterThanOrEqual(3);
    expect(new Set(list).size).toBe(list.length);
    for (const s of list) {
      expect(s).not.toBe('my-shop');
      expect(checkSlug(s)).toBeNull();
    }
  });

  it('stays within 40 characters', () => {
    for (const s of slugCandidates('a'.repeat(40))) expect(checkSlug(s)).toBeNull();
  });
});
