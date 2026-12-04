import { ApiError, authEndpoints, createApiClient } from '@stylist/contracts';
import { errorMessage } from '@stylist/i18n';

// The access token lives only in memory; the refresh token is an HttpOnly cookie (docs/04 §1).
let accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export const api = createApiClient({ baseUrl: '', getAccessToken: () => accessToken });

/** Persian message for any thrown error (API errors carry their own Persian message). */
export function messageOf(err: unknown): string {
  if (err instanceof ApiError) return err.message || errorMessage(err.code);
  return errorMessage('VALIDATION_FAILED');
}

let refreshing: Promise<string> | null = null;

/**
 * Gets a fresh access token from the refresh cookie. Concurrent callers (React StrictMode runs
 * effects twice in development) share one request, so the refresh token is rotated only once.
 */
export function refreshSession(): Promise<string> {
  refreshing ??= api
    .call(authEndpoints.refresh)
    .then(({ accessToken: token }) => {
      setAccessToken(token);
      return token;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}
