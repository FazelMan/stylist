import { type NextRequest, NextResponse } from 'next/server';

const apiUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/**
 * docs/04 §6 and §9: the try-on widget page may be framed only by the seller's registered site
 * (M1.9, Q206). Every other use of the page in a frame is refused by the browser.
 */
export async function proxy(request: NextRequest) {
  const [, , , connectionId = '', wooProductId = ''] = request.nextUrl.pathname.split('/');
  let ancestors = "'none'";
  try {
    const res = await fetch(
      `${apiUrl}/v1/public/widget/tryon/${encodeURIComponent(connectionId)}/${encodeURIComponent(wooProductId)}`,
      { headers: { accept: 'application/json' } },
    );
    if (res.ok) {
      const { siteOrigin } = (await res.json()) as { siteOrigin?: unknown };
      if (typeof siteOrigin === 'string' && /^https?:\/\/[^\s;,'"]+$/.test(siteOrigin)) {
        ancestors = siteOrigin;
      }
    }
  } catch {
    // API down: the page is not framed at all
  }
  const response = NextResponse.next();
  response.headers.set('Content-Security-Policy', `frame-ancestors ${ancestors}`);
  return response;
}

export const config = { matcher: '/tryon/embed/:path*' };
