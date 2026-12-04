import { ApiError, createApiClient } from '@stylist/contracts';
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
