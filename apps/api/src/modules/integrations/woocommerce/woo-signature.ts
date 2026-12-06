import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** Requests older or newer than this are refused (docs/04: Timestamp > 5 minutes). */
export const MAX_SKEW_SECONDS = 300;

export interface SignedParts {
  /** Unix seconds, as sent in x-fai-timestamp. */
  timestamp: string;
  method: string;
  /** Path and query exactly as requested, e.g. /v1/integrations/woocommerce/webhook. */
  path: string;
  /** x-fai-delivery ('' when absent). */
  delivery: string;
  body: Buffer;
}

/**
 * The string both sides sign (Q193). The PHP plugin builds the same one
 * (apps/wp-plugin/fashion-ai-connector/includes/class-signer.php); both test suites check the
 * same vector.
 */
export function canonical(p: SignedParts): string {
  const bodyHash = createHash('sha256').update(p.body).digest('hex');
  return [p.timestamp, p.method.toUpperCase(), p.path, p.delivery, bodyHash].join('\n');
}

export function sign(secret: string, p: SignedParts): string {
  return createHmac('sha256', secret).update(canonical(p)).digest('hex');
}

/** Constant-time check of the signature and the timestamp window. */
export function verify(
  secret: string,
  p: SignedParts,
  signature: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!/^\d{1,12}$/.test(p.timestamp)) return false;
  if (Math.abs(nowSeconds - Number(p.timestamp)) > MAX_SKEW_SECONDS) return false;
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const expected = Buffer.from(sign(secret, p), 'hex');
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}
