/**
 * robots.txt as RFC 9309 reads it (ADR 0047): the group naming our product token, else `*`; the
 * longest matching rule wins and `Allow` wins a tie; `*` and a final `$` in a path pattern.
 * `Crawl-delay` (not in the RFC, but sites use it) and `Sitemap` lines are read too.
 */
export const RADAR_AGENT = 'StylistRadar';
export const RADAR_USER_AGENT = `${RADAR_AGENT}/1.0`;

interface Rule {
  allow: boolean;
  pattern: string;
  re: RegExp;
}

interface Group {
  agents: string[];
  rules: Rule[];
  crawlDelayS: number | null;
}

export interface Robots {
  /** `pathAndQuery` starts with «/». */
  allowed(pathAndQuery: string): boolean;
  crawlDelayS: number | null;
  sitemaps: string[];
}

function compile(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

/** Percent-encodes what a browser would, so «/product/کت» and «/product/%DA%A9%D8%AA» match. */
function canonicalPath(p: string): string {
  try {
    return encodeURI(decodeURI(p));
  } catch {
    return p;
  }
}

export function parseRobots(text: string): Robots {
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = (m[1] ?? '').toLowerCase();
    const value = (m[2] ?? '').trim();
    if (key === 'sitemap') {
      if (value) sitemaps.push(value);
      continue;
    }
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [], crawlDelayS: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === 'allow' || key === 'disallow') {
      // An empty Disallow allows everything; a pattern must start with «/» or «*».
      if (!value || !/^[/*]/.test(value)) continue;
      const pattern = canonicalPath(value);
      current.rules.push({ allow: key === 'allow', pattern, re: compile(pattern) });
    } else if (key === 'crawl-delay') {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) current.crawlDelayS = n;
    }
  }
  const token = RADAR_AGENT.toLowerCase();
  const own = groups.filter((g) => g.agents.some((a) => a !== '*' && token.startsWith(a)));
  const chosen = own.length > 0 ? own : groups.filter((g) => g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules);
  const delays = chosen.flatMap((g) => (g.crawlDelayS === null ? [] : [g.crawlDelayS]));
  return {
    sitemaps,
    crawlDelayS: delays.length > 0 ? Math.max(...delays) : null,
    allowed(pathAndQuery: string): boolean {
      const path = canonicalPath(pathAndQuery);
      let best: Rule | null = null;
      for (const r of rules) {
        if (!r.re.test(path)) continue;
        if (
          !best ||
          r.pattern.length > best.pattern.length ||
          (r.pattern.length === best.pattern.length && r.allow)
        ) {
          best = r;
        }
      }
      return best ? best.allow : true;
    },
  };
}

/** robots.txt answered 4xx: everything is allowed (RFC 9309 §2.3.1.3). */
export const ALLOW_ALL: Robots = { allowed: () => true, crawlDelayS: null, sitemaps: [] };
