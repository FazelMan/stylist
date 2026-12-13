// Owner, 1405/09/23: the shopper may write in any tone or language, Finglish included.
import { describe, expect, it } from 'vitest';
import { canonicalText, skeleton } from '../../src/modules/search/canonical';
import { parseQuery } from '../../src/modules/search/query-parser';
import { parseStylistText } from '../../src/modules/stylist/parse';

const categories = [
  { id: 'outer.manteau', nameFa: 'مانتو' },
  { id: 'bottom.trousers', nameFa: 'شلوار' },
  { id: 'bottom.jeans', nameFa: 'شلوار جین' },
  { id: 'top.shirt', nameFa: 'پیراهن' },
  { id: 'top.tshirt', nameFa: 'تیشرت' },
  { id: 'top.sweatshirt', nameFa: 'سویشرت و هودی' },
  { id: 'acc.shoes', nameFa: 'کفش' },
];

describe('canonicalText', () => {
  it('Finglish in its many spellings', () => {
    expect(canonicalText('shalvar mardoone sefid mikham')).toBe('شلوار مردانه سفید');
    expect(canonicalText('Shalwar Mardooneh Sefeed')).toBe('شلوار مردانه سفید');
    expect(canonicalText('ye set zanoone baraye mehmooni ta 5 milion')).toBe(
      'ست زنانه برای مهمانی تا 5 میلیون',
    );
    expect(skeleton('mardooneh')).toBe(skeleton('mardune'));
  });

  it('English, possessives and price shorthands', () => {
    expect(canonicalText("I want white men's pants")).toBe('سفید مردانه شلوار');
    expect(canonicalText('black hoodie for men under 2m')).toBe(
      'مشکی هودی برای مردانه زیر 2 میلیون',
    );
    expect(canonicalText('t-shirt, size XL')).toBe('تیشرت , سایز xl');
  });

  it('«I have …» becomes «… دارم»', () => {
    expect(canonicalText('I already have black shoes and want a party outfit')).toBe(
      'مشکی کفش دارم و مهمانی ست',
    );
  });

  it('spoken Persian and who it is for', () => {
    expect(canonicalText('یه پیرهن واسه شوهرم')).toBe('یه پیراهن برای مردانه');
    expect(canonicalText('سوئیشرت برا خواهرم')).toBe('سویشرت برای زنانه');
  });

  it('plain Persian and unknown words stay as they are; twice is the same as once', () => {
    for (const t of [
      'یه ست زنانه برای مهمونی تا ۵ میلیون تومن',
      'مانتو کتان 1,200,000',
      'adidas superstar',
    ]) {
      expect(canonicalText(canonicalText(t))).toBe(canonicalText(t));
    }
    expect(canonicalText('adidas superstar')).toBe('adidas superstar');
    expect(canonicalText('مانتو کتان 1,200,000 تومن')).toBe('مانتو کتان 1,200,000 تومن');
  });
});

describe('the parsers read the rewritten text', () => {
  it('search: Finglish and English filters', () => {
    expect(parseQuery('manto meshki zir 1 milion', { categories })).toMatchObject({
      category: 'outer.manteau',
      color: 'مشکی',
      maxRial: 10_000_000n,
    });
    expect(parseQuery('white jeans for women, size 38', { categories })).toMatchObject({
      category: 'bottom.jeans',
      color: 'سفید',
      gender: 'FEMALE',
      size: '38',
    });
  });

  it('stylist: «پیراهن مردانه» is a shirt and «کت» a jacket; search keeps them as free text', () => {
    expect(parseStylistText('پیرهن مردونه آستین بلند', categories).items).toEqual(['top.shirt']);
    expect(parseStylistText('پیراهن آستین بلند', categories).items).toBeUndefined();
    expect(parseStylistText('یه کت مشکی', categories).items).toEqual(['outer.jacket']);
    expect(parseQuery('پیرهن مردونه', { categories }).category).toBeNull();
    expect(parseQuery('کت چرم', { categories }).category).toBeNull();
  });

  it('stylist: the same request in Persian, Finglish and English', () => {
    const want = { gender: 'MALE', items: ['bottom.trousers'], colors: ['سفید'] };
    expect(parseStylistText('یه شلوار مردونه سفید میخوام', categories)).toMatchObject(want);
    expect(parseStylistText('shalvar mardoone sefid mikham', categories)).toMatchObject(want);
    expect(parseStylistText("I want white men's pants", categories)).toMatchObject(want);
    expect(
      parseStylistText(
        'ye set zanoone baraye mehmooni ta 5 milion, kafsh meshki daram',
        categories,
      ),
    ).toMatchObject({
      gender: 'FEMALE',
      occasion: 'PARTY',
      budgetRial: '50000000',
      owned: ['SHOES'],
    });
    expect(
      parseStylistText('I have black shoes, need a casual look for a girl', categories),
    ).toMatchObject({
      gender: 'FEMALE',
      occasion: 'CASUAL',
      owned: ['SHOES'],
    });
    expect(parseStylistText('یه چیز شیک واسه عروسی خواهرم', categories)).toMatchObject({
      gender: 'FEMALE',
      occasion: 'WEDDING_GUEST',
    });
    expect(parseStylistText("need something for my sister's wedding", categories)).toMatchObject({
      gender: 'FEMALE',
      occasion: 'WEDDING_GUEST',
    });
    expect(parseStylistText('ye shalvar baraye shoharam', categories).gender).toBe('MALE');
    expect(parseStylistText('یه تیپ اسپرت پسرونه', categories)).toMatchObject({
      gender: 'MALE',
      occasion: 'CASUAL',
    });
  });
});
