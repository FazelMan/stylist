import { getSitemap, productPath, siteUrl } from '../../../../lib/storefront';

/**
 * Next treats a `sitemap.xml` folder as a static metadata route and prerenders it at build time
 * with a "-" placeholder slug, which needs a running API. Rendering on request avoids that; the
 * API response stays cached by the fetch in lib/storefront (`next.revalidate`, Decision Q81) and
 * the response by the Cache-Control header below (one hour).
 */
export const dynamic = 'force-dynamic';

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Task 3: one sitemap per shop (Decision Q82 for the absolute URLs). */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ shopSlug: string }> },
): Promise<Response> {
  const { shopSlug } = await params;
  const data = await getSitemap(shopSlug);
  if (!data) return new Response('Not found', { status: 404 });
  const urls = [
    `<url><loc>${escape(siteUrl(`/s/${shopSlug.toLowerCase()}`))}</loc></url>`,
    ...data.products.map(
      (p) =>
        `<url><loc>${escape(siteUrl(productPath(shopSlug.toLowerCase(), p.id)))}</loc><lastmod>${p.updatedAt}</lastmod></url>`,
    ),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
  return new Response(xml, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
}
