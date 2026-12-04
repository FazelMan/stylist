import { errorEnvelopeSchema } from './common';
import type { Endpoint, RequestOf, ResponseOf } from './endpoint';

/** Error thrown by the typed client; `code` is the domain error code (e.g. OTP_INVALID). */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly requestId?: string,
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

export interface ApiClient {
  call<E extends Endpoint>(endpoint: E, body?: RequestOf<E>): Promise<ResponseOf<E>>;
}

/** Typed client: validates the request before sending and the response after receiving. */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? fetch;
  return {
    async call<E extends Endpoint>(endpoint: E, body?: RequestOf<E>): Promise<ResponseOf<E>> {
      const parsedBody: unknown = endpoint.request.parse(body);
      const headers: Record<string, string> = { accept: 'application/json' };
      if (parsedBody !== undefined) headers['content-type'] = 'application/json';
      const token = options.getAccessToken?.();
      if (endpoint.auth && token) headers.authorization = `Bearer ${token}`;

      const res = await doFetch(`${options.baseUrl}${endpoint.path}`, {
        method: endpoint.method,
        headers,
        credentials: 'include',
        ...(parsedBody !== undefined ? { body: JSON.stringify(parsedBody) } : {}),
      });
      const text = await res.text();
      const json: unknown = text ? JSON.parse(text) : undefined;
      if (!res.ok) {
        const envelope = errorEnvelopeSchema.safeParse(json);
        if (envelope.success) {
          const { code, message, requestId } = envelope.data.error;
          throw new ApiError(code, message, res.status, requestId);
        }
        throw new ApiError('INTERNAL_ERROR', res.statusText, res.status);
      }
      return endpoint.response.parse(json) as ResponseOf<E>;
    },
  };
}
