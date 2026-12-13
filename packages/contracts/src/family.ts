import { z } from 'zod';
import { type ClosetItem, closetItemSchema } from './closet';
import { phoneSchema } from './common';
import { defineEndpoint, noBody } from './endpoint';
import { colorClass } from './outfits';
import { STYLIST_OCCASIONS, STYLIST_SLOTS, type StylistSlot } from './stylist';

// M4.6 (ADR 0041): family and couple styling. A buyer invites another buyer by phone; nothing is
// shared until that person accepts in their own account (consent of each person), and either side
// ends it at any time. While linked, each sees only the other's closet items (category, colour,
// title, product image): no sizes, no body measurements, no photos, no orders. The stylist then
// dresses both for the same occasion with one colour story.

export const FAMILY_RELATIONS = ['PARTNER', 'FAMILY'] as const;
export type FamilyRelation = (typeof FAMILY_RELATIONS)[number];
/** Links per person (pending and accepted, both directions). */
export const FAMILY_MAX_LINKS = 6;

export const familyInviteBody = z.object({
  phone: phoneSchema,
  relation: z.enum(FAMILY_RELATIONS),
});

export const familyLinkSchema = z.object({
  id: z.string(),
  relation: z.enum(FAMILY_RELATIONS),
  status: z.enum(['PENDING', 'ACCEPTED']),
  /** OUTGOING: I invited; INCOMING: I was invited. */
  direction: z.enum(['OUTGOING', 'INCOMING']),
  /**
   * The other person as shown to me: their name once they accepted (or the inviter's name on an
   * incoming invite); a pending outgoing invite shows only the last 4 digits of the phone I typed.
   */
  other: z.string(),
  createdAt: z.string(),
});
export type FamilyLink = z.infer<typeof familyLinkSchema>;

export const familyListSchema = z.object({ links: z.array(familyLinkSchema) });
export type FamilyList = z.infer<typeof familyListSchema>;

export const familyCoordinateBody = z.object({
  occasion: z.enum(STYLIST_OCCASIONS).default('CASUAL'),
});

/**
 * What one person sees of the other's closet item: title, category, slot, colour and the public
 * product image. Not where it came from (shop, product, link or purchase) nor when.
 */
export const familyItemSchema = closetItemSchema.pick({
  id: true,
  categoryId: true,
  slot: true,
  colorName: true,
  title: true,
  image: true,
});
export type FamilyItem = z.infer<typeof familyItemSchema>;

/** Only the shared fields of a closet item (never more, whoever's look it is). */
export const toFamilyItem = (i: ClosetItem): FamilyItem => ({
  id: i.id,
  categoryId: i.categoryId,
  slot: i.slot,
  colorName: i.colorName,
  title: i.title,
  image: i.image,
});

export const familyLookSchema = z.object({
  who: z.enum(['ME', 'THEM']),
  items: z.array(familyItemSchema),
  /** Slots this person needs for a full outfit but has not got: complete with the stylist. */
  missing: z.array(z.enum(STYLIST_SLOTS)),
});
export const familyCoordinateSchema = z.object({
  /** The shared colour story: a common neutral base and, when both have one, a common accent. */
  base: z.string().nullable(),
  accent: z.string().nullable(),
  looks: z.array(familyLookSchema),
});
export type FamilyCoordinate = z.infer<typeof familyCoordinateSchema>;

export const familyEndpoints = {
  list: defineEndpoint({
    method: 'GET',
    path: '/v1/me/family',
    auth: true,
    request: noBody,
    response: familyListSchema,
  }),
  invite: defineEndpoint({
    method: 'POST',
    path: '/v1/me/family',
    auth: true,
    request: familyInviteBody,
    response: familyLinkSchema,
  }),
  accept: defineEndpoint({
    method: 'POST',
    path: '/v1/me/family/:linkId/accept',
    auth: true,
    request: noBody,
    response: familyLinkSchema,
  }),
  end: defineEndpoint({
    method: 'DELETE',
    path: '/v1/me/family/:linkId',
    auth: true,
    request: noBody,
    response: z.void(),
  }),
  coordinate: defineEndpoint({
    method: 'POST',
    path: '/v1/me/family/:linkId/coordinate',
    auth: true,
    request: familyCoordinateBody,
    response: familyCoordinateSchema,
  }),
} as const;

// ---------- coordination (pure, deterministic) ----------

type Piece = Pick<ClosetItem, 'id' | 'slot' | 'categoryId' | 'colorName'>;

/** Categories that do not suit an occasion (a closet has no formality field; by category). */
const NOT_FOR: Partial<Record<(typeof STYLIST_OCCASIONS)[number], readonly string[]>> = {
  OFFICE: ['bottom.shorts', 'top.crop', 'top.sweatshirt'],
  PARTY: ['top.sweatshirt'],
};

/** Every outfit of one closet: a dress, or a top with a bottom; plus shoes when there are any. */
function outfitsOf(items: readonly Piece[], occasion: (typeof STYLIST_OCCASIONS)[number]) {
  const usable = items.filter((i) => i.slot && !(NOT_FOR[occasion] ?? []).includes(i.categoryId));
  const of = (slot: StylistSlot) =>
    usable.filter((i) => i.slot === slot).sort((a, b) => a.id.localeCompare(b.id));
  const shoes = of('SHOES').slice(0, 4);
  const cores: Piece[][] = [
    ...of('DRESS')
      .slice(0, 10)
      .map((d) => [d]),
    ...of('TOP')
      .slice(0, 10)
      .flatMap((t) =>
        of('BOTTOM')
          .slice(0, 10)
          .map((b) => [t, b]),
      ),
  ];
  const out = shoes.length === 0 ? cores : cores.flatMap((c) => shoes.map((s) => [...c, s]));
  const missing: StylistSlot[] = [];
  if (cores.length === 0) {
    if (of('TOP').length === 0 && of('DRESS').length === 0) missing.push('TOP');
    if (of('BOTTOM').length === 0 && of('DRESS').length === 0) missing.push('BOTTOM');
  }
  if (shoes.length === 0) missing.push('SHOES');
  return { outfits: out, missing };
}

const norm = (c: string) => c.trim().toLowerCase();

/** How well two colours go together across two people (0 to 2). */
export function familyHarmony(a: string, b: string): number {
  if (norm(a) === norm(b)) return 2;
  const x = colorClass(a, null);
  const y = colorClass(b, null);
  if (x.kind === 'UNKNOWN' || y.kind === 'UNKNOWN') return 0;
  if (x.kind === 'NEUTRAL' && y.kind === 'NEUTRAL') return 1;
  if (x.kind === 'NEUTRAL' || y.kind === 'NEUTRAL') return 1;
  const d = Math.abs(x.hue - y.hue) % 360;
  const gap = Math.min(d, 360 - d);
  if (gap <= 30) return 2; // tonal
  if (gap >= 150) return 1; // complementary
  return 0;
}

function score(a: readonly Piece[], b: readonly Piece[]): number {
  let s = 0;
  for (const x of a) for (const y of b) s += familyHarmony(x.colorName, y.colorName);
  return s / (a.length * b.length);
}

/**
 * Dresses two people for one occasion with one colour story: of all outfit pairs (capped) the one
 * whose colours go best together across the two closets; ties by item ids, so the answer is
 * stable. The base is a neutral both wear; the accent a non-neutral colour both wear (or null).
 */
export function coordinateLooks(
  mine: readonly Piece[],
  theirs: readonly Piece[],
  occasion: (typeof STYLIST_OCCASIONS)[number],
): {
  base: string | null;
  accent: string | null;
  me: string[];
  them: string[];
  missing: { me: StylistSlot[]; them: StylistSlot[] };
} {
  const a = outfitsOf(mine, occasion);
  const b = outfitsOf(theirs, occasion);
  let best: { s: number; x: Piece[]; y: Piece[] } | null = null;
  for (const x of a.outfits.slice(0, 200)) {
    for (const y of b.outfits.slice(0, 200)) {
      const s = score(x, y);
      if (!best || s > best.s + 1e-9) best = { s, x, y };
    }
  }
  const me = best?.x ?? a.outfits[0] ?? [];
  const them = best?.y ?? b.outfits[0] ?? [];
  const shared = (pred: (c: string) => boolean) => {
    const theirsColors = new Set(them.map((p) => norm(p.colorName)));
    return (
      me.find((p) => pred(p.colorName) && theirsColors.has(norm(p.colorName)))?.colorName ?? null
    );
  };
  const neutral = (c: string) => colorClass(c, null).kind === 'NEUTRAL';
  return {
    base: shared(neutral),
    accent: shared((c) => colorClass(c, null).kind === 'HUE'),
    me: me.map((p) => p.id),
    them: them.map((p) => p.id),
    missing: { me: a.missing, them: b.missing },
  };
}

/** Last 4 digits of an E.164 phone, for a pending outgoing invite (no full number in the UI). */
export const maskPhone = (e164: string) => `…${e164.slice(-4)}`;
