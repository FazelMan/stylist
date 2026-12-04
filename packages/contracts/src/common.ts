import { z } from 'zod';

const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC = '٠١٢٣٤٥٦٧٨٩';

/** Converts Persian and Arabic-Indic digits to ASCII digits. */
export function toAsciiDigits(input: string): string {
  return input.replace(/[۰-۹٠-٩]/g, (d) => {
    const p = PERSIAN.indexOf(d);
    return String(p >= 0 ? p : ARABIC.indexOf(d));
  });
}

/**
 * Normalizes an Iranian mobile number to E.164 (+989XXXXXXXXX). Accepts 09…, 9…, 989…, 00989…,
 * +989…, with Persian or Arabic digits, spaces and dashes. Returns null if it is not a mobile number.
 */
export function normalizeIranMobile(input: string): string | null {
  const digits = toAsciiDigits(input).replace(/[\s\-()]/g, '');
  const m = /^(?:\+98|0098|98|0)?(9\d{9})$/.exec(digits);
  return m ? `+98${m[1] ?? ''}` : null;
}

export const phoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .transform((value, ctx) => {
    const e164 = normalizeIranMobile(value);
    if (e164 === null) {
      ctx.addIssue({ code: 'custom', message: 'PHONE_INVALID' });
      return z.NEVER;
    }
    return e164;
  });

/** Error body of every non-2xx response (domain error code + Persian message for the UI). */
export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
    details: z.unknown().optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;
