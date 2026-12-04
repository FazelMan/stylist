// Display helpers (CLAUDE.md rule 10: Persian digits, Jalali dates; rule 4: rial in, toman out).

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Replaces ASCII digits with Persian digits. */
export function toFaDigits(input: string | number | bigint): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
}

/**
 * Formats an amount stored in rial (bigint) as toman with Persian digits, e.g. 1_250_000n rial →
 * "۱۲۵٬۰۰۰ تومان". Rial amounts that are not multiples of 10 are rounded down to whole toman.
 */
export function formatToman(rial: bigint, unit = 'تومان'): string {
  const negative = rial < 0n;
  const toman = (negative ? -rial : rial) / 10n;
  const body = toFaDigits(groupThousands(toman.toString()));
  return `${negative ? '−' : ''}${body} ${unit}`.trim();
}

const jalaliDate = new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-arabext', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  timeZone: 'Asia/Tehran',
});
const jalaliDateTime = new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-arabext', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Tehran',
});

/** Jalali (Solar Hijri) date in Persian, Tehran time, e.g. "۱۴ آذر ۱۴۰۵". */
export function formatJalali(date: Date, withTime = false): string {
  return (withTime ? jalaliDateTime : jalaliDate).format(date);
}

/** Shows a phone as 09… with Persian digits, e.g. +989123456789 → "۰۹۱۲۳۴۵۶۷۸۹". */
export function formatPhoneFa(e164: string): string {
  return toFaDigits(e164.replace(/^\+98/, '0'));
}
