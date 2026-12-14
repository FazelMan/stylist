import type { SafeResponse } from '../../common/safe-fetch';
import { sniffImageType } from '../media';
import type { RadarTransport } from './polite-client';

// [پیکربندی] Largest product photo fetched (ADR 0051).
export const RADAR_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

export type ImageFetch =
  | { ok: true; body: Buffer; type: 'image/jpeg' | 'image/png' | 'image/webp' }
  | { ok: false; code: 'IMAGE_URL' | 'IMAGE_HTTP' | 'IMAGE_TYPE' | 'IMAGE_NETWORK' };

/**
 * One GET of a product photo the shop published in its product data (ADR 0051): https only,
 * through the SSRF-safe transport (no private address, no redirect), size-capped, and the type
 * read from the bytes, never from the URL or the header.
 */
export async function fetchImage(
  transport: RadarTransport,
  url: string,
  timeoutMs: number,
): Promise<ImageFetch> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, code: 'IMAGE_URL' };
  }
  if (u.protocol !== 'https:') return { ok: false, code: 'IMAGE_URL' };
  let res: SafeResponse;
  try {
    res = await transport(u.toString(), { maxBytes: RADAR_IMAGE_MAX_BYTES, timeoutMs });
  } catch {
    return { ok: false, code: 'IMAGE_NETWORK' };
  }
  if (res.status !== 200) return { ok: false, code: 'IMAGE_HTTP' };
  const type = sniffImageType(res.body);
  if (type !== 'image/jpeg' && type !== 'image/png' && type !== 'image/webp') {
    return { ok: false, code: 'IMAGE_TYPE' };
  }
  return { ok: true, body: res.body, type };
}
