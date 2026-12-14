import { type Gender, normalizeFa } from '@stylist/contracts';
import { canonicalText, parseQuery } from '../search';
import type { RawPrice, RawProduct } from './extract';

/**
 * One vocabulary for both sides (ADR 0047): a product title and an admin's question go through
 * the same canonicalText + parseQuery, plus a few words shop titles use that public search keeps
 * as free text («کت»، «جکت»، «سوئی شرت»).
 */
export type Categories = readonly { id: string; nameFa: string }[];

export interface Understood {
  category: string | null;
  gender: Gender | null;
  color: string | null;
  size: string | null;
  minRial: bigint | null;
  maxRial: bigint | null;
  /** Free words left after everything above was understood. */
  words: string[];
}

/** Title words → taxonomy id, tried only when parseQuery found no category. */
const RADAR_CATEGORY_WORDS: [string[], string][] = [
  [['سوئی', 'شرت'], 'top.sweatshirt'],
  [['سویی', 'شرت'], 'top.sweatshirt'],
  [['سوییشرت'], 'top.sweatshirt'],
  [['کت', 'و', 'شلوار'], 'set.full'],
  [['جکت'], 'outer.jacket'],
  [['کت'], 'outer.jacket'],
  [['بلیزر'], 'outer.jacket'],
  [['پافر'], 'outer.jacket'],
  [['بامبر'], 'outer.jacket'],
  [['بارانی'], 'outer.coat'],
  [['پلیور'], 'top.knit'],
  [['ژاکت'], 'top.knit'],
  [['شمیز'], 'top.blouse'],
  [['سرهمی'], 'one.jumpsuit'],
  [['دامن'], 'bottom.skirt'],
  [['شلوارک'], 'bottom.shorts'],
  [['شلوار'], 'bottom.trousers'],
];

function wordCategory(tokens: string[]): string | null {
  for (const [phrase, id] of RADAR_CATEGORY_WORDS) {
    for (let i = 0; i + phrase.length <= tokens.length; i++) {
      if (phrase.every((p, k) => tokens[i + k] === p)) return id;
    }
  }
  return null;
}

export function understand(text: string, categories: Categories): Understood {
  const p = parseQuery(text, { categories });
  const words = normalizeFa(p.text)
    .split(' ')
    .filter((w) => w.length > 0);
  let category = p.category;
  if (!category) {
    category = wordCategory(normalizeFa(canonicalText(text)).split(' '));
  }
  // «پیراهن مردانه» is a shirt; parseQuery leaves «پیراهن» free because of women's dresses.
  if (!category && p.gender === 'MALE' && words.includes('پیراهن')) category = 'top.shirt';
  return {
    category,
    gender: p.gender,
    color: p.color,
    size: p.size,
    minRial: p.minRial,
    maxRial: p.maxRial,
    words,
  };
}

/** Text the free words of a question are matched against. */
export function normText(s: string): string {
  return normalizeFa(canonicalText(s))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ');
}

/** Path words of a product URL: «/fa/man/سوئي-شرت/12092» says «man» and «سوئي شرت». */
function urlWords(url: string): string {
  try {
    const path = decodeURIComponent(new URL(url).pathname);
    return path.replace(/[/_-]+/g, ' ').replace(/\b\d+\b/g, ' ');
  } catch {
    return '';
  }
}

export interface ShopFacts {
  priceUnit: 'RIAL' | 'TOMAN';
  noPrice: boolean;
  defaultGender: Gender | null;
}

/**
 * A price in rial. «IRT»/«TOMAN» is toman. «IRR» is what the shop's checked unit says it is
 * (two of the owner's shops write toman under «IRR»; ADR 0047). Any other currency: unknown.
 */
export function toRial(p: RawPrice | null, facts: ShopFacts): bigint | null {
  if (!p || facts.noPrice) return null;
  if (p.currency === 'IRT' || p.currency === 'TOMAN' || p.currency === 'TMN') return p.amount * 10n;
  if (p.currency === 'IRR' || p.currency === '') {
    return facts.priceUnit === 'TOMAN' ? p.amount * 10n : p.amount;
  }
  return null;
}

export interface ItemData {
  url: string;
  title: string;
  titleNorm: string;
  category: string | null;
  gender: Gender | null;
  colors: string[];
  sizes: string[];
  priceRial: bigint | null;
  regularRial: bigint | null;
  inStock: boolean | null;
  imageUrl: string | null;
}

/** A product as the radar stores it: understood with the question's own vocabulary. */
export function toItem(raw: RawProduct, facts: ShopFacts, categories: Categories): ItemData {
  const fromTitle = understand(raw.title, categories);
  const hintText = [...raw.hints, urlWords(raw.url)].join(' ');
  const fromHints = hintText.trim() ? understand(hintText, categories) : null;
  const colors = new Set<string>();
  if (fromTitle.color) colors.add(fromTitle.color);
  for (const c of raw.colors) {
    const u = understand(c, categories).color;
    colors.add(u ?? normalizeFa(c));
  }
  const priceRial = toRial(raw.price, facts);
  const regularRial = priceRial === null ? null : toRial(raw.regular, facts);
  return {
    url: raw.url,
    title: raw.title.slice(0, 300),
    titleNorm: normText(`${raw.title} ${raw.hints.join(' ')}`).slice(0, 1000),
    category: fromTitle.category ?? fromHints?.category ?? null,
    gender: fromTitle.gender ?? fromHints?.gender ?? facts.defaultGender,
    colors: [...colors].slice(0, 20),
    sizes: [...new Set(raw.sizes.map((s) => s.trim()).filter(Boolean))].slice(0, 20),
    priceRial,
    regularRial:
      regularRial !== null && priceRial !== null && regularRial > priceRial ? regularRial : null,
    inStock: raw.inStock,
    imageUrl: raw.imageUrl,
  };
}
