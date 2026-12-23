import { type SearchLookId, normalizeFa } from '@stylist/contracts';
import { CATEGORY_SEED } from '@stylist/db/seed-data';
import { describe, expect, it } from 'vitest';
import { parseQuery } from '../../src/modules/search/query-parser';
import {
  LOOKS,
  avoidOf,
  inTurn,
  namedPieces,
  onlyNamed,
  pairOf,
  piecesOf,
  placeOf,
  readStyle,
  withoutHost,
} from '../../src/modules/search/style-looks';

// The real taxonomy: a look word must never be swallowed by a category name.
const read = (raw: string) => {
  const parsed = parseQuery(withoutHost(raw), { categories: CATEGORY_SEED });
  const style = readStyle(withoutHost(raw), parsed.text);
  return { ...style, gender: parsed.gender ?? style.gender, category: parsed.category };
};

describe('readStyle (ADR 0087)', () => {
  it.each<[string, SearchLookId | null, 'FEMALE' | 'MALE' | null]>([
    // Owner: these two showed colorful sets and a groom's white suit.
    ['یه استایل واسه مراسم خاکسپاری آقا', 'MOURNING', 'MALE'],
    ['یه استایل واسه مراسم خاکسپاری خانم', 'MOURNING', 'FEMALE'],
    ['لباس مناسب مجلس ترحیم خانم‌ها', 'MOURNING', 'FEMALE'],
    ['استایل محرم دخترونه', 'MOURNING', 'FEMALE'],
    ['funeral outfit for men', 'MOURNING', 'MALE'],
    ['estile khaksepari mardoone', 'MOURNING', 'MALE'],
    ['استایل عروسی مردانه', 'WEDDING', 'MALE'],
    ['لباس داماد', 'GROOM', 'MALE'],
    ['لباس شب یلدا', 'YALDA', null],
    ['لباس خواستگاری پسر', 'ENGAGEMENT', 'MALE'],
    ['لباس عقد محضری', 'ENGAGEMENT', null],
    ['لباس مهمونی خودمونی', 'GATHERING', null],
    ['لباس مهمونی شیک زنونه', 'PARTY', 'FEMALE'],
    ['لباس مصاحبه کاری', 'OFFICE', null],
    ['استایل دانشگاه دخترونه', 'UNIVERSITY', 'FEMALE'],
    ['لباس باشگاه مردونه', 'SPORT', 'MALE'],
    ['لباس اسکی', 'MOUNTAIN', null],
    ['لباس هوای گرم مردانه', 'SUMMER', 'MALE'],
    ['لباس گرم زنانه', 'WINTER', 'FEMALE'],
    ['لباس راحتی خونه', 'HOME', null],
    ['لباس بارداری مجلسی', 'MATERNITY', 'FEMALE'],
    ['استایل محجبه دانشگاه', 'UNIVERSITY', 'FEMALE'],
    ['استایل اولد مانی مردانه', 'CLASSIC', 'MALE'],
    ['استایل شیک زنانه', 'CLASSIC', 'FEMALE'],
    ['هدیه تولد برای شوهرم', 'GIFT', 'MALE'],
    ['لباس مناسب جلسه هیئت مدیره آقا', 'OFFICE', 'MALE'],
    ['لباس مادر عروس', 'WEDDING', 'FEMALE'],
    ['لباس برادر داماد', 'WEDDING', 'MALE'],
    ['لباس شب عید مردانه', 'NOWRUZ', 'MALE'],
    ['لباس شب زنانه', 'PARTY', 'FEMALE'],
    ['تیپ معلمی زنانه', 'OFFICE', 'FEMALE'],
    // No occasion at all.
    ['بافت یقه اسکی', null, null],
    ['شلوار جین مام استایل', null, null],
    ['لباس عروس', null, null],
    ['لباس مردانه', null, 'MALE'],
  ])('%s → %s, %s', (q, look, gender) => {
    expect([read(q).look, read(q).gender]).toEqual([look, gender]);
  });

  it('tells whose day it is from who gets dressed', () => {
    expect(read('واسه تولد مامانم چی بپوشم؟ پسرم').gender).toBe('MALE');
    expect(read('استایل عروسی برادرم، دخترم').gender).toBe('FEMALE');
    expect(read('لباس برای عروسی خواهرم').gender).toBeNull();
    expect(read('لباس عروسی برای خواهرم').gender).toBe('FEMALE');
  });

  it('keeps what may name a product, and only that', () => {
    expect(read('یه لباس کتان خوب واسه تابستون میخوام').rest).toBe('کتان');
    expect(read('یه تیپ مرتب واسه شرکت آقا').rest).toBe('');
    expect(read('لباس مجلسی مخمل').rest).toBe('مخمل');
  });

  it('reads one slip in an occasion, only when the text asks how to dress', () => {
    expect(read('استایل خاکسباری آقا')).toMatchObject({
      look: 'MOURNING',
      corrected: { from: 'خاکسباری', to: 'خاکسپاری' },
    });
    expect(read('خاکسباری').look).toBeNull();
  });

  it('adds the season and the modesty of another look to the occasion', () => {
    expect(read('لباس عروسی تابستونی').modifiers).toEqual(['SUMMER']);
    expect(read('لباس مجلسی پوشیده').modifiers).toEqual(['MODEST']);
  });
});

describe('the looks', () => {
  it('leaves out what does not fit, but never the word the shopper wrote', () => {
    const avoid = (q: string) => avoidOf(read(q), q);
    expect(avoid('استایل خاکسپاری آقا')).toEqual(
      expect.arrayContaining(['دامادی', 'چاپ', 'شلوارک', 'هودی', 'راه راه', 'سفید']),
    );
    expect(avoid('لباس عروسی مردانه')).toContain('جین');
    expect(avoid('شلوار جین برای عروسی')).not.toContain('جین');
    expect(avoid('jeans for a wedding')).not.toContain('جین');
  });

  it('mourning is black, and nothing brighter than dark takes its place', () => {
    expect(LOOKS.MOURNING.colors).toEqual(['مشکی']);
    for (const c of LOOKS.MOURNING.colorsNext ?? []) {
      expect(c).toMatch(/تیره|ذغالی|سرمه/);
    }
  });

  it('a word belongs to one look, written as the parser leaves it', () => {
    const seen = new Map<string, string>();
    for (const [id, l] of Object.entries(LOOKS)) {
      for (const w of l.words) {
        expect(normalizeFa(w), w).toBe(w);
        expect(seen.get(w), `${w}: ${id}`).toBeUndefined();
        seen.set(w, id);
      }
    }
  });

  it('gives the pieces of the gender, or both in turn', () => {
    expect(new Set(piecesOf('MOURNING', 'MALE').map((p) => p.gender))).toEqual(new Set(['MALE']));
    expect(
      piecesOf('WEDDING', null)
        .slice(0, 2)
        .map((p) => p.gender),
    ).toEqual(['FEMALE', 'MALE']);
  });

  it('«شلوار اداری» is a dress trouser; a garment outside the look has no piece', () => {
    const ids = (word: string, category: string) =>
      namedPieces(piecesOf('OFFICE', 'FEMALE'), word, category).map((p) => p.id);
    expect(ids('شلوار', 'bottom.trousers')).toEqual(['FEMALE:dressTrousers']);
    expect(ids('شلوارک', 'bottom.shorts')).toEqual([]);
  });

  it('«کت اداری» is a jacket only: neither «مانتو کتی» nor «شلوار کتان»', () => {
    const [jacket, ...others] = onlyNamed(piecesOf('OFFICE', 'FEMALE'), 'کت');
    expect(others).toEqual([]);
    expect(jacket).toMatchObject({ id: 'FEMALE:blazer', starts: ['کت'] });
    expect(jacket?.categories).toBeUndefined();
    expect(onlyNamed(piecesOf('OFFICE', 'FEMALE'), 'کتان')).toEqual([]);
  });

  it.each([
    ['با شلوار جین آبی چی بپوشم پسر', 'شلوار جین آبی'],
    ['چی با شلوار کرم بپوشم', 'شلوار کرم'],
    ['ست کردن شلوار کرم مردانه', 'شلوار کرم مردانه'],
    ['با این مانتو چه شلواری ست کنم', 'مانتو'],
  ])('%s: goes with «%s»', (q, garment) => {
    expect(pairOf(q)?.garment).toBe(garment);
  });

  it('leaves only who and what for in the request itself', () => {
    expect(pairOf('ست کردن شلوار کرم مردانه')?.rest).toBe('استایل');
    expect(pairOf('با شلوار مشکی چی بپوشم برای عروسی مرد')?.rest).toBe(
      'استایل چی بپوشم برای عروسی مرد',
    );
    expect(placeOf('پیراهن سفید مردانه', null)).toBe('top');
  });

  it('no garment they have: no pair', () => {
    for (const q of ['استایل با شلوار جین زنانه', 'برای عروسی چی بپوشم', 'شلوار با کمربند']) {
      expect(pairOf(q)).toBeNull();
    }
  });

  it('offers nothing worn in the same place', () => {
    expect(placeOf('شلوار کرم', 'bottom.trousers')).toBe('bottom');
    expect(placeOf('کت سرمه ای', null)).toBe('outer');
    const ids = piecesOf('PAIR', 'MALE', 'bottom').map((p) => p.id);
    expect(ids).toContain('MALE:shirt');
    expect(ids).not.toContain('MALE:jeans');
    expect(ids).not.toContain('MALE:trousers');
  });

  it('orders one garment of each kind after another, the surest products first', () => {
    const items = ['a1', 'a2', 'a3', 'b1', 'x-b2'];
    const order = inTurn(
      items,
      (i) => i.replace('x-', '').charAt(0),
      ['b', 'a'],
      (i) => (i.startsWith('x') ? 1 : 0),
    );
    expect(order).toEqual(['b1', 'a1', 'a2', 'a3', 'x-b2']);
  });
});
