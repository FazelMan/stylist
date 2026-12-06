/**
 * PII removal for free text that is stored (docs/06 §4, Q165): feedback comments and abuse
 * report details. Phone numbers (in any digit script), email addresses and street addresses are
 * replaced by a fixed marker before the text reaches the database.
 */

export const PII_MARKERS = {
  phone: '[شماره حذف شد]',
  email: '[ایمیل حذف شد]',
  address: '[آدرس حذف شد]',
} as const;

/** Persian and Arabic-Indic digits to ASCII, so a number written in any script is caught. */
export const asciiDigits = (s: string): string =>
  s.replace(/[۰-۹٠-٩]/g, (d) => String((d.charCodeAt(0) - (d >= '۰' ? 0x06f0 : 0x0660)) % 10));

// Unicode-aware: \w misses Persian letters, so local parts and domains use explicit classes.
const EMAIL =
  /[\p{L}\p{N}._%+-]+\s*(?:@|＠|\(at\)|\[at\])\s*[\p{L}\p{N}-]+(?:\s*\.\s*[\p{L}\p{N}-]+)+/giu;
// Seven or more digits, optionally separated by spaces, dots, dashes or parentheses (phones,
// postal codes, card-like numbers).
const NUMBER_RUN = /\+?\(?\d(?:[\s.\-()]*\d){6,}/g;
// An address phrase: a street word and what follows it, up to the end of the sentence.
const ADDRESS_WORDS = [
  'خیابان',
  'خ\\.',
  'کوچه',
  'بن‌بست',
  'بن بست',
  'بلوار',
  'میدان',
  'پلاک',
  'واحد',
  'طبقه',
  'کد پستی',
  'کدپستی',
];
const ADDRESS = new RegExp(`(?:${ADDRESS_WORDS.join('|')})[^.!?؟\\n]*`, 'g');

/** The text without phone numbers, email addresses and street addresses; null when empty. */
export function scrubPii(text: string | null | undefined, maxLength = 500): string | null {
  if (!text) return null;
  const clean = asciiDigits(text.normalize('NFC'))
    .replace(EMAIL, PII_MARKERS.email)
    .replace(ADDRESS, PII_MARKERS.address)
    .replace(NUMBER_RUN, PII_MARKERS.phone)
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > 0 ? clean.slice(0, maxLength) : null;
}
