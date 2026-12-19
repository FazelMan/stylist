import { styleVision, exampleImage } from './style-vision';
export * from './style-vision';
import { z } from 'zod';
import { genderSchema } from './catalog';
import { defineEndpoint } from './endpoint';
import { colorClass } from './outfits';
import { publicImageSchema } from './storefront';

/**
 * Multi-shop stylist (phase-3 M3.1, ADR 0029). A shopper asks in Persian («برای مهمونی تا ۵
 * میلیون»); the platform answers with up to three outfits from the whole catalog:
 *   BALANCED (best harmony within the budget), ECONOMY (cheapest that still goes together) and
 *   SINGLE_SHOP (every piece from one shop: one shipping, one order).
 * Steps: understand the need → outfit template from a versioned knowledge graph → candidates per
 * slot from public search (organic ranking only) → harmony score → exact optimisation under the
 * budget (items + one shipping per shop) → deterministic re-check of price, stock and size →
 * explanation from coded facts only. Everything here is pure: the API feeds it, the critical
 * property test checks that no output ever breaks budget, stock or size.
 */

// ---------- need ----------

export const STYLIST_OCCASIONS = [
  'CASUAL',
  'OFFICE',
  'PARTY',
  'FORMAL',
  'UNIVERSITY',
  'SPORT',
  'TRAVEL',
  'WEDDING_GUEST',
] as const;
export type StylistOccasion = (typeof STYLIST_OCCASIONS)[number];

export const STYLIST_SLOTS = ['TOP', 'BOTTOM', 'DRESS', 'OUTER', 'SHOES', 'BAG', 'SCARF'] as const;
export type StylistSlot = (typeof STYLIST_SLOTS)[number];

/** Which size of the shopper a slot uses (bags and scarves have none). */
export const SLOT_SIZE_GROUP: Record<StylistSlot, 'TOP' | 'BOTTOM' | 'SHOES' | null> = {
  TOP: 'TOP',
  OUTER: 'TOP',
  DRESS: 'TOP',
  BOTTOM: 'BOTTOM',
  SHOES: 'SHOES',
  BAG: null,
  SCARF: null,
};

const rial = z.string().regex(/^\d{1,15}$/);
const size = z.string().trim().min(1).max(12);

export const stylistNeedSchema = z
  .object({
    budgetRial: rial.nullable(),
    taste: z
      .object({
        prefer: z.array(z.string().trim().min(2).max(30)).max(12),
        avoid: z.array(z.string().trim().min(2).max(30)).max(12),
      })
      .strict()
      .optional(),
    occasion: z.enum(STYLIST_OCCASIONS).nullable(),
    gender: genderSchema.exclude(['UNISEX']).nullable(),
    sizes: z
      .object({ TOP: size.optional(), BOTTOM: size.optional(), SHOES: size.optional() })
      .strict(),
    /** Colors the shopper likes (Persian names); pieces in them score higher. */
    colors: z.array(z.string().trim().min(1).max(30)).max(5),
    avoidColors: z.array(z.string().trim().min(1).max(30)).max(5),
    /** MODEST: no shorts, crop tops or short dresses. */
    coverage: z.enum(['ANY', 'MODEST']),
    /** Slots the shopper already has («این‌ها را دارم»): not filled. */
    owned: z.array(z.enum(STYLIST_SLOTS)).max(7),
    /** Products not to show again («عوضش کن»). */
    exclude: z.array(z.string().min(1).max(60)).max(50),
    /**
     * Categories the shopper named («یه شال میخوام»): every outfit holds one of them (ADR 0044).
     * Older clients leave it out.
     */
    items: z.array(z.string().trim().min(1).max(60)).max(3).default([]),
    /**
     * The shopper's word for a named piece, by category («جاگر» for `bottom.trousers`, «هودی» for
     * `top.sweatshirt`): that slot looks for pieces with the word first (owner, 1405/09/24: a
     * jogger asked for must not come back as dress trousers).
     */
    styles: z
      .record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(30))
      .refine((r) => Object.keys(r).length <= 3)
      .default({}),
    /**
     * ADR 0061: other words shops use in titles for a named piece, by category («اسلش», «گرمکن»
     * for a jogger), from the stylist expert; any one may match.
     */
    also: z
      .record(z.string().trim().min(1).max(60), z.array(z.string().trim().min(1).max(30)).max(4))
      .refine((r) => Object.keys(r).length <= 3)
      .default({}),
    /** ADR 0061: a color asked for one named piece only («هودی مشکی و شلوار طوسی»). */
    anchor: z
      .object({
        slot: z.enum(STYLIST_SLOTS),
        productId: z.string().min(1).max(64),
        color: z.string().max(40).optional(),
      })
      .optional(),
    pieceColors: z
      .record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(30))
      .refine((r) => Object.keys(r).length <= 3)
      .default({}),
  })
  .strict();
export type StylistNeed = z.infer<typeof stylistNeedSchema>;

export const EMPTY_NEED: StylistNeed = {
  budgetRial: null,
  occasion: null,
  gender: null,
  sizes: {},
  colors: [],
  avoidColors: [],
  coverage: 'ANY',
  owned: [],
  exclude: [],
  items: [],
  styles: {},
  also: {},
  pieceColors: {},
};

/** A request: free text plus whatever the form already fixed (form fields win over the text). */
export const stylistRequestBody = z
  .object({
    text: z.string().trim().max(500).default(''),
    need: stylistNeedSchema.partial().default({}),
  })
  .strict();
export type StylistRequestBody = z.infer<typeof stylistRequestBody>;

// ---------- knowledge graph (versioned, hand-written) [تأیید شود: بازبینی استایلیست] ----------

export const STYLIST_GRAPH_VERSION = 'sg-2026-12-08.1';

export interface SlotSpec {
  slot: StylistSlot;
  /** Category prefixes that may fill the slot. */
  categories: readonly string[];
  /** An optional slot (shoes, bag, scarf) is left out when nothing fits the budget. */
  required: boolean;
}
export type OutfitTemplate = readonly SlotSpec[];

const s = (slot: StylistSlot, categories: string[], required = true): SlotSpec => ({
  slot,
  categories,
  required,
});
const TOPS_CASUAL = ['top.tshirt', 'top.shirt', 'top.blouse', 'top.knit', 'top.sweatshirt'];
const SHOES = s('SHOES', ['acc.shoes'], false);
const BAG = s('BAG', ['acc.bag'], false);
const SCARF = s('SCARF', ['acc.scarf'], false);

/** Templates per occasion and gender, most typical first. */
export const STYLIST_GRAPH: Record<
  StylistOccasion,
  Record<'FEMALE' | 'MALE', readonly OutfitTemplate[]>
> = {
  CASUAL: {
    FEMALE: [
      [
        s('TOP', TOPS_CASUAL),
        s('BOTTOM', ['bottom.jeans', 'bottom.trousers', 'bottom.skirt']),
        SHOES,
      ],
      [s('OUTER', ['outer.manteau']), s('BOTTOM', ['bottom.jeans', 'bottom.trousers']), SHOES],
    ],
    MALE: [[s('TOP', TOPS_CASUAL), s('BOTTOM', ['bottom.jeans', 'bottom.trousers']), SHOES]],
  },
  OFFICE: {
    FEMALE: [
      [s('OUTER', ['outer.manteau']), s('BOTTOM', ['bottom.trousers']), SHOES, BAG],
      [
        s('TOP', ['top.shirt', 'top.blouse']),
        s('BOTTOM', ['bottom.trousers', 'bottom.skirt']),
        s('OUTER', ['outer.jacket']),
        SHOES,
      ],
    ],
    MALE: [
      [
        s('TOP', ['top.shirt']),
        s('BOTTOM', ['bottom.trousers']),
        s('OUTER', ['outer.jacket'], false),
        SHOES,
      ],
    ],
  },
  PARTY: {
    FEMALE: [
      [s('DRESS', ['one.dress']), SHOES, BAG],
      [s('TOP', ['top.blouse']), s('BOTTOM', ['bottom.skirt', 'bottom.trousers']), SHOES, BAG],
    ],
    MALE: [
      [
        s('TOP', ['top.shirt']),
        s('BOTTOM', ['bottom.trousers', 'bottom.jeans']),
        s('OUTER', ['outer.jacket'], false),
        SHOES,
      ],
    ],
  },
  FORMAL: {
    FEMALE: [
      [s('DRESS', ['one.dress']), s('OUTER', ['outer.coat', 'outer.jacket'], false), SHOES, BAG],
      [s('TOP', ['set.full']), SHOES, BAG],
    ],
    MALE: [
      [s('TOP', ['set.full']), SHOES],
      [
        s('TOP', ['top.shirt']),
        s('BOTTOM', ['bottom.trousers']),
        s('OUTER', ['outer.jacket']),
        SHOES,
      ],
    ],
  },
  UNIVERSITY: {
    FEMALE: [
      [
        s('OUTER', ['outer.manteau']),
        s('BOTTOM', ['bottom.jeans', 'bottom.trousers']),
        SHOES,
        SCARF,
      ],
    ],
    MALE: [[s('TOP', TOPS_CASUAL), s('BOTTOM', ['bottom.jeans', 'bottom.trousers']), SHOES]],
  },
  SPORT: {
    FEMALE: [[s('TOP', ['top.tshirt', 'top.sweatshirt']), s('BOTTOM', ['bottom.trousers']), SHOES]],
    MALE: [
      [
        s('TOP', ['top.tshirt', 'top.sweatshirt']),
        s('BOTTOM', ['bottom.trousers', 'bottom.shorts']),
        SHOES,
      ],
    ],
  },
  TRAVEL: {
    FEMALE: [
      [
        s('TOP', ['top.tshirt', 'top.sweatshirt', 'top.knit']),
        s('BOTTOM', ['bottom.jeans', 'bottom.trousers']),
        s('OUTER', ['outer.jacket', 'outer.coat', 'outer.manteau']),
        SHOES,
      ],
    ],
    MALE: [
      [
        s('TOP', ['top.tshirt', 'top.sweatshirt', 'top.knit']),
        s('BOTTOM', ['bottom.jeans', 'bottom.trousers']),
        s('OUTER', ['outer.jacket', 'outer.coat']),
        SHOES,
      ],
    ],
  },
  WEDDING_GUEST: {
    FEMALE: [[s('DRESS', ['one.dress']), SHOES, BAG]],
    MALE: [
      [s('TOP', ['set.full']), SHOES],
      [
        s('TOP', ['top.shirt']),
        s('BOTTOM', ['bottom.trousers']),
        s('OUTER', ['outer.jacket']),
        SHOES,
      ],
    ],
  },
};

/**
 * The nearest occasions to try, in order, when no shop has what an occasion's templates need (the
 * catalog has no men's shirt for OFFICE, no dress for WEDDING_GUEST). CASUAL is always last.
 */
export const OCCASION_FALLBACK: Record<StylistOccasion, readonly StylistOccasion[]> = {
  CASUAL: [],
  OFFICE: ['FORMAL', 'CASUAL'],
  PARTY: ['FORMAL', 'CASUAL'],
  FORMAL: ['PARTY', 'OFFICE', 'CASUAL'],
  UNIVERSITY: ['CASUAL'],
  SPORT: ['CASUAL'],
  TRAVEL: ['CASUAL'],
  WEDDING_GUEST: ['FORMAL', 'PARTY', 'CASUAL'],
};

/** Categories a MODEST request never gets. */
export const NOT_MODEST = ['bottom.shorts', 'top.crop'];

/** The slot a named category fills (the shopper's «… میخوام»). */
export function slotForCategory(category: string): StylistSlot | null {
  const head = category.split('.', 1)[0];
  if (category === 'acc.scarf') return 'SCARF';
  if (category === 'acc.bag') return 'BAG';
  if (category === 'acc.shoes') return 'SHOES';
  if (head === 'one') return 'DRESS';
  if (head === 'outer') return 'OUTER';
  if (head === 'bottom') return 'BOTTOM';
  if (head === 'top' || category === 'set.full') return 'TOP';
  return null;
}

/**
 * The templates for a need, with owned slots and (for MODEST) uncovered categories removed. A
 * named item (`need.items`) fills its slot alone and is required; a template without that slot
 * gets it. Templates that cannot hold every named item are dropped.
 */
export function templatesForNeed(need: StylistNeed): OutfitTemplate[] {
  if (!need.occasion || !need.gender) return [];
  const items = need.items.flatMap((c) => {
    const slot = slotForCategory(c);
    // A named piece already in the closet is outfit context, never a required purchase.
    return slot && !need.owned.includes(slot) ? [{ slot, category: c }] : [];
  });
  return STYLIST_GRAPH[need.occasion][need.gender]
    .map((t) => {
      let specs: SlotSpec[] = [...t];
      for (const item of items) {
        const spec: SlotSpec = { slot: item.slot, categories: [item.category], required: true };
        const at = specs.findIndex((x) => x.slot === item.slot);
        specs = at >= 0 ? specs.map((x, i) => (i === at ? spec : x)) : [...specs, spec];
      }
      return specs
        .filter((spec) => !need.owned.includes(spec.slot))
        .map((spec) => ({
          ...spec,
          categories:
            need.coverage === 'MODEST'
              ? spec.categories.filter((c) => !NOT_MODEST.some((n) => c.startsWith(n)))
              : spec.categories,
        }))
        .filter((spec) => spec.categories.length > 0);
    })
    .filter((t) => items.every((i) => t.some((spec) => spec.categories.includes(i.category))))
    .filter((t) => t.some((spec) => spec.required));
}

// ---------- optimisation ----------

/** One orderable variant of a product, as the catalog reported it. */
export interface StylistCandidate {
  productId: string;
  variantId: string;
  shopId: string;
  priceRial: bigint;
  available: boolean;
  size: string;
  color: string;
  colorHex: string | null;
  /** Relevance and data quality, 0..1 (from the organic search position). */
  quality: number;
}

export interface SlotCandidates {
  slot: StylistSlot;
  required: boolean;
  candidates: readonly StylistCandidate[];
}

export const OUTFIT_KINDS = ['BALANCED', 'ECONOMY', 'SINGLE_SHOP'] as const;
export type OutfitKind = (typeof OUTFIT_KINDS)[number];

export interface PlannedItem {
  slot: StylistSlot;
  candidate: StylistCandidate;
}

export interface PlannedOutfit {
  kind: OutfitKind;
  items: PlannedItem[];
  itemsRial: bigint;
  shippingRial: bigint;
  totalRial: bigint;
  score: number;
  harmony: number;
}

export interface PlanOptions {
  budgetRial: bigint;
  /** Shipping of one shop's parcel (every distinct shop adds one). */
  shippingRial: bigint;
  /** Size of the shopper per group; a slot of a given group only takes that size. */
  sizes: StylistNeed['sizes'];
  /** Score lost per extra shop (λ). */
  lambda: number;
  /** Best candidates kept per slot before the exact search. */
  perSlot: number;
}

export const DEFAULT_PLAN: Omit<PlanOptions, 'budgetRial' | 'sizes'> = {
  shippingRial: 600_000n,
  lambda: 0.15,
  perSlot: 8,
};

/** Harmony of two colors 0..1: a neutral goes with everything, near hues and opposites go well. */
const classCache = new Map<string, ReturnType<typeof colorClass>>();
function classOf(c: StylistCandidate): ReturnType<typeof colorClass> {
  const key = `${c.color}|${c.colorHex ?? ''}`;
  let v = classCache.get(key);
  if (!v) {
    v = colorClass(c.color, c.colorHex);
    if (classCache.size > 5000) classCache.clear();
    classCache.set(key, v);
  }
  return v;
}

export function colorHarmony(a: StylistCandidate, b: StylistCandidate): number {
  const x = classOf(a);
  const y = classOf(b);
  if (x.kind === 'NEUTRAL' || y.kind === 'NEUTRAL') return 1;
  if (x.kind === 'UNKNOWN' || y.kind === 'UNKNOWN') return 0.6;
  // Two colored pieces (no neutral between them) rarely make a good outfit: a light blue top on
  // bright blue trousers was offered (owner, 1405/09/24). Close hues stay acceptable, never ideal.
  const d = Math.min(Math.abs(x.hue - y.hue), 360 - Math.abs(x.hue - y.hue));
  if (d <= 30) return 0.6;
  if (d >= 150) return 0.5;
  if (d <= 60) return 0.4;
  return 0.2;
}

/** Whether a candidate may fill a slot at all: in stock, and in the shopper's size if given. */
export function fitsSlot(
  c: StylistCandidate,
  slot: StylistSlot,
  sizes: StylistNeed['sizes'],
): boolean {
  if (!c.available || c.priceRial <= 0n) return false;
  const group = SLOT_SIZE_GROUP[slot];
  const wanted = group ? sizes[group] : undefined;
  return wanted === undefined || c.size === wanted;
}

const W_QUALITY = 1;
const W_HARMONY = 1.2;
const MIN_PAIR = 0.5;
/** Score lost per piece already shown in an earlier outfit: three outfits, three looks. */
const REPEAT_PENALTY = 0.5;
/** Kept candidates of one product per slot (its colors), so one product cannot fill the list. */
const PER_PRODUCT = 2;

interface Choice {
  slot: StylistSlot;
  c: StylistCandidate | null;
  required?: boolean;
}

/**
 * An added piece the shopper did not ask for (shoes next to a hoodie and joggers) never costs
 * more than this many times the dearest piece they asked for; the outfit goes without it (owner,
 * 1405/09/24: a 26.8-million shoe next to a 5.6-million hoodie).
 */
const ADDED_PRICEY_TIMES = 2n;

function evaluate(
  choices: readonly Choice[],
  opts: PlanOptions,
  used: ReadonlySet<string> = new Set(),
): {
  items: PlannedItem[];
  itemsRial: bigint;
  shippingRial: bigint;
  score: number;
  harmony: number;
  minPair: number;
  pricey: number;
} {
  const items = choices.flatMap((ch) => (ch.c ? [{ slot: ch.slot, candidate: ch.c }] : []));
  const itemsRial = items.reduce((a, i) => a + i.candidate.priceRial, 0n);
  const shops = new Set(items.map((i) => i.candidate.shopId));
  const shippingRial = opts.shippingRial * BigInt(shops.size);
  let pairs = 0;
  let sum = 0;
  let minPair = 1;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const h = colorHarmony(
        (items[i] as PlannedItem).candidate,
        (items[j] as PlannedItem).candidate,
      );
      sum += h;
      pairs += 1;
      minPair = Math.min(minPair, h);
    }
  }
  const harmony = pairs === 0 ? 1 : sum / pairs;
  const skipped = choices.filter((ch) => ch.c === null).length;
  const quality = items.reduce((a, i) => a + i.candidate.quality, 0);
  const repeats = items.filter((i) => used.has(i.candidate.productId)).length;
  const asked = choices.flatMap((ch) => (ch.required && ch.c ? [ch.c.priceRial] : []));
  const dearest = asked.reduce((m, p) => (p > m ? p : m), 0n);
  const pricey =
    dearest > 0n
      ? choices.filter(
          (ch) => !ch.required && ch.c !== null && ch.c.priceRial > dearest * ADDED_PRICEY_TIMES,
        ).length
      : 0;
  const score =
    W_QUALITY * quality +
    W_HARMONY * harmony * items.length -
    opts.lambda * Math.max(0, shops.size - 1) -
    0.6 * skipped -
    REPEAT_PENALTY * repeats;
  return {
    items,
    itemsRial,
    shippingRial,
    score: Math.round(score * 1000) / 1000,
    harmony,
    minPair,
    pricey,
  };
}

/**
 * The candidates of a slot the exact search looks at: the best piece of every shop first (owner,
 * 1405/09/24: the outfit is built from all shops, not from the two products ranked first), then
 * the best by quality, at most `PER_PRODUCT` colors of one product, then the cheapest.
 */
export function keptCandidates(
  candidates: readonly StylistCandidate[],
  perSlot: number,
): StylistCandidate[] {
  const ok = [...candidates].sort(
    (a, b) => b.quality - a.quality || (a.priceRial < b.priceRial ? -1 : 1),
  );
  const kept = new Map<string, StylistCandidate>();
  const ofProduct = new Map<string, number>();
  const add = (c: StylistCandidate) => {
    if (kept.has(c.variantId) || (ofProduct.get(c.productId) ?? 0) >= PER_PRODUCT) return;
    kept.set(c.variantId, c);
    ofProduct.set(c.productId, (ofProduct.get(c.productId) ?? 0) + 1);
  };
  const shops = new Set<string>();
  for (const c of ok) {
    if (kept.size >= perSlot) break;
    if (shops.has(c.shopId)) continue;
    shops.add(c.shopId);
    add(c);
  }
  for (const c of ok) {
    if (kept.size >= perSlot) break;
    add(c);
  }
  // The cheapest too, so ECONOMY still sees cheap pieces.
  const byPrice = [...ok].sort((a, b) =>
    a.priceRial < b.priceRial ? -1 : a.priceRial > b.priceRial ? 1 : 0,
  );
  const cheap = Math.ceil(perSlot / 3);
  for (const c of byPrice.slice(0, cheap * 2)) {
    if (kept.size >= perSlot + cheap) break;
    add(c);
  }
  return [...kept.values()];
}

/**
 * The best outfit of one kind, exactly (branch and bound over the kept candidates), or null when
 * no combination fits. Constraints: one piece per required slot, at most one per optional slot,
 * items + shipping ≤ budget, stock and size per `fitsSlot`; SINGLE_SHOP: one shop only;
 * ECONOMY: the cheapest (ties: higher score). Every pair of colors goes together unless
 * `loose`; pieces in `used` (shown in an earlier outfit) lose score.
 */
export function solveOutfit(
  slots: readonly SlotCandidates[],
  opts: PlanOptions,
  kind: OutfitKind,
  used: ReadonlySet<string> = new Set(),
  loose = false,
): PlannedOutfit | null {
  const lists = slots.map((sl) => {
    const kept = keptCandidates(
      sl.candidates.filter(
        (c) => fitsSlot(c, sl.slot, opts.sizes) && c.priceRial <= opts.budgetRial,
      ),
      opts.perSlot,
    );
    const options: (StylistCandidate | null)[] = [...kept];
    if (!sl.required) options.push(null);
    return { slot: sl.slot, required: sl.required, options };
  });
  if (lists.some((l) => l.options.length === 0)) return null;
  const minRest: bigint[] = [];
  let acc = 0n;
  for (let i = lists.length - 1; i >= 0; i--) {
    minRest[i] = acc;
    const l = lists[i] as (typeof lists)[number];
    const cheapest = l.options.reduce<bigint | null>(
      (m, c) => (c === null ? 0n : m === null || c.priceRial < m ? c.priceRial : m),
      null,
    );
    acc += cheapest ?? 0n;
  }

  let best: { outfit: ReturnType<typeof evaluate>; total: bigint } | null = null;
  const chosen: Choice[] = [];
  const shopsOf = () => new Set(chosen.flatMap((ch) => (ch.c ? [ch.c.shopId] : [])));

  const better = (cand: ReturnType<typeof evaluate>, total: bigint): boolean => {
    if (!best) return true;
    if (kind === 'ECONOMY') {
      if (total !== best.total) return total < best.total;
      return cand.score > best.outfit.score;
    }
    return cand.score > best.outfit.score;
  };

  const walk = (i: number, spent: bigint) => {
    const shops = shopsOf();
    if (kind === 'SINGLE_SHOP' && shops.size > 1) return;
    // Lower bound of the total: what is chosen, the cheapest of the rest, one shipping per shop.
    const floor =
      spent +
      (minRest[i] ?? 0n) +
      opts.shippingRial * BigInt(Math.max(shops.size, i < lists.length ? 1 : 0));
    if (floor > opts.budgetRial) return;
    if (kind === 'ECONOMY' && best && spent + (minRest[i] ?? 0n) > best.total) return;
    if (i === lists.length) {
      const e = evaluate(chosen, opts, used);
      if (e.items.length === 0) return;
      const total = e.itemsRial + e.shippingRial;
      if (total > opts.budgetRial) return;
      if (!loose && e.minPair < MIN_PAIR) return;
      if (e.pricey > 0) return;
      if (better(e, total)) best = { outfit: e, total };
      return;
    }
    const l = lists[i] as (typeof lists)[number];
    for (const c of l.options) {
      chosen.push({ slot: l.slot, c, required: l.required });
      walk(i + 1, spent + (c?.priceRial ?? 0n));
      chosen.pop();
    }
  };
  walk(0, 0n);
  // `best` is set inside the closure; TypeScript does not follow that assignment.
  const b = best as { outfit: ReturnType<typeof evaluate>; total: bigint } | null;
  if (!b) return null;
  return {
    kind,
    items: b.outfit.items,
    itemsRial: b.outfit.itemsRial,
    shippingRial: b.outfit.shippingRial,
    totalRial: b.total,
    score: b.outfit.score,
    harmony: Math.round(b.outfit.harmony * 1000) / 1000,
  };
}

/**
 * The three outfits, each with other pieces where the catalog allows (a piece of an earlier
 * outfit loses score); a kind that repeats an earlier outfit exactly is dropped. Colors that
 * clash are taken only when no outfit of that kind has every pair going together.
 */
export function planOutfits(slots: readonly SlotCandidates[], opts: PlanOptions): PlannedOutfit[] {
  const out: PlannedOutfit[] = [];
  const seen = new Set<string>();
  const used = new Set<string>();
  for (const kind of OUTFIT_KINDS) {
    const o = solveOutfit(slots, opts, kind, used) ?? solveOutfit(slots, opts, kind, used, true);
    if (!o) continue;
    const key = o.items
      .map((i) => i.candidate.variantId)
      .sort()
      .join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(o);
    for (const i of o.items) used.add(i.candidate.productId);
  }
  return out;
}

// ---------- deterministic check (step 7) ----------

export const STYLIST_VIOLATIONS = [
  'OVER_BUDGET',
  'OUT_OF_STOCK',
  'WRONG_SIZE',
  'UNKNOWN_ITEM',
  'PRICE_CHANGED',
  'SLOT_MISSING',
  'SLOT_TWICE',
  'MANY_SHOPS',
] as const;
export type StylistViolation = (typeof STYLIST_VIOLATIONS)[number];

/** Fresh catalog data of a variant, read again just before answering. */
export interface FreshVariant {
  priceRial: bigint;
  available: boolean;
  size: string;
  shopId: string;
  productId: string;
}

/**
 * Checks an outfit against fresh data with plain arithmetic: every item exists, is in stock, has
 * the shopper's size and the same price; one item per required slot; items + shipping within the
 * budget; SINGLE_SHOP has one shop. An outfit with any violation is never shown.
 */
export function validateOutfit(
  outfit: PlannedOutfit,
  template: readonly { slot: StylistSlot; required: boolean }[],
  opts: Pick<PlanOptions, 'budgetRial' | 'shippingRial' | 'sizes'>,
  fresh: ReadonlyMap<string, FreshVariant>,
): StylistViolation[] {
  const v = new Set<StylistViolation>();
  let items = 0n;
  const shops = new Set<string>();
  const slots = new Map<StylistSlot, number>();
  for (const it of outfit.items) {
    slots.set(it.slot, (slots.get(it.slot) ?? 0) + 1);
    const f = fresh.get(it.candidate.variantId);
    if (!f || f.productId !== it.candidate.productId || f.shopId !== it.candidate.shopId) {
      v.add('UNKNOWN_ITEM');
      continue;
    }
    if (!f.available) v.add('OUT_OF_STOCK');
    if (f.priceRial !== it.candidate.priceRial) v.add('PRICE_CHANGED');
    const group = SLOT_SIZE_GROUP[it.slot];
    const wanted = group ? opts.sizes[group] : undefined;
    if (wanted !== undefined && f.size !== wanted) v.add('WRONG_SIZE');
    items += f.priceRial;
    shops.add(f.shopId);
  }
  for (const spec of template) {
    const n = slots.get(spec.slot) ?? 0;
    if (spec.required && n === 0) v.add('SLOT_MISSING');
    if (n > 1) v.add('SLOT_TWICE');
  }
  if (items + opts.shippingRial * BigInt(shops.size) > opts.budgetRial) v.add('OVER_BUDGET');
  if (outfit.kind === 'SINGLE_SHOP' && shops.size > 1) v.add('MANY_SHOPS');
  return STYLIST_VIOLATIONS.filter((x) => v.has(x));
}

// ---------- explanation facts and the public answer ----------

export const STYLIST_FACTS = [
  'WITHIN_BUDGET',
  'ONE_SHOP',
  'SHOPS',
  'NEUTRAL_BASE',
  'COLORS_MATCH',
  'YOUR_SIZE',
  'OWNED_SKIPPED',
  'CHEAPEST',
] as const;
export type StylistFact = (typeof STYLIST_FACTS)[number];

export const stylistFactSchema = z.object({
  code: z.enum(STYLIST_FACTS),
  /** Numbers as rial digits or counts; slot names as codes. */
  params: z.record(z.string(), z.string()),
});

export const stylistItemSchema = z.object({
  slot: z.enum(STYLIST_SLOTS),
  productId: z.string(),
  variantId: z.string(),
  title: z.string(),
  shopSlug: z.string(),
  shopName: z.string(),
  color: z.string(),
  size: z.string(),
  /**
   * Sizes of this color that can be ordered now (owner, 1405/09/24). With no size given, `size`
   * is the same middle size across the outfit where the shops have it; the shopper sees the rest.
   * Empty for a radar piece (sizes only on the brand's site).
   */
  sizes: z.array(z.string()).default([]),
  /** In-stock variants of the offered color only. Radar products have no verified pairs. */
  choices: z
    .array(z.object({ variantId: z.string(), size: z.string(), priceRial: rial }))
    .optional(),
  priceRial: rial,
  image: publicImageSchema.nullable(),
  /**
   * ADR 0058: a piece of a brand that is not on the platform (market radar): bought only on the
   * brand's site through `goUrl`; its price was read at `priceAt`. The shopping agent never orders
   * it. Null for a piece of a shop on the platform.
   */
  external: z
    .object({ goUrl: z.string(), priceAt: z.iso.datetime().nullable() })
    .nullable()
    .default(null),
});

export const stylistOutfitSchema = z.object({
  kind: z.enum(OUTFIT_KINDS),
  items: z.array(stylistItemSchema),
  itemsRial: rial,
  shippingRial: rial,
  totalRial: rial,
  shopCount: z.number().int(),
  facts: z.array(stylistFactSchema),
});
export type StylistOutfit = z.infer<typeof stylistOutfitSchema>;

/**
 * Only TEXT is asked now (owner, 1405/09/22): «چه می‌خواهید» is the one required field; budget,
 * occasion and gender come from the text or the form, or a default. The other values stay for API
 * clients built on M3.1.
 */
export const STYLIST_QUESTIONS = ['TEXT', 'BUDGET', 'OCCASION', 'GENDER'] as const;

export const stylistResponseSchema = z.object({
  need: stylistNeedSchema,
  /** The request text is empty: ask for it first (no outfits until answered). */
  question: z.enum(STYLIST_QUESTIONS).nullable(),
  outfits: z.array(stylistOutfitSchema),
  /** Why nothing came back: no template, no product at all for it, or nothing within the limits. */
  // FOR_CHILD (ADR 0061): the expert read a request for a child; the stylist is for adults only.
  empty: z.enum(['NO_TEMPLATE', 'NO_PRODUCTS', 'NOTHING_FITS', 'FOR_CHILD']).nullable(),
  /**
   * How the request was widened when, as asked, it gave nothing (owner, 1405/09/23: an empty answer
   * to an ordinary request reads as «broken»). `occasion`: the outfits are of this nearby occasion,
   * not the one asked; `itemOnly`: the budget was spent on the named piece and the rest of the
   * outfit was added only where it fit. null: answered exactly as asked.
   */
  fallback: z
    .object({ occasion: z.enum(STYLIST_OCCASIONS).nullable(), itemOnly: z.boolean() })
    .nullable()
    .default(null),
  /** Persian names of `need.items`, in the same order, for «what was understood». */
  itemNames: z.array(z.string()).default([]),
  graphVersion: z.string(),
  /**
   * ADR 0061: the stylist expert read the request (null: the rules alone, the expert was off,
   * slow or failed). `jobId` goes back with «درست نفهمیدیم؟»; `vibe` is the look it understood.
   */
  expert: z
    .object({ jobId: z.string(), vibe: z.string().nullable(), forChild: z.boolean() })
    .nullable()
    .default(null),
});
export type StylistResponse = z.infer<typeof stylistResponseSchema>;

export const expertPurchase = stylistRequestBody.extend({ credits: z.number().int().positive() });
export const stylistEndpoints = {
  quote: defineEndpoint({
    method: 'GET',
    path: '/v1/public/stylist/quote',
    request: z.undefined(),
    response: z.object({ enabled: z.boolean(), credits: z.number().int().nonnegative() }),
    auth: false,
  }),
  expert: defineEndpoint({
    method: 'POST',
    path: '/v1/public/stylist/expert',
    request: expertPurchase,
    response: z.object({ result: stylistResponseSchema, charged: z.number().int().nonnegative() }),
    auth: true,
  }),
  plan: defineEndpoint({
    method: 'POST',
    path: '/v1/public/stylist',
    request: stylistRequestBody,
    response: stylistResponseSchema,
    auth: false,
  }),
};

const terms = z.array(z.string().trim().min(1).max(30)).max(8);
export const styleMemory = z
  .object({
    note: z.string().max(350),
    tags: terms,
    likes: terms,
    avoids: terms,
    examples: z
      .array(
        z
          .object({
            image: exampleImage,
            vision: styleVision.optional(),
            caption: z.string().max(90),
            palette: terms,
          })
          .strict(),
      )
      .max(3),
    learning: z.boolean(),
    votes: z
      .array(
        z.object({ id: z.string().max(240), positive: z.boolean(), colors: terms, terms }).strict(),
      )
      .max(16),
  })
  .strict();
export type StyleMemory = z.infer<typeof styleMemory>;
export const memoryWrite = z
  .object({ revision: z.uuid().nullable(), profile: styleMemory.nullable() })
  .strict();
const memoryResponse = memoryWrite.extend({ conflict: z.boolean().optional() });
export const memoryEndpoints = {
  read: defineEndpoint({
    method: 'GET',
    path: '/v1/me/style-memory',
    auth: true,
    request: z.undefined(),
    response: memoryResponse,
  }),
  save: defineEndpoint({
    method: 'PUT',
    path: '/v1/me/style-memory',
    auth: true,
    request: memoryWrite,
    response: memoryResponse,
  }),
};
