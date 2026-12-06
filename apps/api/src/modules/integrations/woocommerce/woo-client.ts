import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { z } from 'zod';
import {
  type WooCategory,
  type WooProduct,
  type WooVariation,
  wooCategorySchema,
  wooProductSchema,
  wooSettingSchema,
  wooVariationSchema,
} from './woo-schemas';

/** A failed call to the shop site; `code` is safe to store and show (no URL, no key). */
export class WooHttpError extends Error {
  constructor(
    readonly code: string,
    readonly status: number | null,
  ) {
    super(code);
  }
}

export interface WooClientOptions {
  timeoutMs: number;
  retries: number;
  /** Development and tests only: http:// sites and private addresses. */
  allowHttp: boolean;
  /** First retry delay; doubles each time, capped at 30 s (tests use a few ms). */
  backoffMs?: number;
  maxImageBytes?: number;
}

const PER_PAGE = 100;

function privateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return true;
    if (v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80')) return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    return mapped ? privateAddress(mapped[1] ?? '') : false;
  }
  const [a = 0, b = 0] = ip.split('.').map(Number);
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

/**
 * Checks a shop site URL: https (http only when allowed), no credentials, and a host that does
 * not resolve to a private or loopback address (SSRF, docs/04). Returns the normalized origin
 * and base path.
 */
export async function checkSiteUrl(raw: string, allowHttp: boolean): Promise<string> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new WooHttpError('WOO_SITE_INVALID', null);
  }
  const okProtocol = url.protocol === 'https:' || (allowHttp && url.protocol === 'http:');
  if (!okProtocol || url.username || url.password || url.search || url.hash) {
    throw new WooHttpError('WOO_SITE_INVALID', null);
  }
  if (!allowHttp) {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = isIP(host)
      ? [host]
      : (await lookup(host, { all: true })).map((a) => a.address);
    if (addresses.length === 0 || addresses.some(privateAddress)) {
      throw new WooHttpError('WOO_SITE_INVALID', null);
    }
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/**
 * WooCommerce REST v3 of one shop (Basic auth with its API keys over https). Retries 429 and 5xx
 * with backoff, honouring Retry-After; never follows a redirect (it could lead off the site).
 */
export class WooClient {
  constructor(
    private readonly site: string,
    private readonly key: string,
    private readonly secret: string,
    private readonly opts: WooClientOptions,
  ) {}

  private url(path: string, query: Record<string, string> = {}): URL {
    const url = new URL(`${this.site}/wp-json/${path}`);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    return url;
  }

  private async request(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    init: { query?: Record<string, string>; body?: unknown } = {},
  ): Promise<{ status: number; headers: Headers; json: unknown }> {
    const auth = Buffer.from(`${this.key}:${this.secret}`).toString('base64');
    let delay = this.opts.backoffMs ?? 1000;
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(this.url(path, init.query), {
          method,
          redirect: 'manual',
          signal: AbortSignal.timeout(this.opts.timeoutMs),
          headers: {
            authorization: `Basic ${auth}`,
            accept: 'application/json',
            ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
        });
      } catch {
        if (attempt < this.opts.retries) {
          await sleep(delay);
          delay = Math.min(delay * 2, 30_000);
          continue;
        }
        throw new WooHttpError('WOO_UNREACHABLE', null);
      }
      if ((res.status === 429 || res.status >= 500) && attempt < this.opts.retries) {
        const after = Number(res.headers.get('retry-after'));
        await res.body?.cancel();
        await sleep(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 60_000) : delay);
        delay = Math.min(delay * 2, 30_000);
        continue;
      }
      const text = await res.text();
      if (res.status >= 300) {
        const code =
          res.status === 401 || res.status === 403
            ? 'WOO_AUTH_FAILED'
            : res.status === 404
              ? 'WOO_NOT_FOUND'
              : res.status === 429
                ? 'WOO_RATE_LIMITED'
                : res.status >= 300 && res.status < 400
                  ? 'WOO_REDIRECTED'
                  : 'WOO_HTTP_ERROR';
        throw new WooHttpError(code, res.status);
      }
      try {
        return {
          status: res.status,
          headers: res.headers,
          json: text ? (JSON.parse(text) as unknown) : null,
        };
      } catch {
        throw new WooHttpError('WOO_BAD_RESPONSE', res.status);
      }
    }
  }

  private parse<T>(schema: z.ZodType<T>, json: unknown): T {
    const r = schema.safeParse(json);
    if (!r.success) throw new WooHttpError('WOO_BAD_RESPONSE', null);
    return r.data;
  }

  async productsPage(page: number): Promise<{ items: WooProduct[]; totalPages: number }> {
    const res = await this.request('GET', 'wc/v3/products', {
      query: {
        page: String(page),
        per_page: String(PER_PAGE),
        orderby: 'id',
        order: 'asc',
        status: 'any',
      },
    });
    const items = this.parse(wooProductSchema.array(), res.json);
    const total = Number(res.headers.get('x-wp-totalpages') ?? '1');
    return { items, totalPages: Number.isFinite(total) && total > 0 ? total : 1 };
  }

  /** The product, or null when WooCommerce no longer has it. */
  async product(id: string): Promise<WooProduct | null> {
    try {
      const res = await this.request('GET', `wc/v3/products/${encodeURIComponent(id)}`);
      return this.parse(wooProductSchema, res.json);
    } catch (err) {
      if (err instanceof WooHttpError && err.code === 'WOO_NOT_FOUND') return null;
      throw err;
    }
  }

  async variations(productId: string): Promise<WooVariation[]> {
    const out: WooVariation[] = [];
    for (let page = 1; ; page++) {
      const res = await this.request(
        'GET',
        `wc/v3/products/${encodeURIComponent(productId)}/variations`,
        {
          query: { page: String(page), per_page: String(PER_PAGE) },
        },
      );
      out.push(...this.parse(wooVariationSchema.array(), res.json));
      const total = Number(res.headers.get('x-wp-totalpages') ?? '1');
      if (!Number.isFinite(total) || page >= total) return out;
    }
  }

  async categories(): Promise<WooCategory[]> {
    const out: WooCategory[] = [];
    for (let page = 1; ; page++) {
      const res = await this.request('GET', 'wc/v3/products/categories', {
        query: { page: String(page), per_page: String(PER_PAGE) },
      });
      out.push(...this.parse(wooCategorySchema.array(), res.json));
      const total = Number(res.headers.get('x-wp-totalpages') ?? '1');
      if (!Number.isFinite(total) || page >= total) return out;
    }
  }

  /** woocommerce_currency (also the health check: a cheap authenticated call). */
  async currency(): Promise<string> {
    const res = await this.request('GET', 'wc/v3/settings/general/woocommerce_currency');
    const value = this.parse(wooSettingSchema, res.json).value;
    return typeof value === 'string' ? value : '';
  }

  /** Replaces the product's image list (existing images are sent back by id, never dropped). */
  async putImages(
    productId: string,
    images: ({ id: number } | { src: string; name: string; alt: string })[],
  ): Promise<WooProduct> {
    const res = await this.request('PUT', `wc/v3/products/${encodeURIComponent(productId)}`, {
      body: { images },
    });
    return this.parse(wooProductSchema, res.json);
  }

  /** Q193: gives the plugin its connection id and shared secret (server to server). */
  async handshake(body: {
    connectionId: string;
    secret: string;
    platformUrl: string;
    panelUrl: string;
  }): Promise<{ pluginVersion: string | null }> {
    const res = await this.request('POST', 'wc-fashion-ai/v1/handshake', { body });
    const v = (res.json as { pluginVersion?: unknown } | null)?.pluginVersion;
    return { pluginVersion: typeof v === 'string' ? v.slice(0, 20) : null };
  }

  /**
   * An image of the shop (product photo, attachment): same host as the site only, no redirect,
   * at most maxImageBytes. Null when it cannot be read.
   */
  async image(src: string): Promise<Buffer | null> {
    let url: URL;
    try {
      url = new URL(src);
    } catch {
      return null;
    }
    const site = new URL(this.site);
    if (
      url.host !== site.host ||
      (url.protocol !== 'https:' && !(this.opts.allowHttp && url.protocol === 'http:'))
    ) {
      return null;
    }
    const max = this.opts.maxImageBytes ?? 15 * 1024 * 1024;
    try {
      const res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(this.opts.timeoutMs),
      });
      if (res.status !== 200 || !res.body) {
        await res.body?.cancel();
        return null;
      }
      const declared = Number(res.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > max) {
        await res.body.cancel();
        return null;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of res.body) {
        size += (chunk as Uint8Array).length;
        if (size > max) return null;
        chunks.push(Buffer.from(chunk as Uint8Array));
      }
      return Buffer.concat(chunks);
    } catch {
      return null;
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
