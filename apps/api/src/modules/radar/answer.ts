import {
  type Gender,
  type RadarAnswer,
  type RadarIntent,
  type RadarItem,
  type RadarShopSummary,
  normalizeFa,
} from '@stylist/contracts';
import { canonicalText } from '../search';
import { type Categories, understand } from './understand';

/** A fresh item as the question is answered over it (read from radar_items). */
export interface StoredItem {
  id: string;
  sourceId: string;
  shopName: string;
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
  fetchedAt: Date;
}

/** Phrases that ask for an order or a view, not for a product (matched on canonical text). */
const INTENTS: [RadarIntent, string[]][] = [
  [
    'CHEAPEST',
    [
      'ارزان ترین',
      'ارزانترین',
      'ارزون ترین',
      'ارزونترین',
      'کمترین قیمت',
      'cheapest',
      'lowest price',
      'arzoontarin',
      'arzuntarin',
      'arzantarin',
      'arzoon tarin',
      'arzan tarin',
    ],
  ],
  [
    'PRICIEST',
    [
      'گران ترین',
      'گرانترین',
      'گرون ترین',
      'گرونترین',
      'بیشترین قیمت',
      'most expensive',
      'priciest',
      'geroontarin',
      'geruntarin',
      'gerantarin',
      'geroon tarin',
      'geran tarin',
    ],
  ],
  [
    'COMPARE',
    ['مقایسه', 'compare', 'comparison', 'moghayese', 'moqayese', 'mogayese', 'moghayeseh'],
  ],
  [
    'WHO_HAS',
    [
      'کی داره',
      'کیا دارن',
      'کی دارد',
      'کدوم فروشگاه',
      'کدام فروشگاه',
      'کدوم برند',
      'کجا',
      'who has',
      'which shop',
      'which store',
      'where',
      'ki dare',
      'kio dare',
      'ki dareh',
      'kia daran',
      'koja',
    ],
  ],
  [
    'DISCOUNT',
    [
      'تخفیف دار',
      'تخفیفدار',
      'تخفیفی',
      'تخفیف',
      'حراج',
      'discount',
      'on sale',
      'sale',
      'takhfif',
      'takhfifi',
      'takhfif dar',
      'haraj',
    ],
  ],
  ['IN_STOCK', ['موجود', 'in stock', 'available', 'mojood', 'mojod', 'mojoud']],
];

/** Words of a question that are about asking, never about the product. */
const STOP = new Set(
  [
    'کی',
    'کیا',
    'داره',
    'دارن',
    'دارد',
    'دارند',
    'چی',
    'چه',
    'چند',
    'چنده',
    'قیمت',
    'قیمتها',
    'قیمت ها',
    'رو',
    'را',
    'ها',
    'های',
    'هارو',
    'از',
    'با',
    'و',
    'در',
    'به',
    'برای',
    'واسه',
    'هم',
    'میخوام',
    'میخواهم',
    'می خوام',
    'لطفا',
    'بده',
    'بگو',
    'نشون',
    'نشان',
    'همه',
    'تمام',
    'کن',
    'کنید',
    'کدوم',
    'کدام',
    'فروشگاه',
    'فروشگاهها',
    'فروشگاهی',
    'برند',
    'برندها',
    'هست',
    'هستن',
    'چیه',
    'لیست',
    'یه',
    'یک',
    'ی',
    'بین',
    'تومان',
    'تومن',
    'ریال',
    'what',
    'who',
    'has',
    'have',
    'which',
    'shop',
    'shops',
    'store',
    'stores',
    'the',
    'a',
    'an',
    'of',
    'in',
    'for',
    'me',
    'show',
    'find',
    'price',
    'prices',
    'is',
    'are',
    'any',
    'all',
    'kon',
    'gheymat',
    'qeymat',
    'ro',
  ].map((w) => normalizeFa(w)),
);

/** «شلوار» also means jeans; asking for a parent category means any of its children. */
function categoryMatches(asked: string, item: string | null): boolean {
  if (!item) return false;
  if (item === asked || item.startsWith(`${asked}.`)) return true;
  return asked === 'bottom.trousers' && item === 'bottom.jeans';
}

const RESULTS = 50;

function detectIntents(text: string): { intents: RadarIntent[]; rest: string } {
  let rest = ` ${normalizeFa(canonicalText(text)).replace(/[؟?!.,،]/g, ' ')} `.replace(/\s+/g, ' ');
  const intents: RadarIntent[] = [];
  for (const [intent, phrases] of INTENTS) {
    for (const p of phrases.map((x) => normalizeFa(x)).sort((a, b) => b.length - a.length)) {
      const needle = ` ${p} `;
      if (rest.includes(needle)) {
        if (!intents.includes(intent)) intents.push(intent);
        rest = rest.split(needle).join(' ');
      }
    }
  }
  return { intents, rest: rest.trim() };
}

function median(sorted: bigint[]): bigint | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  return ((sorted[mid - 1] ?? 0n) + (sorted[mid] ?? 0n)) / 2n;
}

function discount(i: StoredItem): number | null {
  if (i.priceRial === null || i.regularRial === null || i.regularRial <= i.priceRial) return null;
  return Number(((i.regularRial - i.priceRial) * 100n) / i.regularRial);
}

const byPrice = (dir: 1 | -1) => (a: StoredItem, b: StoredItem) => {
  if (a.priceRial === null) return b.priceRial === null ? 0 : 1;
  if (b.priceRial === null) return -1;
  return a.priceRial === b.priceRial ? 0 : (a.priceRial < b.priceRial ? -1 : 1) * dir;
};

/**
 * Answers an admin's question over every fresh item (ADR 0047): rules only, no AI call. Free
 * words that find nothing are dropped and the answer says so (`relaxedWords`).
 */
export function answer(
  question: string,
  items: readonly StoredItem[],
  categories: Categories,
): RadarAnswer {
  const { intents, rest } = detectIntents(question);
  const u = understand(rest, categories);
  const words = u.words.filter((w) => !STOP.has(w) && !/^\d+$/.test(w));

  const base = items.filter((i) => {
    if (u.category && !categoryMatches(u.category, i.category)) {
      const name = categories.find((c) => c.id === u.category)?.nameFa;
      if (!name || !i.titleNorm.includes(normalizeFa(name))) return false;
    }
    if (u.gender && u.gender !== 'UNISEX' && i.gender !== u.gender && i.gender !== 'UNISEX') {
      return false;
    }
    if (u.color && !i.colors.includes(u.color) && !i.titleNorm.includes(normalizeFa(u.color))) {
      return false;
    }
    if (u.size && !i.sizes.some((s) => s.toUpperCase() === u.size?.toUpperCase())) return false;
    if (u.minRial !== null && (i.priceRial === null || i.priceRial < u.minRial)) return false;
    if (u.maxRial !== null && (i.priceRial === null || i.priceRial > u.maxRial)) return false;
    if (intents.includes('IN_STOCK') && i.inStock !== true) return false;
    if (intents.includes('DISCOUNT') && discount(i) === null) return false;
    return true;
  });
  const withWords = base.filter((i) => words.every((w) => i.titleNorm.includes(w)));
  const relaxed = withWords.length === 0 && words.length > 0 && base.length > 0;
  const matched = relaxed ? base : withWords;

  const sort = intents.includes('CHEAPEST')
    ? 'PRICE_ASC'
    : intents.includes('PRICIEST')
      ? 'PRICE_DESC'
      : intents.includes('DISCOUNT')
        ? 'DISCOUNT'
        : u.minRial !== null || u.maxRial !== null || intents.includes('COMPARE')
          ? 'PRICE_ASC'
          : 'RELEVANCE';
  const ordered = [...matched].sort(
    sort === 'PRICE_DESC'
      ? byPrice(-1)
      : sort === 'DISCOUNT'
        ? (a, b) => (discount(b) ?? -1) - (discount(a) ?? -1) || byPrice(1)(a, b)
        : sort === 'PRICE_ASC'
          ? byPrice(1)
          : // Relevance: in stock first, then cheaper first.
            (a, b) => Number(b.inStock === true) - Number(a.inStock === true) || byPrice(1)(a, b),
  );

  const shops = new Map<string, StoredItem[]>();
  for (const i of matched) shops.set(i.sourceId, [...(shops.get(i.sourceId) ?? []), i]);
  const byShop: RadarShopSummary[] = [...shops.entries()].map(([sourceId, list]) => {
    const prices = list
      .flatMap((i) => (i.priceRial === null ? [] : [i.priceRial]))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return {
      sourceId,
      shopName: list[0]?.shopName ?? '',
      count: list.length,
      inStock: list.filter((i) => i.inStock === true).length,
      minRial: prices[0]?.toString() ?? null,
      medianRial: median(prices)?.toString() ?? null,
      maxRial: prices.at(-1)?.toString() ?? null,
    };
  });
  byShop.sort((a, b) => {
    if (a.minRial === null) return b.minRial === null ? b.count - a.count : 1;
    if (b.minRial === null) return -1;
    return BigInt(a.minRial) < BigInt(b.minRial)
      ? -1
      : BigInt(a.minRial) > BigInt(b.minRial)
        ? 1
        : 0;
  });

  const oldest = items.reduce<Date | null>(
    (m, i) => (m === null || i.fetchedAt < m ? i.fetchedAt : m),
    null,
  );
  const view = (i: StoredItem): RadarItem => ({
    id: i.id,
    sourceId: i.sourceId,
    shopName: i.shopName,
    title: i.title,
    url: i.url,
    priceRial: i.priceRial?.toString() ?? null,
    regularRial: i.regularRial?.toString() ?? null,
    discountPercent: discount(i),
    inStock: i.inStock,
    category: i.category,
    gender: i.gender,
    colors: i.colors,
    sizes: i.sizes,
    fetchedAt: i.fetchedAt.toISOString(),
  });
  return {
    query: question,
    understood: {
      category: u.category,
      categoryName: categories.find((c) => c.id === u.category)?.nameFa ?? null,
      gender: u.gender,
      color: u.color,
      size: u.size,
      minRial: u.minRial?.toString() ?? null,
      maxRial: u.maxRial?.toString() ?? null,
      words: relaxed ? [] : words,
      intents,
    },
    sort,
    relaxedWords: relaxed ? words : [],
    total: matched.length,
    items: ordered.slice(0, RESULTS).map(view),
    byShop,
    searched: items.length,
    oldestFetchedAt: oldest?.toISOString() ?? null,
  };
}
