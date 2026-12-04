import { toAsciiDigits } from './common';

/** Shop slug: [a-z0-9-]{3,40} (docs/02), without leading, trailing or double dashes. */
export const SLUG_PATTERN = /^(?=.{3,40}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Decision Q49: slugs that collide with app routes, API paths or the platform's own name. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  'admin',
  'api',
  'app',
  'assets',
  'auth',
  'blog',
  'dashboard',
  'help',
  'login',
  'logout',
  'new',
  'p',
  's',
  'settings',
  'shop',
  'shops',
  'static',
  'stylist',
  'support',
  'www',
  'wp',
]);

export type SlugProblem = 'SHOP_SLUG_INVALID' | 'SHOP_SLUG_RESERVED';

/** null when the slug can be used (uniqueness is checked by the API). */
export function checkSlug(slug: string): SlugProblem | null {
  if (!SLUG_PATTERN.test(slug)) return 'SHOP_SLUG_INVALID';
  if (RESERVED_SLUGS.has(slug)) return 'SHOP_SLUG_RESERVED';
  return null;
}

const LETTERS: Record<string, string> = {
  آ: 'a',
  ا: 'a',
  أ: 'a',
  إ: 'e',
  ب: 'b',
  پ: 'p',
  ت: 't',
  ث: 's',
  ج: 'j',
  چ: 'ch',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'z',
  ر: 'r',
  ز: 'z',
  ژ: 'zh',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'z',
  ط: 't',
  ظ: 'z',
  ع: '',
  غ: 'gh',
  ف: 'f',
  ق: 'gh',
  ک: 'k',
  ك: 'k',
  گ: 'g',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  ة: 'h',
  ء: '',
  ئ: 'y',
  ؤ: 'v',
};

/** Simple Persian → Latin transliteration of one word (Persian vowels are mostly unwritten). */
function transliterateWord(word: string): string {
  return Array.from(word)
    .map((ch, i) => {
      if (ch === 'و') return i === 0 ? 'v' : 'o';
      if (ch === 'ی' || ch === 'ي') return i === 0 ? 'y' : 'i';
      return LETTERS[ch] ?? ch;
    })
    .join('');
}

function clamp(slug: string, max = 40): string {
  return slug.slice(0, max).replace(/-+$/, '');
}

/**
 * Suggests a valid slug from a shop name (Decision Q50). Always returns something that passes
 * checkSlug: short or reserved results get a "-shop" suffix, empty ones become "my-shop".
 */
export function suggestSlug(name: string): string {
  const latin = toAsciiDigits(name).toLowerCase().split(/\s+/).map(transliterateWord).join(' ');
  let slug = clamp(
    latin
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .replace(/-{2,}/g, '-'),
  );
  if (!slug) slug = 'my-shop';
  if (checkSlug(slug) !== null) slug = clamp(`${slug}-shop`.replace(/^-/, ''));
  return checkSlug(slug) === null ? slug : 'my-shop';
}

/** Alternatives offered when a slug is taken; all valid, distinct and different from `slug`. */
export function slugCandidates(slug: string): string[] {
  const base = clamp(slug, 34);
  const out = new Set<string>();
  for (const suffix of ['shop', 'online', 'store', '1', '2', '3']) {
    const candidate = `${base}-${suffix}`;
    if (candidate !== slug && checkSlug(candidate) === null) out.add(candidate);
  }
  return [...out].slice(0, 3);
}
