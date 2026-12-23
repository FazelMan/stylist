import { errorEnvelopeSchema } from './common';
import type { Endpoint, RequestOf, ResponseOf } from './endpoint';

/** Error thrown by the typed client; `code` is the domain error code (e.g. OTP_INVALID). */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly requestId?: string,
    /** Error details from the API (e.g. `fields` of a validation error). */
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  /** Base URL; '' means same origin (the web app proxies /v1/* to the API). */
  baseUrl: string;
  getAccessToken?: () => string | null | undefined;
  fetch?: typeof fetch;
}

export interface CallOptions {
  /** Values for `:name` segments of the endpoint path. */
  params?: Record<string, string>;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  /** Sent as is (multipart upload) instead of the JSON body. */
  formData?: FormData;
  /** One file sent as the whole body, with its own content type. */
  file?: Blob;
  /** Gives the request up; the call then throws an AbortError. */
  signal?: AbortSignal;
}

export interface ApiClient {
  call<E extends Endpoint>(
    endpoint: E,
    body?: RequestOf<E>,
    options?: CallOptions,
  ): Promise<ResponseOf<E>>;
}

/** Fills `:name` path segments; throws when one is missing (a programming error). */
export function buildPath(
  path: string,
  params: Record<string, string> = {},
  query?: Record<string, string>,
): string {
  const filled = path.replace(/:(\w+)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`Missing path parameter: ${name}`);
    return encodeURIComponent(value);
  });
  const qs = query ? new URLSearchParams(query).toString() : '';
  return qs ? `${filled}?${qs}` : filled;
}

/** Rial amounts are BigInt after parsing; JSON carries them as digit strings (CLAUDE.md rule 4). */
const bigintAsString = (_key: string, value: unknown): unknown =>
  typeof value === 'bigint' ? value.toString() : value;

/** Typed client: validates the request before sending and the response after receiving. */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? fetch;
  return {
    async call<E extends Endpoint>(
      endpoint: E,
      body?: RequestOf<E>,
      callOptions: CallOptions = {},
    ): Promise<ResponseOf<E>> {
      const parsedBody: unknown = endpoint.request.parse(body);
      const headers: Record<string, string> = {
        accept: 'application/json',
        ...callOptions.headers,
      };
      if (parsedBody !== undefined) headers['content-type'] = 'application/json';
      if (callOptions.file) headers['content-type'] = callOptions.file.type;
      const token = options.getAccessToken?.();
      if (endpoint.auth && token) headers.authorization = `Bearer ${token}`;

      const url = buildPath(endpoint.path, callOptions.params, callOptions.query);
      const payload =
        callOptions.formData ??
        callOptions.file ??
        (parsedBody !== undefined ? JSON.stringify(parsedBody, bigintAsString) : undefined);
      const res = await doFetch(`${options.baseUrl}${url}`, {
        method: endpoint.method,
        headers,
        credentials: 'include',
        ...(payload !== undefined ? { body: payload } : {}),
        ...(callOptions.signal ? { signal: callOptions.signal } : {}),
      });
      const text = await res.text();
      const json: unknown = text ? JSON.parse(text) : undefined;
      if (!res.ok) {
        const envelope = errorEnvelopeSchema.safeParse(json);
        if (envelope.success) {
          const { code, message, requestId, details } = envelope.data.error;
          throw new ApiError(code, message, res.status, requestId, details);
        }
        throw new ApiError('INTERNAL_ERROR', res.statusText, res.status);
      }
      return endpoint.response.parse(json) as ResponseOf<E>;
    },
  };
}
