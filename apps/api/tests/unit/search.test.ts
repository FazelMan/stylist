import { normalizeFa } from '@stylist/contracts';
import { CATEGORY_SEED } from '@stylist/db/seed-data';
import { fa } from '@stylist/i18n';
import { describe, expect, it } from 'vitest';
import { baseSynonyms, indexBody, normalizeSynonymLine } from '../../src/modules/search/analysis';
import {
  candidatePairs,
  hamming,
  titleSimilarity,
} from '../../src/modules/search/clusters.service';
import {
  longerNames,
  parseQuery,
  plainRequest,
  spellingFixes,
} from '../../src/modules/search/query-parser';
import {
  FILTER_FIELDS,
  RANKING_FIELDS,
  TEXT_FIELDS,
  buildSearchBody,
  fieldsOf,
} from '../../src/modules/search/ranking';
import { scrubQuery } from '../../src/modules/search/search.service';
import { shopScore } from '../../src/modules/search/shop-score';

const categories = [
  { id: 'outer', nameFa: 'رویی' },
  { id: 'outer.manteau', nameFa: 'مانتو' },
  { id: 'bottom.trousers', nameFa: 'شلوار' },
  { id: 'bottom.jeans', nameFa: 'شلوار جین' },
  { id: 'top.shirt', nameFa: 'پیراهن' },
  { id: 'set.full', nameFa: 'ست' },
];
const parse = (q: string) => parseQuery(q, { categories });

describe('normalizeFa', () => {
  it('maps Arabic letters, digits, ZWNJ and diacritics', () => {
    expect(normalizeFa('كيف‌هاي  ۱۲۳ ٤٥')).toBe('کیف های 123 45');
    expect(normalizeFa('مانتوَ')).toBe('مانتو');
    expect(normalizeFa('OverSized')).toBe('oversized');
  });
});

describe('parseQuery', () => {
  it('reads «زیر یک میلیون» as a toman ceiling in rial', () => {
    const p = parse('مانتو زیر یک میلیون');
    expect(p.category).toBe('outer.manteau');
    expect(p.maxRial).toBe(10_000_000n);
    expect(p.text).toBe('');
  });

  it('treats a bare small toman amount as thousands («تا ۵۰۰ تومن»)', () => {
    expect(parse('شلوار تا ۵۰۰ تومن').maxRial).toBe(5_000_000n);
    expect(parse('تا 500 هزار تومان').maxRial).toBe(5_000_000n);
  });

  it('reads compound Persian number words', () => {
    expect(parse('زیر یک و نیم میلیون').maxRial).toBe(15_000_000n);
    expect(parse('کمتر از دو میلیون و پانصد هزار').maxRial).toBe(25_000_000n);
    expect(parse('زیر صد و پنجاه هزار').maxRial).toBe(1_500_000n);
    expect(parse('زیر 1,200,000 تومن').maxRial).toBe(12_000_000n);
  });

  it('reads ranges and minimums', () => {
    const r = parse('بین ۳۰۰ و ۵۰۰ هزار');
    expect([r.minRial, r.maxRial]).toEqual([3_000_000n, 5_000_000n]);
    const f = parse('از 200 تا 400 هزار تومن');
    expect([f.minRial, f.maxRial]).toEqual([2_000_000n, 4_000_000n]);
    expect(parse('بالای یک میلیون').minRial).toBe(10_000_000n);
    expect(parse('۵۰۰ هزار به بالا').minRial).toBe(5_000_000n);
    expect(parse('زیر 50000 ریال').maxRial).toBe(50_000n);
  });

  it('reads a range however it is said', () => {
    const range = (q: string) => {
      const p = parse(q);
      return [p.minRial, p.maxRial, p.text];
    };
    const oneToTwo = [10_000_000n, 20_000_000n, ''];
    expect(range('شلوار بین ۱ تا ۲ میلیون')).toEqual(oneToTwo);
    expect(range('شلوار بین یک و دو میلیون')).toEqual(oneToTwo);
    expect(range('شلوار از ۱ تا ۲ میلیون')).toEqual(oneToTwo);
    expect(range('شلوار ۱ تا ۲ میلیون تومن')).toEqual(oneToTwo);
    // The left side is thousands when it would be above the right one as millions.
    expect(range('شلوار از ۵۰۰ تا ۱ میلیون')).toEqual([5_000_000n, 10_000_000n, '']);
    // Two sizes are no price range.
    expect(parse('شلوار ۳۸ تا ۴۰').minRial).toBeNull();
  });

  it('reads the order named in the text', () => {
    for (const q of [
      'ارزون‌ترین تیشرت',
      'ارزان ترین تیشرت',
      'ارزانترین تیشرت',
      'cheapest tshirt',
    ]) {
      expect(parse(q), q).toMatchObject({ category: 'top.tshirt', sort: 'price_asc', text: '' });
    }
    expect(parse('گرون‌ترین تیشرت').sort).toBe('price_desc');
    expect(parse('جدیدترین تیشرت')).toMatchObject({ sort: 'newest', text: '' });
    // «ارزون» and «ارزان‌تر از» are not an order.
    expect(parse('تیشرت ارزون').sort).toBeNull();
    expect(parse('تیشرت ارزان‌تر از ۵۰۰ هزار')).toMatchObject({ sort: null, maxRial: 5_000_000n });
  });

  it('keeps the shopper\u2019s own word for the category', () => {
    expect(parseQuery('بلوز مردانه', { categories: CATEGORY_SEED })).toMatchObject({
      category: 'top.blouse',
      categoryWord: 'بلوز',
    });
    expect(parse('پیراهن مردانه').categoryWord).toBeNull();
  });

  it('keeps «تا» that is not a price in the text', () => {
    expect(parse('مانتو تا زانو').text).toBe('تا زانو');
  });

  it('reads gender, color, fit and size; longest category first', () => {
    const p = parse('شلوار جین مردانه مشکی اوورسایز سایز XL');
    expect(p).toMatchObject({
      category: 'bottom.jeans',
      gender: 'MALE',
      color: 'مشکی',
      fit: 'OVERSIZED',
      size: 'XL',
      text: '',
    });
    expect(parse('سیاه').color).toBe('مشکی');
    expect(parse('سایز ۳۸').size).toBe('38');
    expect(parse('فری سایز').size).toBe('FREE');
    // As voice search writes them (ADR 0086); a price after the size stays a price.
    expect(parse('شلوار سایز سی و هشت').size).toBe('38');
    expect(parse('تیشرت سایز ایکس لارج').size).toBe('XL');
    expect(parse('شلوار سایز ال')).toMatchObject({ size: 'L', text: '' });
    expect(parse('سایز چهل زیر دو میلیون')).toMatchObject({ size: '40', maxRial: 20_000_000n });
    expect(parse('سایز پنج').size).toBeNull();
  });

  it('leaves ambiguous words as text (پیراهن, ست)', () => {
    const p = parse('پیراهن ست اولد مانی');
    expect(p.category).toBeNull();
    expect(p.text).toBe('پیراهن ست اولد مانی');
  });

  it('reads bare sizes: a letter size anywhere, a two-digit size after a garment', () => {
    expect(parse('مانتو L')).toMatchObject({ category: 'outer.manteau', size: 'L', text: '' });
    expect(parse('شلوار جین 38')).toMatchObject({ category: 'bottom.jeans', size: '38' });
    // No garment: a lone number stays text (could be a model code).
    expect(parse('کد 38')).toMatchObject({ size: null, text: 'کد 38' });
    // Out of the size range: not a size.
    expect(parse('مانتو 99').size).toBeNull();
  });

  it('knows multi-word and Finglish category names', () => {
    expect(parse('کت و شلوار').category).toBe('set.full');
    expect(parse('linen manteau')).toMatchObject({ category: 'outer.manteau', text: 'linen' });
  });

  it('normalizes Arabic letters and ZWNJ before matching', () => {
    expect(parse('مانتوي زنانه').gender).toBe('FEMALE');
    expect(parse('شلوار‌جين').category).toBe('bottom.jeans');
  });
});

describe('spellingFixes', () => {
  const fix = (text: string) => spellingFixes(text, { categories: CATEGORY_SEED });

  it('reads a slip in a garment, color or gender word', () => {
    for (const [from, to] of [
      ['تیشرط', 'تیشرت'],
      ['شلوا', 'شلوار'],
      ['شلوراک', 'شلوارک'],
      ['مانتوو', 'مانتو'],
      ['صفید', 'سفید'],
      ['مردانح', 'مردانه'],
    ] as const) {
      expect(fix(from), from).toEqual([{ from, to }]);
    }
  });

  it('never guesses from short, known or unrelated words', () => {
    // «سفیذ»: a plain wrong letter in a four-letter word is too little to go on.
    for (const w of [
      'سفیذ',
      'کت',
      'کلاس',
      'راحتی',
      'پشمی',
      'کتان',
      'مجلسی',
      'دانشگاه',
      'تیشرت',
      'zara',
    ]) {
      expect(fix(w), w).toEqual([]);
    }
  });
});

describe('plainRequest', () => {
  it('tells clothes in general from clothes for a party and from anything else', () => {
    expect(plainRequest('لباس')).toBe('ANY');
    expect(plainRequest('لباس مجلسی')).toBe('PARTY');
    expect(plainRequest('پیراهن مهمونی')).toBe('PARTY');
    expect(plainRequest('مجلسی')).toBe('PARTY');
    for (const t of ['', 'کیف مجلسی', 'لباس کار', 'پیراهن']) expect(plainRequest(t), t).toBeNull();
  });
});

describe('the ideas shown in the empty search field', () => {
  // «ست» may be a matching set or any outfit: it stays text on purpose (NOT_A_FILTER).
  const TEXT_ONLY = new Set(['ست ورزشی دخترونه']);
  const ideas = Object.values(fa.discovery.ideas).filter((q) => !TEXT_ONLY.has(q));

  it.each(ideas)('«%s» names a garment or a color, so it never ends empty over one word', (q) => {
    const p = parseQuery(q, { categories: CATEGORY_SEED });
    expect(p.category ?? p.color).not.toBeNull();
  });

  it('reads «دارچینی» as brown', () => {
    expect(parse('لباسی به رنگ چای دارچینی').color).toBe('قهوه‌ای');
  });
});

describe('ranking', () => {
  const base = {
    text: 'مانتو',
    category: 'outer.manteau',
    gender: 'FEMALE' as const,
    color: 'مشکی',
    size: 'M',
    fit: 'OVERSIZED',
    fitStrict: false,
    minRial: 1_000_000n,
    maxRial: 9_000_000n,
  };
  const body = buildSearchBody(base, {
    sort: 'relevance',
    from: 0,
    size: 24,
    now: new Date('2026-12-07T00:00:00Z'),
    facets: true,
  });

  it('a garment word matches the category or a title that starts with it', () => {
    const opts = { sort: 'relevance', from: 0, size: 24, now: new Date(), facets: false } as const;
    const not = longerNames('شلوار', 'bottom.trousers', { categories: CATEGORY_SEED });
    expect(not).toEqual(expect.arrayContaining(['شلوار جین', 'شلوار لی']));
    const f = { ...base, category: 'bottom.trousers', titleWord: { word: 'شلوار', not } };
    const either = JSON.stringify(buildSearchBody(f, opts));
    expect(either).toContain('"minimum_should_match":1');
    expect(either).toContain('شلوار جین');
    const both = buildSearchBody({ ...f, titleWordOnly: true }, opts);
    expect(JSON.stringify(both)).not.toContain('"minimum_should_match":1');
    // No stored field besides the title is read for it.
    expect([...fieldsOf(both)]).toContain('title');
    expect(fieldsOf(both).has('query')).toBe(false);
  });

  it('a relaxed retry lets any one word match, keeping every filter', () => {
    const relaxed = buildSearchBody(
      { ...base, text: 'مانتو لینن تابستان' },
      { sort: 'relevance', from: 0, size: 24, now: new Date(), facets: false, relaxed: true },
    );
    const json = JSON.stringify(relaxed);
    expect(json).toContain('"minimum_should_match":"1"');
    expect(json).toContain('"categoryPath":"outer.manteau"');
    expect(json).toContain('"sizes":"M"');
  });

  it('M3.5: a platform-API key embeds only its own shop (a filter, never a ranking signal)', () => {
    const scoped = buildSearchBody(
      { ...base, shopIds: ['shop_a'] },
      { sort: 'relevance', from: 0, size: 24, now: new Date(), facets: false },
    );
    expect(JSON.stringify(scoped)).toContain('{"terms":{"shopId":["shop_a"]}}');
    expect(JSON.stringify(body)).not.toContain('"shopId":[');
  });

  it('reads only text, filter and quality fields — nothing paid', () => {
    const allowed = new Set<string>([
      ...RANKING_FIELDS,
      ...FILTER_FIELDS,
      ...TEXT_FIELDS.map((f) => f.replace(/\^[\d.]+$/, '')),
      'createdAt',
    ]);
    const used = fieldsOf(body);
    expect([...used].filter((f) => !allowed.has(f))).toEqual([]);
    expect(JSON.stringify(body)).not.toMatch(/sponsor|paid|boost(ed)?Shop|plan|credit/i);
  });

  it('filters price on the lowest price, gender with unisex, and boosts an implied fit', () => {
    const json = JSON.stringify(body);
    expect(json).toContain('"range":{"minPrice":{"gte":"1000000","lte":"9000000"}}');
    expect(json).toContain('"terms":{"gender":["FEMALE","UNISEX"]}');
    expect(json).toContain(
      '"should":[{"term":{"attributes":{"value":"fit:OVERSIZED","boost":2}}}]',
    );
    const strict = JSON.stringify(
      buildSearchBody(
        { ...base, fitStrict: true },
        { sort: 'price_asc', from: 0, size: 24, now: new Date(), facets: false },
      ),
    );
    expect(strict).toContain('"filter":[');
    expect(strict).toContain('{"term":{"attributes":"fit:OVERSIZED"}}');
    expect(strict).toContain('"sort":[{"minPrice":"asc"}');
  });

  it('collapses one result per cluster and matches everything without text', () => {
    expect(body.collapse).toEqual({ field: 'collapseKey' });
    const empty = buildSearchBody(
      { ...base, text: '' },
      { sort: 'newest', from: 0, size: 12, now: new Date(), facets: false },
    );
    expect(JSON.stringify(empty)).toContain('"match_all":{}');
  });
});

describe('shopScore', () => {
  const now = new Date('2026-12-07T00:00:00Z');
  it('rewards fresh data, health and time active; reports lower it', () => {
    const good = shopScore({
      lastUpdate: now,
      avgHealth: 100,
      reports90d: 0,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      now,
    });
    expect(good).toBe(100);
    const reported = shopScore({
      lastUpdate: now,
      avgHealth: 100,
      reports90d: 3,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      now,
    });
    expect(reported).toBe(85);
    const stale = shopScore({
      lastUpdate: new Date('2026-01-01T00:00:00Z'),
      avgHealth: 50,
      reports90d: 0,
      createdAt: now,
      now,
    });
    expect(stale).toBe(37.5);
  });
});

describe('dedup helpers', () => {
  it('computes Hamming distance of hex hashes', () => {
    expect(hamming('0000000000000000', '0000000000000003')).toBe(2);
    expect(hamming('ffffffffffffffff', '0000000000000000')).toBe(64);
  });

  it('pairs near-identical images from different shops only', () => {
    const rows = [
      { productId: 'p1', shopId: 's1', phash: 'abcd123400000000' },
      { productId: 'p2', shopId: 's2', phash: 'abcd123400000001' },
      { productId: 'p3', shopId: 's1', phash: 'abcd123400000000' },
      { productId: 'p4', shopId: 's3', phash: '0123456789abcdef' },
    ];
    const pairs = candidatePairs(rows).map(
      (p) => `${p.a.productId}-${p.b.productId}:${String(p.distance)}`,
    );
    expect(pairs.sort()).toEqual(['p1-p2:1', 'p2-p3:1']);
  });

  it('scores title similarity with character trigrams', () => {
    expect(titleSimilarity('مانتو کتان اوورسایز', 'مانتوی کتان اورسایز')).toBeGreaterThan(0.4);
    expect(titleSimilarity('مانتو کتان', 'کفش ورزشی')).toBeLessThan(0.1);
  });
});

describe('synonyms and analysis', () => {
  it('loads the versioned file, normalized', () => {
    const rules = baseSynonyms();
    expect(rules.length).toBeGreaterThan(30);
    expect(rules).toContain('اوورسایز, اورسایز, اور سایز, oversized, oversize, گشاد');
    expect(normalizeSynonymLine('Manto => مانتو')).toBe('manto => مانتو');
    expect(rules.every((r) => !r.startsWith('#'))).toBe(true);
  });

  it('uses synonyms at search time only', () => {
    const body = indexBody(['a, b']) as {
      settings: { analysis: { analyzer: Record<string, { filter: string[] }> } };
    };
    const a = body.settings.analysis.analyzer;
    expect(a.fa_index?.filter).not.toContain('fa_synonyms');
    expect(a.fa_search?.filter).toContain('fa_synonyms');
  });
});

describe('scrubQuery', () => {
  it('drops phone numbers and e-mails from the search log', () => {
    expect(scrubQuery('مانتو ۰۹۱۲ ۱۲۳ ۴۵۶۷ a@b.ir')).toBe('مانتو # #');
    expect(scrubQuery('شلوار سایز 38')).toBe('شلوار سایز 38');
  });
});
