import { describe, expect, it } from 'vitest';
import { formatJalali, formatPhoneFa, formatToman, toFaDigits } from '../src/format';

describe('format', () => {
  it('converts digits to Persian', () => {
    expect(toFaDigits('09123456789')).toBe('۰۹۱۲۳۴۵۶۷۸۹');
    expect(toFaDigits(2026n)).toBe('۲۰۲۶');
  });

  it('formats rial as toman with Persian digits and separators', () => {
    expect(formatToman(1_250_000n)).toBe('۱۲۵٬۰۰۰ تومان');
    expect(formatToman(0n)).toBe('۰ تومان');
    expect(formatToman(99_999_999_990n)).toBe('۹٬۹۹۹٬۹۹۹٬۹۹۹ تومان');
    expect(formatToman(-50n)).toBe('−۵ تومان');
  });

  it('formats dates in the Jalali calendar, Tehran time', () => {
    // 2026-12-04 12:00 UTC = 13 Azar 1405
    expect(formatJalali(new Date(Date.UTC(2026, 11, 4, 12)))).toBe('۱۳ آذر ۱۴۰۵');
    expect(formatJalali(new Date(Date.UTC(2025, 2, 20, 21)))).toBe('۱ فروردین ۱۴۰۴');
  });

  it('shows an E.164 Iranian mobile as 09… with Persian digits', () => {
    expect(formatPhoneFa('+989123456789')).toBe('۰۹۱۲۳۴۵۶۷۸۹');
  });
});
