import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Signature of an outbound delivery (M2.7, ADR 0026): `sha256=` + hex HMAC-SHA256 of
 * "{timestamp}.{body}" with the endpoint's secret, the same scheme a receiver checks for inbound
 * webhooks (docs/04 §6).
 */
export function signWebhook(secret: string, timestamp: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

/** For receivers and tests: constant-time check, timestamp no older than `toleranceSeconds`. */
export function verifyWebhook(
  secret: string,
  header: { signature: string; timestamp: string },
  body: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): boolean {
  const ts = Number(header.timestamp);
  if (!Number.isInteger(ts) || Math.abs(nowSeconds - ts) > toleranceSeconds) return false;
  const expected = Buffer.from(signWebhook(secret, header.timestamp, body));
  const got = Buffer.from(header.signature);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/** Minutes before attempt n+1 (index = attempts so far − 1); 8 attempts in about 22 hours. */
export const WEBHOOK_BACKOFF_MINUTES = [1, 5, 15, 60, 180, 360, 720] as const;
export const WEBHOOK_MAX_ATTEMPTS = WEBHOOK_BACKOFF_MINUTES.length + 1;
/** Failed deliveries in a row before an endpoint is switched off. */
export const WEBHOOK_DISABLE_AFTER = 20;
export const WEBHOOK_MAX_ENDPOINTS = 5;
