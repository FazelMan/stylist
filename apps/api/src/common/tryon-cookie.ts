import { createHmac, timingSafeEqual } from 'node:crypto';
import { TRYON_SESSION_COOKIE } from '@stylist/contracts';
import type { Request } from 'express';

/** Signature of a try-on session id in its cookie (`id.hmac`, M1.9). */
export function signTryonSession(id: string, secret: string): string {
  return createHmac('sha256', secret).update(`tryon-sid:${id}`).digest('hex');
}

/**
 * The try-on session id of a request with a validly signed cookie, else null. Shared by the try-on
 * module and the storefront (an order after a try-on keeps its session, Q78) without a module
 * import between them.
 */
export function readTryonSession(req: Request, secret: string): string | null {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const raw = cookies?.[TRYON_SESSION_COOKIE];
  if (typeof raw !== 'string') return null;
  const [id, sig] = raw.split('.');
  if (!id || !sig || id.length > 64) return null;
  const want = Buffer.from(signTryonSession(id, secret));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}
