/**
 * M3.5: TypeScript SDK of the Stylist platform API (/v2).
 *
 * No runtime dependency: it uses the platform's `fetch` and only the *types* of
 * `@stylist/contracts`, so the request and response shapes are the very ones the server validates
 * with. The server checks every request again; this client never trusts itself for that.
 */
import type { ApiUsage, RequestOf, ResponseOf, platformApiEndpoints } from '@stylist/contracts';

type Eps = typeof platformApiEndpoints;
type Req<K extends keyof Eps> = RequestOf<Eps[K]>;
type Res<K extends keyof Eps> = ResponseOf<Eps[K]>;

/** Paths of the /v2 endpoints; a contracts test keeps them equal to `platformApiEndpoints`. */
export const SDK_ROUTES = {
  me: ['GET', '/v2/me'],
  studioCreate: ['POST', '/v2/studio/jobs'],
  job: ['GET', '/v2/jobs/:jobId'],
  tryonPhoto: ['POST', '/v2/tryon/photos'],
  tryonPhotoCheck: ['POST', '/v2/tryon/photos/:photoId/check'],
  tryonPhotoDelete: ['POST', '/v2/tryon/photos/:photoId/delete'],
  tryonCreate: ['POST', '/v2/tryon/jobs'],
  tryonJob: ['POST', '/v2/tryon/jobs/:jobId'],
  size: ['POST', '/v2/size/advice'],
  search: ['GET', '/v2/search'],
  stylist: ['POST', '/v2/stylist'],
  usage: ['GET', '/v2/usage'],
} as const satisfies Record<keyof Eps, readonly ['GET' | 'POST', string]>;

/** An error answer of the API: `code` is the fixed domain code (e.g. CREDITS_INSUFFICIENT). */
export class StylistApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'StylistApiError';
  }
}

export interface StylistClientOptions {
  /** `sk_live_…` or `sk_test_…` (sandbox: fixed answers, no AI job, no credits). */
  apiKey: string;
  /** e.g. https://api.example.ir (no trailing slash needed). */
  baseUrl: string;
  fetch?: typeof fetch;
  /** Used when a create call is given no idempotency key. */
  newIdempotencyKey?: () => string;
}

const TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'NEEDS_REVIEW', 'EXPIRED', 'CANCELLED']);

export class StylistClient {
  private readonly doFetch: typeof fetch;
  private readonly baseUrl: string;
  private readonly newKey: () => string;

  constructor(private readonly options: StylistClientOptions) {
    if (!/^sk_(live|test)_/.test(options.apiKey)) throw new Error('Invalid Stylist API key');
    this.doFetch = options.fetch ?? fetch;
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.newKey = options.newIdempotencyKey ?? (() => globalThis.crypto.randomUUID());
  }

  /** true for a sandbox key. */
  get sandbox(): boolean {
    return this.options.apiKey.startsWith('sk_test_');
  }

  private async request<K extends keyof Eps>(
    name: K,
    opts: {
      params?: Record<string, string>;
      query?: Record<string, string | undefined>;
      body?: unknown;
      idempotencyKey?: string;
    } = {},
  ): Promise<Res<K>> {
    const [method, template] = SDK_ROUTES[name];
    const path = template.replace(/:(\w+)/g, (_, p: string) => {
      const v = opts.params?.[p];
      if (v === undefined) throw new Error(`Missing path parameter: ${p}`);
      return encodeURIComponent(v);
    });
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) query.set(k, v);
    const qs = query.toString();
    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: `Bearer ${this.options.apiKey}`,
    };
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;
    const res = await this.doFetch(`${this.baseUrl}${path}${qs ? `?${qs}` : ''}`, {
      method,
      headers,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await res.text();
    const json: unknown = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      const err = (
        json as { error?: { code?: string; message?: string; requestId?: string } } | undefined
      )?.error;
      throw new StylistApiError(
        err?.code ?? 'INTERNAL_ERROR',
        err?.message ?? res.statusText,
        res.status,
        err?.requestId,
      );
    }
    return json as Res<K>;
  }

  me(): Promise<Res<'me'>> {
    return this.request('me');
  }

  /** Credits are reserved now, charged only on delivery and released on failure. */
  createStudioJob(
    body: Req<'studioCreate'>,
    idempotencyKey?: string,
  ): Promise<Res<'studioCreate'>> {
    return this.request('studioCreate', { body, idempotencyKey: idempotencyKey ?? this.newKey() });
  }

  job(jobId: string): Promise<Res<'job'>> {
    return this.request('job', { params: { jobId } });
  }

  /**
   * Step 1 of a try-on: a short-lived upload URL for the end user's photo. `consent: true` means
   * the end user accepted the try-on consent text on your site (an adult, their own photo).
   */
  tryonPhotoUpload(body: Req<'tryonPhoto'>): Promise<Res<'tryonPhoto'>> {
    return this.request('tryonPhoto', { body });
  }

  /** Step 2: after the PUT, the photo is checked (APPROVED or REJECTED with a reason). */
  tryonPhotoCheck(photoId: string, endUserRef: string): Promise<Res<'tryonPhotoCheck'>> {
    return this.request('tryonPhotoCheck', { params: { photoId }, body: { endUserRef } });
  }

  /** The end user's «delete my photo»: the photo and every result made with it go at once. */
  tryonPhotoDelete(photoId: string, endUserRef: string): Promise<Res<'tryonPhotoDelete'>> {
    return this.request('tryonPhotoDelete', { params: { photoId }, body: { endUserRef } });
  }

  createTryon(body: Req<'tryonCreate'>, idempotencyKey?: string): Promise<Res<'tryonCreate'>> {
    return this.request('tryonCreate', { body, idempotencyKey: idempotencyKey ?? this.newKey() });
  }

  tryon(jobId: string, endUserRef: string): Promise<Res<'tryonJob'>> {
    return this.request('tryonJob', { params: { jobId }, body: { endUserRef } });
  }

  /** Polls a try-on until it ends (or the timeout passes, then the last view is returned). */
  async waitForTryon(
    jobId: string,
    endUserRef: string,
    { intervalMs = 2000, timeoutMs = 120_000 } = {},
  ): Promise<Res<'tryonJob'>> {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const view = await this.tryon(jobId, endUserRef);
      if (TERMINAL.has(view.status) || Date.now() >= until) return view;
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  }

  /** The end user's measurements are used for this answer only; the server stores nothing. */
  sizeAdvice(body: Req<'size'>): Promise<Res<'size'>> {
    return this.request('size', { body });
  }

  search(query: Record<string, string | undefined>): Promise<Res<'search'>> {
    return this.request('search', { query });
  }

  stylist(body: Req<'stylist'>): Promise<Res<'stylist'>> {
    return this.request('stylist', { body });
  }

  /** Calls per product and the rial estimate (BigInt-safe strings) for YYYY-MM-DD dates. */
  usage(from: string, to: string): Promise<ApiUsage> {
    return this.request('usage', { query: { from, to } });
  }
}
