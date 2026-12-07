import type { NextFunction, Request, Response } from 'express';

/**
 * docs/04 §9 and M1.12 task 4: security headers on every API response. The API serves JSON and
 * one script (the WooCommerce widget loader), never a page, so nothing may frame or run it as a
 * document. HSTS only when cookies are Secure (HTTPS deployments): a plain-HTTP dev stack must
 * not be pinned to HTTPS.
 */
export function securityHeaders(opts: { hsts: boolean }) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (opts.hsts) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}
