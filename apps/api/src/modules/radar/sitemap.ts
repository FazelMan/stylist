/** A sitemap or sitemap index (sitemaps.org 0.9), read with plain patterns: no entities, no DTD. */
export interface SitemapEntry {
  loc: string;
  lastmod: string | null;
}

export interface Sitemap {
  kind: 'index' | 'urlset';
  entries: SitemapEntry[];
}

const XML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
};

function text(raw: string): string {
  return raw
    .replace(/^\s*<!\[CDATA\[/, '')
    .replace(/\]\]>\s*$/, '')
    .replace(/&(?:amp|lt|gt|quot|apos);/g, (e) => XML_ENTITIES[e] ?? e)
    .trim();
}

export function parseSitemap(xml: string): Sitemap | null {
  const kind = /<sitemapindex[\s>]/i.test(xml)
    ? 'index'
    : /<urlset[\s>]/i.test(xml)
      ? 'urlset'
      : null;
  if (!kind) return null;
  const tag = kind === 'index' ? 'sitemap' : 'url';
  const entries: SitemapEntry[] = [];
  const block = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi');
  for (const m of xml.matchAll(block)) {
    const body = m[1] ?? '';
    const loc = /<loc>([\s\S]*?)<\/loc>/i.exec(body);
    if (!loc) continue;
    const lastmod = /<lastmod>([\s\S]*?)<\/lastmod>/i.exec(body);
    entries.push({ loc: text(loc[1] ?? ''), lastmod: lastmod ? text(lastmod[1] ?? '') : null });
  }
  return { kind, entries };
}

/** Newest first by lastmod (entries without one last, in sitemap order). */
export function newestFirst(entries: readonly SitemapEntry[]): SitemapEntry[] {
  const time = (e: SitemapEntry) => {
    const t = e.lastmod ? Date.parse(e.lastmod.replace(/\//g, '-')) : NaN;
    return Number.isNaN(t) ? -Infinity : t;
  };
  return entries
    .map((e, i) => ({ e, i, t: time(e) }))
    .sort((a, b) => b.t - a.t || a.i - b.i)
    .map((x) => x.e);
}
