import { z } from 'zod';
import { defineEndpoint } from './endpoint';
import { feedbackComment } from './evaluation';
import {
  STYLIST_OCCASIONS,
  STYLIST_SLOTS,
  type StylistNeed,
  slotForCategory,
  stylistNeedSchema,
} from './stylist';

// ---------- the stylist expert (ADR 0061) ----------

/**
 * The platform's own tenant (migration stylist_expert): jobs that belong to no seller, such as
 * the stylist expert's reading of a request, live here with their GenerationTrace.
 */
export const PLATFORM_SHOP_ID = 'platform';

/** Input of a STYLIST_PARSE job: the request and the categories the answer may name. */
export const stylistParseInputSchema = z
  .object({
    /** The request, with phone numbers and long digit runs removed (no personal data). */
    text: z.string().trim().min(1).max(500),
    categories: z
      .array(z.object({ id: z.string().min(1).max(60), name: z.string().min(1).max(60) }).strict())
      .min(1)
      .max(300),
  })
  .strict();
export type StylistParseInput = z.infer<typeof stylistParseInputSchema>;

const word = z.string().trim().min(1).max(30);

/**
 * What the expert understood (the worker's normalized answer, stored in `job.qc.stylist`). Only
 * the reading of words: numbers the shopper wrote (budget, sizes) are read by the rules.
 */
export const stylistExpertAnswerSchema = z
  .object({
    gender: z.enum(['FEMALE', 'MALE']).nullable(),
    /** The request is for a child: the stylist is for adults only. */
    forChild: z.boolean(),
    occasion: z.enum(STYLIST_OCCASIONS).nullable(),
    pieces: z
      .array(
        z
          .object({
            category: z.string().min(1).max(60),
            /** The shopper's word for it («جاگر»), as written. */
            word: word.nullable(),
            /** Other words shops use in titles for the same piece («اسلش», «گرمکن»). */
            also: z.array(word).max(4),
            /** A color asked for this piece only («هودی مشکی»). */
            color: word.nullable(),
          })
          .strict(),
      )
      .max(3),
    colors: z.array(word).max(5),
    avoidColors: z.array(word).max(5),
    modest: z.boolean(),
    owned: z.array(z.enum(STYLIST_SLOTS)).max(7),
    /** The look in a few Persian words («اسپرت خیابانی»), shown as «what was understood». */
    vibe: z.string().trim().min(1).max(40).nullable(),
  })
  .strict();
export type StylistExpertAnswer = z.infer<typeof stylistExpertAnswerSchema>;

/**
 * The need from the rules (numbers, the words they know) and the expert's reading (any wording).
 * The rules keep what they read for sure: budget, sizes, a gender or occasion they found. The
 * expert's pieces come first (it understands wording the rules do not); a piece the rules found
 * in another slot is kept. Categories the platform does not have are dropped.
 */
export function mergeExpertNeed(
  rules: StylistNeed,
  expert: StylistExpertAnswer,
  known: ReadonlySet<string>,
): StylistNeed {
  const pieces = expert.pieces.filter((p) => known.has(p.category) && slotForCategory(p.category));
  const items: string[] = [];
  const slots = new Set<string>();
  for (const c of [...pieces.map((p) => p.category), ...rules.items]) {
    const slot = slotForCategory(c);
    if (!slot || slots.has(slot) || items.length >= 3) continue;
    slots.add(slot);
    items.push(c);
  }
  const styles: Record<string, string> = {};
  const also: Record<string, string[]> = {};
  const pieceColors: Record<string, string> = {};
  for (const c of items) {
    const p = pieces.find((x) => x.category === c);
    // A word the rules know for sure («jogger» → جاگر) wins over the model's spelling.
    const w = rules.styles[c] ?? p?.word;
    if (w) styles[c] = w;
    if (p && p.also.length > 0) also[c] = p.also;
    // A piece color the rules did not read among the colors written is the model's guess: kept
    // only when the rules read no color at all.
    if (p?.color && (rules.colors.length === 0 || rules.colors.includes(p.color))) {
      pieceColors[c] = p.color;
    }
  }
  const union = (a: readonly string[], b: readonly string[]) =>
    [...new Set([...a, ...b])].slice(0, 5);
  return stylistNeedSchema.parse({
    ...rules,
    gender: rules.gender ?? expert.gender,
    occasion: rules.occasion ?? expert.occasion,
    colors: union(rules.colors, expert.colors),
    avoidColors: union(rules.avoidColors, expert.avoidColors),
    coverage: rules.coverage === 'MODEST' || expert.modest ? 'MODEST' : 'ANY',
    owned: [...new Set([...rules.owned, ...expert.owned])],
    items,
    styles,
    also,
    pieceColors,
  });
}

/** Removes what could identify a person before the text leaves the API (phones, long digits). */
export function scrubStylistText(text: string): string {
  return text
    .replace(/[0-9۰-۹٠-٩]{7,}/g, '…')
    .replace(/\S+@\S+/g, '…')
    .trim()
    .slice(0, 500);
}

/** Coded reasons of «درست نفهمیدیم؟» (rule 11); free text only complements them. */
export const STYLIST_FEEDBACK_REASONS = [
  'PIECE_WRONG',
  'PIECE_MISSING',
  'GENDER_WRONG',
  'OCCASION_WRONG',
  'COLOR_WRONG',
  'SIZE_WRONG',
  'STYLE_WRONG',
  'OUTFIT_UGLY',
  'OTHER',
] as const;

export const stylistFeedbackBody = z
  .object({
    /** The expert's job of the answer, when it read the request. */
    expertJobId: z.string().min(1).max(40).nullable().default(null),
    helpful: z.boolean(),
    reasons: z.array(z.enum(STYLIST_FEEDBACK_REASONS)).max(9).default([]),
    comment: feedbackComment.optional(),
  })
  .strict();
export type StylistFeedbackBody = z.output<typeof stylistFeedbackBody>;

export const stylistExpertEndpoints = {
  feedback: defineEndpoint({
    method: 'POST',
    path: '/v1/public/stylist/feedback',
    request: stylistFeedbackBody,
    response: z.object({ ok: z.literal(true) }),
    auth: false,
  }),
};
