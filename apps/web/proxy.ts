import { classifyHost, storefrontRewritePath } from '@stylist/contracts';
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

const EMBED_V2_PREFIX = '/embed/';
const ORIGIN_RE = /^https?:\/\/[^\s;,'"]+$/;

/** M2.7 widget v2: the embed pages may be framed only by the shop's registered sites. */
async function embedV2Ancestors(pathname: string): Promise<string> {
  const [, , , key = '', ref = ''] = pathname.split('/');
  try {
    const res = await fetch(
      `${apiUrl}/v1/public/widget/v2/target?key=${encodeURIComponent(decodeURIComponent(key))}&ref=${encodeURIComponent(decodeURIComponent(ref))}`,
      { headers: { accept: 'application/json' } },
    );
    if (res.ok) {
      const { origins } = (await res.json()) as { origins?: unknown };
      const ok = Array.isArray(origins)
        ? origins.filter((o): o is string => typeof o === 'string' && ORIGIN_RE.test(o))
        : [];
      if (ok.length > 0) return ok.join(' ');
    }
  } catch {
    // API down or a malformed path: the page is not framed at all
  }
  return "'none'";
}

const HOST_TTL_MS = 60_000;
const hostCache = new Map<string, { slug: string | null; until: number }>();

/**
 * M2.6 (ADR 0025): the shop a request's host serves. A subdomain of STOREFRONT_ROOT_DOMAIN names
 * the shop itself (an unknown slug ends on the storefront's 404); any other host is looked up as
 * a verified custom domain, cached for a minute.
 */
async function shopForHost(host: string): Promise<string | null> {
  const kind = classifyHost(host, process.env.STOREFRONT_ROOT_DOMAIN);
  if (kind.kind === 'platform') return null;
  if (kind.kind === 'subdomain') return kind.slug;
  const cached = hostCache.get(kind.hostname);
  if (cached && cached.until > Date.now()) return cached.slug;
  let slug: string | null = null;
  try {
    const res = await fetch(
      `${apiUrl}/v1/public/domains?domain=${encodeURIComponent(kind.hostname)}`,
      { headers: { accept: 'application/json' } },
    );
    if (res.ok) {
      const body = (await res.json()) as { slug?: unknown };
      if (typeof body.slug === 'string') slug = body.slug;
    }
  } catch {
    // API down: serve the platform pages
  }
  if (hostCache.size > 1000) hostCache.clear();
  hostCache.set(kind.hostname, { slug, until: Date.now() + HOST_TTL_MS });
  return slug;
}

/** docs/04 §9 and M1.12 task 4: security headers on every page (CSP without outside sources). */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const frameAncestors = pathname.startsWith(EMBED_PREFIX)
    ? await embedAncestors(pathname)
    : pathname.startsWith(EMBED_V2_PREFIX)
      ? await embedV2Ancestors(pathname)
      : "'none'";
  const slug = await shopForHost(request.headers.get('host') ?? '');
  const target = slug ? storefrontRewritePath(pathname, slug) : null;
  const response = target
    ? NextResponse.rewrite(new URL(`${target}${request.nextUrl.search}`, request.url))
    : NextResponse.next();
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
