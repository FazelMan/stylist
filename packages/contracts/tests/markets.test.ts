// M3.7 (ADR 0035): markets, money in each currency's base unit, display conversion and the
// multilingual query words.
import { describe, expect, it } from 'vitest';
import {
  MARKETS_CONFIG_DEFAULT,
  convertMoney,
  displayAmountInput,
  displayCurrencies,
  formatMoney,
  marketAllows,
  marketsConfigSchema,
  parseDisplayAmount,
  productJsonLd,
  rateScaled,
  translateQuery,
} from '../src';

const rates = {
  TRY: { rialPerUnit: '25000', at: '2026-12-01' },
  AFN: { rialPerUnit: '9000.5', at: '2026-12-01' },
};

describe('money formatting', () => {
  it('shows the rial as toman with Persian digits, as before', () => {
    expect(formatMoney(1_250_000n, 'IRR', 'fa', 'تومان')).toBe('۱۲۵٬۰۰۰ تومان');
  });
  it('shows kuruş as lira with Turkish grouping and decimals', () => {
    expect(formatMoney(123_456_789n, 'TRY', 'tr', 'TL')).toBe('1.234.567,89 TL');
    expect(formatMoney(5n, 'TRY', 'tr', 'TL')).toBe('0,05 TL');
  });
  it('shows diram as somoni with a narrow group space', () => {
    expect(formatMoney(150_000n, 'TJS', 'tg', 'сомонӣ')).toBe('1 500,00 сомонӣ');
  });
  it('uses Arabic-Indic digits in Iraq and Persian digits in Afghanistan', () => {
    expect(formatMoney(25_000n, 'IQD', 'ar', 'دينار')).toBe('٢٥٬٠٠٠ دينار');
    expect(formatMoney(1_500n, 'AFN', 'fa-AF', 'افغانی')).toBe('۱٬۵۰۰ افغانی');
  });
  it('formats negatives', () => {
    expect(formatMoney(-250n, 'TRY', 'tr', 'TL')).toBe('−2,50 TL');
  });
});

describe('display conversion', () => {
  it('converts through the rial in BigInt, rounding half up, never with a float', () => {
    // 100.00 TRY = 2,500,000 rial.
    expect(convertMoney(10_000n, 'TRY', 'IRR', rates)).toBe(2_500_000n);
    expect(convertMoney(2_500_000n, 'IRR', 'TRY', rates)).toBe(10_000n);
    // 1 AFN = 9000.5 rial → 100 TRY = 2,500,000 rial = 277.76… AFN → 278.
    expect(convertMoney(10_000n, 'TRY', 'AFN', rates)).toBe(278n);
    // Large amounts stay exact: 99,999,999,999,999 rial = 3,999,999,999.99996 TRY → 400,000,000,000 kuruş.
    expect(convertMoney(99_999_999_999_999n, 'IRR', 'TRY', rates)).toBe(400_000_000_000n);
  });
  it('has no answer without a rate', () => {
    expect(convertMoney(100n, 'IQD', 'IRR', rates)).toBeNull();
  });
  it('parses rates exactly', () => {
    expect(rateScaled('9000.5')).toBe(9_000_500_000n);
    expect(() => rateScaled('1e5')).toThrow();
  });
  it('offers enabled markets with a rate only', () => {
    expect(displayCurrencies('IRR', MARKETS_CONFIG_DEFAULT)).toEqual(['IRR']);
    const cfg = marketsConfigSchema.parse({ enabled: ['IR', 'TR', 'IQ', 'AF'], rates });
    expect(displayCurrencies('IRR', cfg)).toEqual(['IRR', 'TRY', 'AFN']);
    expect(displayCurrencies('TRY', cfg)).toEqual(['TRY', 'IRR', 'AFN']);
  });
});

describe('market features', () => {
  it('keeps payment, buyer try-on, buyer accounts and feeds to Iran until a market is reviewed', () => {
    expect(marketAllows('IR', 'CHECKOUT')).toBe(true);
    for (const m of ['AF', 'TJ', 'IQ', 'TR'] as const) {
      for (const f of [
        'CHECKOUT',
        'CONSUMER_TRYON',
        'BUYER_ACCOUNT',
        'FEEDS',
        'CREDIT_PURCHASE',
      ] as const) {
        expect(marketAllows(m, f)).toBe(false);
      }
    }
  });
});

describe('multilingual query words', () => {
  it('maps category, color and gender words to the Persian words the parser knows', () => {
    expect(translateQuery('kırmızı elbise kadın', 'tr')).toEqual({
      understood: 'قرمز پیراهن زنانه یک‌تکه زنانه',
      rest: '',
    });
    expect(translateQuery('KIRMIZI pamuklu ELBİSE', 'tr')).toEqual({
      understood: 'قرمز پیراهن زنانه یک‌تکه',
      rest: 'pamuklu',
    });
    expect(translateQuery('فستان أحمر قطن', 'ar')).toEqual({
      understood: 'پیراهن زنانه یک‌تکه قرمز',
      rest: 'قطن',
    });
    // Arabic letter forms are folded (ي/ى، ك، أ).
    expect(translateQuery('تي شيرت اسود', 'ar').understood).toBe('تیشرت مشکی');
    expect(translateQuery('Куртка сиёҳ', 'tg').understood).toBe('کاپشن مشکی');
    expect(translateQuery('پتلون نصواری', 'fa-AF').understood).toBe('شلوار قهوه‌ای');
  });
  it('leaves Persian queries to the existing parser', () => {
    expect(translateQuery(' مانتو کتان ', 'fa')).toEqual({ understood: '', rest: 'مانتو کتان' });
  });
});

describe('product JSON-LD in other currencies', () => {
  it('states the major-unit price and the shop currency', () => {
    const product = {
      id: 'p1',
      title: 'Elbise',
      categoryName: 'Elbise',
      minPriceRial: '149990',
      maxPriceRial: '149990',
      variants: [{ available: true }],
      images: [],
      colors: [],
      sizes: [],
      description: null,
    } as never;
    const ld = productJsonLd({ product, shopName: 'Butik', url: 'https://x/p1', currency: 'TRY' });
    expect(ld.offers).toMatchObject({ price: '1499.90', priceCurrency: 'TRY' });
  });
});

describe('price input in the displayed unit', () => {
  it('reads toman, lira and dinar in any digits, as the base unit', () => {
    expect(parseDisplayAmount('۲۵۰٬۰۰۰', 'IRR')).toBe(2_500_000n);
    expect(parseDisplayAmount('1.499,90', 'TRY')).toBe(149_990n);
    expect(parseDisplayAmount('1499.9', 'TRY')).toBe(149_990n);
    expect(parseDisplayAmount('1,500', 'TRY')).toBe(150_000n); // three digits after the mark: grouping;
    expect(parseDisplayAmount('1 500', 'TJS')).toBe(150_000n);
    expect(parseDisplayAmount('٢٥٠٠٠', 'IQD')).toBe(25_000n);
    expect(parseDisplayAmount('abc', 'TRY')).toBeNull();
    expect(displayAmountInput(149_990n, 'TRY')).toBe('1499.90');
    expect(displayAmountInput(2_500_000n, 'IRR')).toBe('250000');
  });
});
