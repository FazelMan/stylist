import {
  ApiError,
  type CallOptions,
  type Endpoint,
  type RequestOf,
  type ResponseOf,
  type AdminImpersonateResponse,
  authEndpoints,
  createApiClient,
} from '@stylist/contracts';
import { errorMessage } from '@stylist/i18n';
import { clearOffline } from './offline';

// The access token lives only in memory; the refresh token is an HttpOnly cookie (docs/04 §1).
let accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
  if (typeof window !== 'undefined') setSignedInHint(token !== null);
}

export const api = createApiClient({ baseUrl: '', getAccessToken: () => accessToken });

/** For requests the API client cannot make (the SSE streams are read with fetch, Q91). */
export function currentAccessToken(): string | null {
  return accessToken;
}

// A hint (not a secret) that this browser has signed in, so public pages such as the storefront
// try the refresh cookie only for visitors who have one, instead of a 401 for every visitor.
const SIGNED_IN_HINT = 'stylist.signedIn';

export function hasSignedInHint(): boolean {
  try {
    return window.localStorage.getItem(SIGNED_IN_HINT) === '1';
  } catch {
    return false;
  }
}

function setSignedInHint(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(SIGNED_IN_HINT, '1');
    else {
      window.localStorage.removeItem(SIGNED_IN_HINT);
      clearOffline();
    }
  } catch {
    // Storage blocked: public pages just do not show the wallet.
  }
}

/** Persian message for any thrown error (API errors carry their own Persian message). */
export function messageOf(err: unknown): string {
  if (err instanceof ApiError) return err.message || errorMessage(err.code);
  return errorMessage('VALIDATION_FAILED');
}

/**
 * ADR 0081: an admin signed in as a user. The read-only token lives in this tab's sessionStorage
 * (so a reload keeps it, another tab does not see it) and is never refreshed: the admin's own
 * refresh cookie is left alone until the session ends.
 */
export interface ImpersonationState {
  token: string;
  expiresAt: string;
  /** Who the admin is looking as (name or phone), for the banner. */
  label: string;
  /** The console page to return to. */
  returnTo: string;
  shopId: string | null;
}
const IMPERSONATION_KEY = 'stylist.impersonation';
const IMPERSONATION_EVENT = 'stylist:impersonation';

/** The stored state as a string (a stable snapshot for useSyncExternalStore). */
export function impersonationSnapshot(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(IMPERSONATION_KEY);
  } catch {
    return null;
  }
}

export function parseImpersonation(raw: string | null): ImpersonationState | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ImpersonationState;
  } catch {
    return null;
  }
}

export function impersonation(): ImpersonationState | null {
  return parseImpersonation(impersonationSnapshot());
}

/** Subscribe to start and end (the banner listens). */
export function onImpersonationChange(listener: () => void): () => void {
  window.addEventListener(IMPERSONATION_EVENT, listener);
  return () => {
    window.removeEventListener(IMPERSONATION_EVENT, listener);
  };
}

export function startImpersonation(
  res: AdminImpersonateResponse,
  label: string,
  returnTo: string,
): void {
  const state: ImpersonationState = {
    token: res.accessToken,
    expiresAt: res.expiresAt,
    label,
    returnTo,
    shopId: res.shopId,
  };
  window.sessionStorage.setItem(IMPERSONATION_KEY, JSON.stringify(state));
  accessToken = res.accessToken;
  window.dispatchEvent(new Event(IMPERSONATION_EVENT));
}

/**
 * Ends the session on the API (best effort: an expired one is already over), forgets the token
 * and returns the console page to go back to. The next call refreshes the admin's own session.
 */
export async function endImpersonation(): Promise<string> {
  const state = impersonation();
  if (state) {
    accessToken = state.token;
    await api.call(authEndpoints.impersonationEnd).catch(() => undefined);
  }
  try {
    window.sessionStorage.removeItem(IMPERSONATION_KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
  accessToken = null;
  window.dispatchEvent(new Event(IMPERSONATION_EVENT));
  return state?.returnTo ?? '/admin';
}

let refreshing: Promise<string> | null = null;

/**
 * Gets a fresh access token from the refresh cookie. Concurrent callers (React StrictMode runs
 * effects twice in development) share one request, so the refresh token is rotated only once.
 */
export function refreshSession(): Promise<string> {
  const imp = impersonation();
  if (imp) {
    // Never rotate the admin's refresh cookie into the impersonated tab.
    accessToken = imp.token;
    return Promise.resolve(imp.token);
  }
  refreshing ??= api
    .call(authEndpoints.refresh)
    .then(({ accessToken: token }) => {
      setAccessToken(token);
      return token;
    })
    .catch((err: unknown) => {
      if (err instanceof ApiError && err.status === 401) setSignedInHint(false);
      throw err;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** A fresh page load has no access token in memory: get one from the refresh cookie once. */
export async function ensureSession(): Promise<void> {
  if (accessToken === null) await refreshSession();
}

/**
 * Calls an authenticated endpoint; when the 15-minute access token has expired, refreshes it once
 * and retries.
 */
export async function authedCall<E extends Endpoint>(
  endpoint: E,
  body?: RequestOf<E>,
  options?: CallOptions,
): Promise<ResponseOf<E>> {
  await ensureSession();
  try {
    return await api.call(endpoint, body, options);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) throw err;
    await refreshSession();
    return api.call(endpoint, body, options);
  }
}
