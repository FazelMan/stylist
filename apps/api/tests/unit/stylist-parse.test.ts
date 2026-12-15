// M3.1 (ADR 0029): rule-based understanding of a Persian stylist request.
import { describe, expect, it } from 'vitest';
import { childRequest, parseStylistText } from '../../src/modules/stylist/parse';

const categories = [
  { id: 'outer.manteau', nameFa: 'مانتو' },
  { id: 'bottom.trousers', nameFa: 'شلوار' },
];

describe('parseStylistText', () => {
  it('reads budget, occasion and gender', () => {
    expect(parseStylistText('یه ست زنانه برای مهمونی تا ۵ میلیون تومن', categories)).toMatchObject({
      budgetRial: '50000000',
      occasion: 'PARTY',
      gender: 'FEMALE',
    });
    expect(parseStylistText('لباس مردانه برای اداره زیر ۳ میلیون', categories)).toMatchObject({
      budgetRial: '30000000',
      occasion: 'OFFICE',
      gender: 'MALE',
    });
  });

  it('a wedding is WEDDING_GUEST, not PARTY; university and travel are found', () => {
    expect(parseStylistText('برای عروسی دخترخاله‌ام', categories).occasion).toBe('WEDDING_GUEST');
    expect(parseStylistText('ست دانشگاهی', categories).occasion).toBe('UNIVERSITY');
    expect(parseStylistText('برای سفر شمال', categories).occasion).toBe('TRAVEL');
  });

  it('modest coverage and owned pieces', () => {
    const p = parseStylistText('یه ست پوشیده می‌خوام، کفش مشکی دارم و شال هم دارم', categories);
    expect(p.coverage).toBe('MODEST');
    expect(p.owned?.sort()).toEqual(['SCARF', 'SHOES']);
  });

  // Owner, 1405/09/23: «یه شال دخترونه میخوام» got men's outfits without a shawl.
  it('the piece asked for, and spoken gender words', () => {
    expect(parseStylistText('یه شال دخترونه میخوام', categories)).toMatchObject({
      gender: 'FEMALE',
      items: ['acc.scarf'],
    });
    expect(parseStylistText('یه شلوار مردونه', categories)).toMatchObject({
      gender: 'MALE',
      items: ['bottom.trousers'],
    });
    // A piece the shopper has is not a piece they ask for.
    expect(parseStylistText('شال دارم، یه ست زنانه میخوام', categories).items).toBeUndefined();
  });

  it('nothing understood → nothing set (the API asks)', () => {
    expect(parseStylistText('', categories)).toEqual({});
    expect(parseStylistText('سلام', categories)).toEqual({});
  });

  // Owner, 1405/09/24: «یه استایل جاگر و یه هودی خفن پسرونه میخوام» must be a men's jogger AND a
  // hoodie, and the jogger must be looked for as a jogger, not any trousers.
  it('several named pieces with the word that describes them', () => {
    const p = parseStylistText('یه استایل جاگر و یه هودی خفن پسرونه میخوام', categories);
    expect(p.gender).toBe('MALE');
    expect([...(p.items ?? [])].sort()).toEqual(['bottom.trousers', 'top.sweatshirt']);
    expect(p.styles).toEqual({ 'bottom.trousers': 'جاگر', 'top.sweatshirt': 'هودی' });
    expect(p.occasion).toBeUndefined();
  });

  it('Finglish and English pieces, one per slot, and no piece inside another word', () => {
    const p = parseStylistText('ye jogger ba hoodie mardane mikham', categories);
    expect([...(p.items ?? [])].sort()).toEqual(['bottom.trousers', 'top.sweatshirt']);
    expect(p.styles?.['bottom.trousers']).toBe('جاگر');
    // «شلوار جین» is jeans, not trousers twice; «کیفیت» is not a bag.
    const q = parseStylistText('یه شلوار جین و تیشرت با کیفیت خوب', categories);
    expect([...(q.items ?? [])].sort()).toEqual(['bottom.jeans', 'top.tshirt']);
  });

  it('a piece the shopper already has is not asked for again', () => {
    const p = parseStylistText('هودی دارم، یه جاگر مردانه میخوام', categories);
    expect(p.items).toEqual(['bottom.trousers']);
    expect(p.owned).toContain('TOP');
  });

  // Owner, 1405/09/24: a child's clothes got women's outfits while the expert was out of its daily
  // free requests; the rules alone must say FOR_CHILD.
  it('a request for a child, and what is not one', () => {
    for (const t of [
      'برای پسر ۵ ساله‌ام لباس میخوام',
      'یه کاپشن برای دخترم که هفت سالشه',
      'لباس کودک برای مهمونی',
      'ست نوزادی',
      'یه تیشرت بچگونه',
      'برای پسربچه‌ام یه شلوار',
      'برای بچه‌م یه هودی میخوام',
      'برای یه بچه ۱۰ ساله',
    ]) {
      expect(childRequest(t), t).toBe(true);
    }
    for (const t of [
      'یه استایل جاگر و یه هودی خفن پسرونه میخوام',
      'با بچه‌ها میریم کافه، یه ست راحت میخوام',
      'برای بچه‌های دانشگاه یه ست دورهمی',
      'برای پسرم که ۲۰ سالشه یه کت',
      'مانتو برای خانم ۴۰ ساله',
      'برای دخترم یه مانتو مجلسی',
      'یه ساعت با ضمانت یه ساله',
      '',
    ]) {
      expect(childRequest(t), t).toBe(false);
    }
  });
});
