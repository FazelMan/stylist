import { type NextRequest, NextResponse } from 'next/server';
import { securityHeaders } from './lib/security-headers';

const apiUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
const EMBED_PREFIX = '/tryon/embed/';

/**
 * docs/04 §6 and §9: the try-on widget page may be framed only by the seller's registered site
 * (M1.9, Q206). Every other use of the page in a frame is refused by the browser.
 */
async function embedAncestors(pathname: string): Promise<string> {
  const [, , , connectionId = '', wooProductId = ''] = pathname.split('/');
  try {
    const res = await fetch(
      `${apiUrl}/v1/public/widget/tryon/${encodeURIComponent(connectionId)}/${encodeURIComponent(wooProductId)}`,
      { headers: { accept: 'application/json' } },
    );
    if (res.ok) {
      const { siteOrigin } = (await res.json()) as { siteOrigin?: unknown };
      if (typeof siteOrigin === 'string' && /^https?:\/\/[^\s;,'"]+$/.test(siteOrigin)) {
        return siteOrigin;
      }
    }
  } catch {
    // API down: the page is not framed at all
  }
  return "'none'";
}

/** docs/04 §9 and M1.12 task 4: security headers on every page (CSP without outside sources). */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const frameAncestors = pathname.startsWith(EMBED_PREFIX)
    ? await embedAncestors(pathname)
    : "'none'";
  const response = NextResponse.next();
  const headers = securityHeaders({
    frameAncestors,
    mediaOrigins: process.env.CSP_MEDIA_ORIGINS ?? 'http://localhost:9000',
    dev: process.env.NODE_ENV !== 'production',
    hsts: process.env.HSTS_ENABLED === 'true',
  });
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

// Pages only: the /v1 rewrite carries the API's own headers, static assets need none.
export const config = {
  matcher: ['/((?!v1/|_next/static|_next/image|fonts/|favicon.ico|robots.txt|sitemap.xml).*)'],
};
