/**
 * docs/04 §9, M1.12 task 4: the page headers.
 *
 * - CSP allows only this origin and our own media storage (`mediaOrigins`: the public-media CDN
 *   and the S3 endpoint of signed upload and view URLs). No outside script, font or CDN
 *   (CLAUDE.md rule 9).
 * - Next.js App Router writes its hydration data as inline scripts, so `script-src` keeps
 *   'unsafe-inline' (a nonce would make every page dynamic; Decision Q236). Outside sources stay
 *   blocked. Development adds 'unsafe-eval' for React Refresh.
 * - The panel and every page refuse frames (`frame-ancestors 'none'` and X-Frame-Options), except
 *   the try-on widget page, framed only by the seller's registered site.
 * - HSTS only where the site is served over HTTPS (`HSTS_ENABLED=true`).
 */
export function securityHeaders(opts: {
  frameAncestors: string;
  mediaOrigins: string;
  dev: boolean;
  hsts: boolean;
}): Record<string, string> {
  const media = opts.mediaOrigins
    .split(/\s+/)
    .filter((o) => /^https?:\/\/[^\s;,'"]+$/.test(o))
    .join(' ');
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${opts.dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${media}`.trim(),
    `media-src 'self' blob: ${media}`.trim(),
    "font-src 'self'",
    `connect-src 'self' ${media}${opts.dev ? ' ws:' : ''}`.trim(),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${opts.frameAncestors}`,
  ].join('; ');
  const headers: Record<string, string> = {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // The microphone only for voice search (ADR 0086), never on a page framed by another site.
    'Permissions-Policy': `camera=(), microphone=(${opts.frameAncestors === "'none'" ? 'self' : ''}), geolocation=(), payment=()`,
  };
  if (opts.frameAncestors === "'none'") headers['X-Frame-Options'] = 'DENY';
  if (opts.hsts) headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return headers;
}
