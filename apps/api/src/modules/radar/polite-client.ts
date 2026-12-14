import type { RadarErrorCode } from '@stylist/contracts';
import { SafeFetchError, type SafeResponse, safeFetch } from '../../common/safe-fetch';
import { RADAR_USER_AGENT } from './robots';

/** One GET, no redirect followed (./polite-client follows the allowed ones itself). */
export type RadarTransport = (
  url: string,
  opts: { maxBytes: number; timeoutMs: number },
) => Promise<SafeResponse>;

export const RADAR_TRANSPORT = Symbol('RADAR_TRANSPORT');

/** The real transport: safeFetch (SSRF rules of docs/04), our User-Agent, no cookie, no login. */
export function safeTransport(allowPrivate: boolean): RadarTransport {
  return (url, opts) =>
    safeFetch(url, {
      allowPrivate,
      timeoutMs: opts.timeoutMs,
      maxBytes: opts.maxBytes,
      headers: {
        'user-agent': RADAR_USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.5',
        'accept-language': 'fa-IR,fa;q=0.9',
      },
    });
}

export class RadarFetchError extends Error {
  constructor(readonly code: RadarErrorCode) {
    super(code);
  }
}

export interface Page {
  status: number;
  url: string;
  body: string;
  contentType: string;
}

export interface PoliteOptions {
  /** Pause between two requests to the site (ADR 0047: 1.5 s, more if Crawl-delay asks). */
  delayMs: number;
  timeoutMs: number;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

const MAX_REDIRECTS = 3;

/** «www.celebon.ir» and «celebon.ir» are the same shop; nothing else is. */
export function siteHosts(domain: string): Set<string> {
  const bare = domain.replace(/^www\./, '').toLowerCase();
  return new Set([bare, `www.${bare}`]);
}

/**
 * Requests to one shop, one at a time and `delayMs` apart, redirects followed only inside the
 * shop's own hosts. Counts every request it sends.
 */
export class PoliteClient {
  requests = 0;
  private last = -Infinity;

  constructor(
    private readonly transport: RadarTransport,
    private readonly hosts: Set<string>,
    private opts: PoliteOptions,
  ) {}

  /** Crawl-delay of robots.txt, capped at 30 s; never below our own pause. */
  slowDown(seconds: number | null): void {
    if (seconds === null) return;
    this.opts = {
      ...this.opts,
      delayMs: Math.max(this.opts.delayMs, Math.min(seconds, 30) * 1000),
    };
  }

  onSite(url: string): boolean {
    try {
      return this.hosts.has(new URL(url).hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  async get(url: string, maxBytes: number): Promise<Page> {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!this.onSite(current)) throw new RadarFetchError('REDIRECT_OFFSITE');
      const wait = this.last + this.opts.delayMs - this.opts.now();
      if (wait > 0) await this.opts.sleep(wait);
      this.last = this.opts.now();
      this.requests++;
      let res: SafeResponse;
      try {
        res = await this.transport(current, { maxBytes, timeoutMs: this.opts.timeoutMs });
      } catch (err) {
        throw new RadarFetchError(err instanceof SafeFetchError ? err.code : 'NETWORK');
      } finally {
        this.last = this.opts.now();
      }
      if (res.status >= 300 && res.status < 400 && res.headers.location) {
        current = new URL(res.headers.location, current).toString();
        continue;
      }
      return {
        status: res.status,
        url: current,
        body: res.body.toString('utf8'),
        contentType: res.headers['content-type'] ?? '',
      };
    }
    throw new RadarFetchError('HTTP_ERROR');
  }
}
