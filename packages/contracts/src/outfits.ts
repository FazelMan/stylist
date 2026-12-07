import { z } from 'zod';
import type { AgeGroup, Gender } from './catalog';
import { defineEndpoint, noBody } from './endpoint';
import { publicImageSchema } from './storefront';

/**
 * «با چی ست کنم؟» (phase-2 M2.4): outfits from the same shop's products. Deterministic: hand-written
 * outfit templates per category, retrieval, a rule-based harmony score (color, formality, pattern,
 * style, season) and an availability filter. No LLM chooses anything; the explanation is built
 * from coded facts.
 */

// ---------- templates (hand-written knowledge graph) [تأیید شود: بازبینی استایلیست] ----------

const TOPS = ['top'];
const BOTTOMS = ['bottom.trousers', 'bottom.jeans', 'bottom.skirt', 'bottom.shorts'];
const OUTER = ['outer.jacket', 'outer.coat', 'outer.manteau'];

/** Each template is a list of slots; a slot lists category prefixes that may fill it. */
type Template = readonly (readonly string[])[];

/** [پیکربندی] Templates by anchor category prefix (the most specific prefix wins). */
export const OUTFIT_TEMPLATES: Record<string, readonly Template[]> = {
  top: [[BOTTOMS], [BOTTOMS, OUTER]],
  'outer.manteau': [[['bottom.trousers', 'bottom.jeans', 'bottom.skirt']], [TOPS, BOTTOMS]],
  outer: [[TOPS, BOTTOMS]],
  bottom: [[TOPS], [TOPS, OUTER]],
  'one.dress': [[OUTER]],
  'one.jumpsuit': [[['outer.jacket', 'outer.coat']]],
  'set.full': [[OUTER]],
};

export function templatesFor(categoryId: string): readonly Template[] {
  const parts = categoryId.split('.');
  for (let n = parts.length; n > 0; n--) {
    const t = OUTFIT_TEMPLATES[parts.slice(0, n).join('.')];
    if (t) return t;
  }
  return [];
}

const fills = (prefixes: readonly string[], categoryId: string) =>
  prefixes.some((p) => categoryId === p || categoryId.startsWith(`${p}.`));

// ---------- facts about a product ----------

/** [پیکربندی] Formality 0 (sport, home) .. 3 (formal) by category when no occasion is set. */
const CATEGORY_FORMALITY: Record<string, number> = {
  'top.tshirt': 0,
  'top.sweatshirt': 0,
  'top.crop': 0,
  'top.knit': 1,
  'top.shirt': 2,
  'top.blouse': 2,
  'bottom.jeans': 1,
  'bottom.shorts': 0,
  'bottom.trousers': 2,
  'bottom.skirt': 2,
  'outer.jacket': 1,
  'outer.manteau': 2,
  'outer.coat': 3,
  'one.dress': 2,
  'one.jumpsuit': 1,
  'set.full': 2,
};
const OCCASION_FORMALITY: Record<string, number> = {
  SPORT: 0,
  HOME: 0,
  CASUAL: 1,
  OFFICE: 2,
  FORMAL: 3,
  CEREMONY: 3,
  PARTY: 3,
};

type ColorClass = { kind: 'NEUTRAL' } | { kind: 'HUE'; hue: number } | { kind: 'UNKNOWN' };

/** [پیکربندی] Persian color words; neutrals go with everything (navy, denim and beige too). */
const NEUTRAL_WORDS = [
  'مشکی',
  'سیاه',
  'سفید',
  'طوسی',
  'خاکستری',
  'نوک مدادی',
  'کرم',
  'بژ',
  'نخودی',
  'شیری',
  'استخوانی',
  'سرمه',
  'سورمه',
  'جین',
  'black',
  'white',
  'gray',
  'grey',
  'beige',
  'cream',
  'navy',
];
const HUE_WORDS: [string, number][] = [
  ['زرشکی', 345],
  ['قرمز', 0],
  ['صورتی', 330],
  ['گلبهی', 15],
  ['نارنجی', 30],
  ['قهوه', 25],
  ['خردلی', 45],
  ['زرد', 55],
  ['یشمی', 150],
  ['سبز', 120],
  ['فیروزه', 180],
  ['آبی', 210],
  ['بنفش', 275],
  ['یاسی', 285],
  ['red', 0],
  ['pink', 330],
  ['orange', 30],
  ['brown', 25],
  ['yellow', 55],
  ['green', 120],
  ['blue', 210],
  ['purple', 275],
];

export function colorClass(name: string, hex: string | null): ColorClass {
  if (hex && /^#[0-9a-f]{6}$/i.test(hex)) {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    // Gray-ish, very dark or very light: a neutral.
    if (s < 0.2 || l < 0.15 || l > 0.9) return { kind: 'NEUTRAL' };
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    // Dark low-saturation blue is navy: neutral too.
    const hue = (h * 60 + 360) % 360;
    if (hue > 200 && hue < 250 && l < 0.3) return { kind: 'NEUTRAL' };
    return { kind: 'HUE', hue };
  }
  const n = name.trim().toLowerCase();
  if (NEUTRAL_WORDS.some((w) => n.includes(w))) return { kind: 'NEUTRAL' };
  const hit = HUE_WORDS.find(([w]) => n.includes(w));
  return hit ? { kind: 'HUE', hue: hit[1] } : { kind: 'UNKNOWN' };
}

export const OUTFIT_FACTS = [
  'NEUTRAL_BASE',
  'TONAL',
  'COMPLEMENTARY',
  'SAME_FORMALITY',
  'SHARED_STYLE',
  'ONE_PATTERN',
] as const;
export type OutfitFact = (typeof OUTFIT_FACTS)[number];

/** Harmony of two colors 0..1 and the fact that explains it. */
function colorPair(a: ColorClass, b: ColorClass): { score: number; fact: OutfitFact | null } {
  if (a.kind === 'NEUTRAL' || b.kind === 'NEUTRAL') return { score: 1, fact: 'NEUTRAL_BASE' };
  if (a.kind === 'UNKNOWN' || b.kind === 'UNKNOWN') return { score: 0.6, fact: null };
  const d = Math.min(Math.abs(a.hue - b.hue), 360 - Math.abs(a.hue - b.hue));
  if (d <= 30) return { score: 0.9, fact: 'TONAL' };
  if (d >= 150) return { score: 0.75, fact: 'COMPLEMENTARY' };
  if (d <= 60) return { score: 0.6, fact: null };
  return { score: 0.25, fact: null };
}

// ---------- input and result ----------

export interface OutfitColor {
  name: string;
  hex: string | null;
  /** Sizes of this color a shopper can order now. */
  sizes: readonly string[];
  /** Lowest price of an available variant of this color (rial digits). */
  minPriceRial: string;
}

export interface OutfitProduct {
  id: string;
  title: string;
  categoryId: string;
  gender: Gender;
  /** Adult and kids pieces never share an outfit. */
  ageGroup: AgeGroup;
  /** Merchant-confirmed attributes only (Q77). */
  attributes: readonly { key: string; value: unknown }[];
  /** Available colors only. */
  colors: readonly OutfitColor[];
}

export interface OutfitPick {
  productId: string;
  color: string;
  sizes: string[];
  minPriceRial: string;
}

export interface Outfit {
  items: OutfitPick[];
  facts: OutfitFact[];
  score: number;
}

const attr = (p: OutfitProduct, key: string): unknown =>
  p.attributes.find((a) => a.key === key)?.value;

function formality(p: OutfitProduct): number {
  const occasions = attr(p, 'occasion');
  if (Array.isArray(occasions)) {
    const levels = occasions.flatMap((o) =>
      typeof o === 'string' && o in OCCASION_FORMALITY ? [OCCASION_FORMALITY[o] as number] : [],
    );
    if (levels.length > 0) return Math.max(...levels);
  }
  const leaf = p.categoryId.split('.').slice(0, 2).join('.');
  return CATEGORY_FORMALITY[leaf] ?? 1;
}

const patterned = (p: OutfitProduct) => {
  const v = attr(p, 'pattern');
  return typeof v === 'string' && v !== 'SOLID';
};
const styles = (p: OutfitProduct): string[] => {
  const v = attr(p, 'style_tags');
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
};
const season = (p: OutfitProduct): string | null => {
  const v = attr(p, 'season');
  return typeof v === 'string' ? v : null;
};

const genderFits = (anchor: Gender, other: Gender) =>
  anchor === other || other === 'UNISEX' || anchor === 'UNISEX';

/** [پیکربندی] Weights of the harmony score and the lowest score an outfit may have. */
const WEIGHTS = { color: 0.45, formality: 0.35, pattern: 0.1, style: 0.1 };
export const MIN_OUTFIT_SCORE = 0.55;
const PER_SLOT = 8;

interface Piece {
  product: OutfitProduct;
  color: OutfitColor;
  cls: ColorClass;
}

function scoreOutfit(pieces: Piece[]): { score: number; facts: OutfitFact[] } {
  const facts = new Set<OutfitFact>();
  let color = 1;
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i] as Piece;
      const b = pieces[j] as Piece;
      const pair = colorPair(a.cls, b.cls);
      color = Math.min(color, pair.score);
      if (pair.fact) facts.add(pair.fact);
    }
  }
  // The color score is the worst pair: a neutral piece never hides two clashing hues.
  const levels = pieces.map((p) => formality(p.product));
  const spread = Math.max(...levels) - Math.min(...levels);
  if (spread === 0) facts.add('SAME_FORMALITY');
  const formal = 1 - spread / 3;
  const patterns = pieces.filter((p) => patterned(p.product)).length;
  const pattern = patterns <= 1 ? 1 : 0.3;
  if (patterns === 1) facts.add('ONE_PATTERN');
  const tagSets = pieces.map((p) => new Set(styles(p.product)));
  const shared = [...(tagSets[0] ?? [])].filter((t) => tagSets.every((s) => s.has(t)));
  if (shared.length > 0) facts.add('SHARED_STYLE');
  const style = shared.length > 0 ? 1 : 0.5;
  const seasons = new Set(
    pieces.map((p) => season(p.product)).filter((s) => s && s !== 'ALL_SEASON'),
  );
  const seasonPenalty = seasons.size > 1 ? 0.2 : 0;
  const score =
    WEIGHTS.color * color +
    WEIGHTS.formality * formal +
    WEIGHTS.pattern * pattern +
    WEIGHTS.style * style -
    seasonPenalty;
  // Facts in a stable order; a color fact only when the colors really go together.
  const ordered = OUTFIT_FACTS.filter((f) => facts.has(f)).filter(
    (f) => color >= 0.6 || !['NEUTRAL_BASE', 'TONAL', 'COMPLEMENTARY'].includes(f),
  );
  return { score: Math.round(score * 1000) / 1000, facts: ordered };
}

function bestColor(product: OutfitProduct, against: ColorClass): Piece | null {
  let best: Piece | null = null;
  let bestScore = -1;
  for (const color of product.colors) {
    if (color.sizes.length === 0) continue;
    const cls = colorClass(color.name, color.hex);
    const s = colorPair(against, cls).score;
    if (s > bestScore) {
      best = { product, color, cls };
      bestScore = s;
    }
  }
  return best;
}

/**
 * Up to `max` outfits around the anchor (in its chosen color, if available). Every item is a
 * different product with an available color and at least one available size; outfits share no
 * item when there are alternatives.
 */
export function buildOutfits(
  anchor: OutfitProduct,
  anchorColor: string | null,
  candidates: readonly OutfitProduct[],
  max = 3,
): Outfit[] {
  const anchorColors = anchor.colors.filter((c) => c.sizes.length > 0);
  const ac = anchorColors.find((c) => c.name === anchorColor) ?? anchorColors[0];
  if (!ac) return [];
  const anchorPiece: Piece = { product: anchor, color: ac, cls: colorClass(ac.name, ac.hex) };
  const pool = candidates.filter(
    (p) =>
      p.id !== anchor.id &&
      genderFits(anchor.gender, p.gender) &&
      p.ageGroup === anchor.ageGroup &&
      p.colors.some((c) => c.sizes.length > 0),
  );

  const options: { pieces: Piece[]; score: number; facts: OutfitFact[] }[] = [];
  for (const template of templatesFor(anchor.categoryId)) {
    const slots = template.map((prefixes) =>
      pool
        .filter((p) => fills(prefixes, p.categoryId))
        .flatMap((p) => {
          const piece = bestColor(p, anchorPiece.cls);
          return piece ? [piece] : [];
        })
        .map((piece) => ({ piece, s: scoreOutfit([anchorPiece, piece]).score }))
        .sort((a, b) => b.s - a.s || a.piece.product.id.localeCompare(b.piece.product.id))
        .slice(0, PER_SLOT)
        .map((x) => x.piece),
    );
    if (slots.some((s) => s.length === 0)) continue;
    const combine = (i: number, chosen: Piece[]): void => {
      if (i === slots.length) {
        const pieces = [anchorPiece, ...chosen];
        options.push({ pieces, ...scoreOutfit(pieces) });
        return;
      }
      for (const p of slots[i] ?? []) {
        if (chosen.some((c) => c.product.id === p.product.id)) continue;
        combine(i + 1, [...chosen, p]);
      }
    };
    combine(0, []);
  }
  options.sort(
    (a, b) =>
      b.score - a.score ||
      a.pieces.length - b.pieces.length ||
      a.pieces
        .map((p) => p.product.id)
        .join()
        .localeCompare(b.pieces.map((p) => p.product.id).join()),
  );

  const picked: typeof options = [];
  const used = new Set<string>();
  // First pass: no item shared between outfits; second pass fills up if there are too few.
  for (const pass of [true, false]) {
    for (const o of options) {
      if (picked.length >= max) break;
      if (o.score < MIN_OUTFIT_SCORE || picked.includes(o)) continue;
      const others = o.pieces.slice(1).map((p) => p.product.id);
      if (pass && others.some((id) => used.has(id))) continue;
      const key = others.slice().sort().join();
      if (
        picked.some(
          (p) =>
            p.pieces
              .slice(1)
              .map((x) => x.product.id)
              .sort()
              .join() === key,
        )
      )
        continue;
      picked.push(o);
      for (const id of others) used.add(id);
    }
  }
  return picked.map((o) => ({
    items: o.pieces.map((p) => ({
      productId: p.product.id,
      color: p.color.name,
      sizes: [...p.color.sizes],
      minPriceRial: p.color.minPriceRial,
    })),
    facts: o.facts,
    score: o.score,
  }));
}

// ---------- API ----------

export const outfitItemSchema = z.object({
  productId: z.string(),
  title: z.string(),
  categoryName: z.string(),
  color: z.string(),
  sizes: z.array(z.string()),
  minPriceRial: z.string(),
  image: publicImageSchema.nullable(),
});
export const outfitSchema = z.object({
  items: z.array(outfitItemSchema),
  facts: z.array(z.enum(OUTFIT_FACTS)),
  totalRial: z.string(),
});
export type PublicOutfit = z.infer<typeof outfitSchema>;
export const outfitsResponseSchema = z.object({ outfits: z.array(outfitSchema) });

export const outfitsQuery = z.object({ color: z.string().trim().max(40).optional() });

export const OUTFIT_FEEDBACK_REASONS = [
  'COLORS_CLASH',
  'STYLE_MISMATCH',
  'FORMALITY_MISMATCH',
  'NOT_MY_TASTE',
  'OTHER',
] as const;
export const outfitFeedbackBody = z
  .object({
    shopSlug: z.string().trim().toLowerCase().min(3).max(40),
    productId: z.string().min(1).max(60),
    itemIds: z.array(z.string().min(1).max(60)).min(2).max(4),
    helpful: z.boolean(),
    reasons: z.array(z.enum(OUTFIT_FEEDBACK_REASONS)).max(5).default([]),
  })
  .strict();

export const outfitEndpoints = {
  list: defineEndpoint({
    method: 'GET',
    path: '/v1/public/shops/:slug/products/:productId/outfits',
    request: noBody,
    response: outfitsResponseSchema,
    auth: false,
  }),
  feedback: defineEndpoint({
    method: 'POST',
    path: '/v1/public/outfit-feedback',
    request: outfitFeedbackBody,
    response: z.undefined(),
    auth: false,
  }),
} as const;
