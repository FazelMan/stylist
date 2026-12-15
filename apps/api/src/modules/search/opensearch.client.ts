import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';

const TIMEOUT_MS = 5000;

/** Fields of an OpenSearch error body we read (never logged with the request body). */
const errorBody = z.object({ error: z.object({ type: z.string() }).loose() }).loose();

export class OpenSearchError extends Error {
  constructor(
    readonly status: number,
    readonly type: string,
  ) {
    super(`opensearch ${String(status)} ${type}`);
  }
}

/**
 * Minimal OpenSearch HTTP client (ADR 0020 §3): Node's fetch, JSON in and out, every response
 * parsed with the caller's Zod schema. An isolated test without a search container must never use the local catalog.
 */
@Injectable()
export class OpenSearchClient {
  private readonly base: string | null;
  private readonly auth: string | null;
  readonly prefix: string;

  constructor(@Inject(ENV) env: Env) {
    const url = env.OPENSEARCH_URL ?? (env.NODE_ENV === 'test' ? null : 'http://localhost:9200');
    this.base = url ? url.replace(/\/+$/, '') : null;
    this.auth =
      env.OPENSEARCH_USER && env.OPENSEARCH_PASSWORD
        ? `Basic ${Buffer.from(`${env.OPENSEARCH_USER}:${env.OPENSEARCH_PASSWORD}`).toString('base64')}`
        : null;
    this.prefix = env.OPENSEARCH_INDEX_PREFIX;
  }

  get enabled(): boolean {
    return this.base !== null;
  }

  /** The alias every query and write goes through (`stylist-products`). */
  get alias(): string {
    return `${this.prefix}-products`;
  }

  async request<S extends z.ZodType>(
    method: 'GET' | 'PUT' | 'POST' | 'DELETE' | 'HEAD',
    path: string,
    schema: S,
    body?: unknown,
    opts: { ndjson?: boolean; allow404?: boolean } = {},
  ): Promise<z.output<S> | null> {
    if (!this.base) throw new DomainError('SEARCH_UNAVAILABLE');
    const headers: Record<string, string> = {
      'content-type': opts.ndjson ? 'application/x-ndjson' : 'application/json',
    };
    if (this.auth) headers.authorization = this.auth;
    let res: Response;
    try {
      res = await fetch(`${this.base}${path}`, {
        method,
        headers,
        body:
          body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new OpenSearchError(0, 'unreachable');
    }
    if (res.status === 404 && opts.allow404) return null;
    const text = method === 'HEAD' ? '' : await res.text();
    if (!res.ok) {
      let type = 'http_error';
      try {
        const parsed = errorBody.safeParse(JSON.parse(text));
        if (parsed.success) type = parsed.data.error.type;
      } catch {
        // not JSON
      }
      throw new OpenSearchError(res.status, type);
    }
    return schema.parse(text === '' ? {} : JSON.parse(text));
  }
}
