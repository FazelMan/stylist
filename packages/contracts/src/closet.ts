import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';
import { colorClass } from './outfits';
import { publicImageSchema } from './storefront';
import { STYLIST_OCCASIONS, STYLIST_SLOTS, type StylistSlot } from './stylist';

// M4.2 (ADR 0037): the buyer's digital closet. Items come from past purchases (automatic), from a
// link to a product on the platform, or from a visual-search photo (its detected category and the
// colour the buyer picks; the photo itself is deleted right after processing, rule 7). The closet
// feeds the stylist's «I already have these» (`need.owned`) and plans a capsule or a trip.

export const CLOSET_MAX_ITEMS = 300;
export const CLOSET_SOURCES = ['PURCHASE', 'LINK', 'PHOTO'] as const;
export type ClosetSource = (typeof CLOSET_SOURCES)[number];
export const CLIMATES = ['HOT', 'MILD', 'COLD'] as const;
export type Climate = (typeof CLIMATES)[number];

/** The stylist slot of a taxonomy category (null: not part of an outfit plan). */
export function slotOfCategory(categoryId: string): StylistSlot | null {
  const [root] = categoryId.split('.');
  if (root === 'top') return 'TOP';
  if (root === 'bottom') return 'BOTTOM';
  if (root === 'one' || root === 'set') return 'DRESS';
  if (root === 'outer') return 'OUTER';
  if (categoryId === 'acc.shoes') return 'SHOES';
  if (categoryId === 'acc.bag') return 'BAG';
  if (categoryId === 'acc.scarf') return 'SCARF';
  return null;
}

export const closetItemSchema = z.object({
  id: z.string(),
  source: z.enum(CLOSET_SOURCES),
  categoryId: z.string(),
  slot: z.enum(STYLIST_SLOTS).nullable(),
  colorName: z.string(),
  title: z.string(),
  productId: z.string().nullable(),
  shopSlug: z.string().nullable(),
  image: publicImageSchema.nullable(),
  createdAt: z.string(),
});
export type ClosetItem = z.infer<typeof closetItemSchema>;

export const closetResponseSchema = z.object({
  items: z.array(closetItemSchema),
  /** Slots the closet already fills: the stylist's `need.owned`. */
  ownedSlots: z.array(z.enum(STYLIST_SLOTS)),
});
export type ClosetResponse = z.infer<typeof closetResponseSchema>;

export const closetLinkBody = z.object({
  /** A product page of a storefront on this platform: …/s/<shop>/p/<productId>. */
  url: z.string().trim().min(8).max(500),
  colorName: z.string().trim().min(1).max(40).optional(),
});

export const closetPhotoBody = z.object({
  visualSearchId: z.string().min(1).max(64),
  garment: z.number().int().min(0).max(9).default(0),
  colorName: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1).max(80).optional(),
});

/** The platform product a closet link points at (null: not a storefront product link). */
export function parseProductLink(url: string): { shopSlug: string; productId: string } | null {
  let path: string;
  try {
    path = new URL(url, 'https://x.invalid').pathname;
  } catch {
    return null;
  }
  const m = /^\/s\/([a-z0-9-]{3,40})\/p\/([a-z0-9]{8,40})\/?$/.exec(path);
  return m?.[1] && m[2] ? { shopSlug: m[1], productId: m[2] } : null;
}

// ---------- capsule and trip ----------

export const capsuleBody = z.object({
  days: z.number().int().min(1).max(30),
  climate: z.enum(CLIMATES),
  occasion: z.enum(STYLIST_OCCASIONS).default('CASUAL'),
});
export type CapsuleBody = z.infer<typeof capsuleBody>;

export const capsuleResponseSchema = z.object({
  /** The fewest items that dress every day (what to pack). */
  pack: z.array(z.string()),
  days: z.array(z.object({ day: z.number().int(), items: z.array(z.string()) })),
  /** Slots the plan needs but the closet lacks for this weather: complete them with the stylist. */
  missing: z.array(z.enum(STYLIST_SLOTS)),
  /** Distinct outfits the packed items make. */
  combos: z.number().int(),
});
export type CapsuleResponse = z.infer<typeof capsuleResponseSchema>;

/** Categories that do not suit a climate. */
const NOT_FOR: Record<Climate, readonly string[]> = {
  HOT: ['outer.coat', 'top.knit', 'top.sweatshirt'],
  MILD: [],
  COLD: ['bottom.shorts', 'top.crop'],
};

type PlanItem = Pick<ClosetItem, 'id' | 'slot' | 'categoryId' | 'colorName'>;

function neutralFirst(a: PlanItem, b: PlanItem): number {
  const na = colorClass(a.colorName, null).kind === 'NEUTRAL' ? 0 : 1;
  const nb = colorClass(b.colorName, null).kind === 'NEUTRAL' ? 0 : 1;
  return na - nb || a.id.localeCompare(b.id);
}

/**
 * Capsule and trip planner (pure, deterministic). Each day is a dress or a top with a bottom;
 * cold days also need an outer layer; shoes when the closet has them. It packs the fewest tops and
 * bottoms whose combinations cover the days (k × m ≥ days, smallest k + m), neutrals first so the
 * pieces go together, and rotates them so no two consecutive days repeat the same pair.
 */
export function planCapsule(items: readonly PlanItem[], body: CapsuleBody): CapsuleResponse {
  const usable = items.filter((i) => i.slot && !NOT_FOR[body.climate].includes(i.categoryId));
  const of = (slot: StylistSlot) => usable.filter((i) => i.slot === slot).sort(neutralFirst);
  const tops = of('TOP');
  const bottoms = of('BOTTOM');
  const dresses = of('DRESS');
  const outer = of('OUTER')[0] ?? null;
  const shoes = of('SHOES')[0] ?? null;
  const missing = new Set<StylistSlot>();
  if (body.climate === 'COLD' && !outer) missing.add('OUTER');
  if (dresses.length === 0 && (tops.length === 0 || bottoms.length === 0)) {
    if (tops.length === 0) missing.add('TOP');
    if (bottoms.length === 0) missing.add('BOTTOM');
  }

  // Smallest k + m with k ≤ tops, m ≤ bottoms and k × m ≥ days (or the most the closet has).
  let best: [number, number] = [Math.min(1, tops.length), Math.min(1, bottoms.length)];
  if (tops.length > 0 && bottoms.length > 0) {
    let bestCost = Infinity;
    for (let k = 1; k <= tops.length; k++) {
      for (let m = 1; m <= bottoms.length; m++) {
        const enough = k * m >= body.days;
        const cost = (enough ? 0 : 1000) + k + m - (enough ? 0 : k * m);
        if (cost < bestCost) {
          bestCost = cost;
          best = [k, m];
        }
      }
    }
  }
  const packTops = tops.slice(0, best[0]);
  const packBottoms = bottoms.slice(0, best[1]);
  // Every pair once; consecutive days change both pieces when they can.
  const left = packTops.flatMap((t) => packBottoms.map((b) => [t.id, b.id]));
  const pairs: string[][] = [];
  while (left.length > 0) {
    const last = pairs.at(-1);
    const i = Math.max(
      0,
      left.findIndex((p) => !last || (p[0] !== last[0] && p[1] !== last[1])),
    );
    pairs.push(...left.splice(i, 1));
  }
  const outfits: string[][] =
    pairs.length > 0 ? pairs : dresses.slice(0, body.days).map((d) => [d.id]);
  const extras = [outer, shoes].flatMap((i) => (i ? [i.id] : []));
  const days =
    outfits.length === 0
      ? []
      : Array.from({ length: body.days }, (_, d) => ({
          day: d + 1,
          items: [...(outfits[d % outfits.length] ?? []), ...extras],
        }));
  const pack = [...new Set(days.flatMap((d) => d.items))];
  return {
    pack,
    days,
    missing: [...missing],
    combos: new Set(outfits.map((o) => o.join('+'))).size,
  };
}

export const closetEndpoints = {
  list: defineEndpoint({
    method: 'GET',
    path: '/v1/me/closet',
    request: noBody,
    response: closetResponseSchema,
    auth: true,
  }),
  addLink: defineEndpoint({
    method: 'POST',
    path: '/v1/me/closet/link',
    request: closetLinkBody,
    response: closetItemSchema,
    auth: true,
  }),
  addPhoto: defineEndpoint({
    method: 'POST',
    path: '/v1/me/closet/photo',
    request: closetPhotoBody,
    response: closetItemSchema,
    auth: true,
  }),
  remove: defineEndpoint({
    method: 'DELETE',
    path: '/v1/me/closet/:itemId',
    request: noBody,
    response: z.undefined(),
    auth: true,
  }),
  capsule: defineEndpoint({
    method: 'POST',
    path: '/v1/me/closet/capsule',
    request: capsuleBody,
    response: capsuleResponseSchema,
    auth: true,
  }),
};
