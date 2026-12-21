import { z } from 'zod';
import { phoneSchema } from './common';
import { defineEndpoint, emptyResponse, noBody } from './endpoint';

export const platformRoleSchema = z.enum(['USER', 'SUPPORT', 'SUPER_ADMIN']);

export const otpRequestBody = z.object({ phone: phoneSchema });
export const otpVerifyBody = z.object({
  phone: phoneSchema,
  code: z
    .string()
    .trim()
    .transform((v) => v.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))))
    .pipe(z.string().regex(/^\d{6}$/, 'OTP_INVALID')),
});
export const accessTokenResponse = z.object({ accessToken: z.string().min(1) });
/**
 * ADR 0054: every user may log in with OTP or with a fixed password (ADR 0049 was staff only).
 * The password is set or replaced only with a fresh OTP code of the same phone.
 */
export const PASSWORD_MIN_LENGTH = 8;
/** Platform staff (SUPPORT, SUPER_ADMIN) need a longer one. */
export const STAFF_PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 200;
export const passwordLoginBody = z.object({
  phone: phoneSchema,
  password: z
    .string()
    .min(1, 'PASSWORD_LOGIN_INVALID')
    .max(PASSWORD_MAX_LENGTH, 'PASSWORD_LOGIN_INVALID'),
});
export const passwordSetBody = z.object({
  phone: phoneSchema,
  code: otpVerifyBody.shape.code,
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, 'PASSWORD_WEAK')
    .max(PASSWORD_MAX_LENGTH, 'PASSWORD_WEAK'),
});
export type PasswordSetBody = z.infer<typeof passwordSetBody>;
/**
 * ADR 0081: a SUPER_ADMIN signed in as this user (read-only, IMPERSONATION_MINUTES, audited).
 * Present on /v1/me only while the request carries an impersonation token.
 */
export const IMPERSONATION_MINUTES = 30;
export const impersonationInfoSchema = z.object({
  adminId: z.string(),
  adminName: z.string().nullable(),
  /** The shop the session was opened from (null when opened from the user page). */
  shopId: z.string().nullable(),
  expiresAt: z.string(),
});
export type ImpersonationInfo = z.infer<typeof impersonationInfoSchema>;
export const meResponse = z.object({
  id: z.string(),
  phone: z.string(),
  name: z.string().nullable(),
  platformRole: platformRoleSchema,
  impersonation: impersonationInfoSchema.optional(),
});
export type Me = z.infer<typeof meResponse>;

export const authEndpoints = {
  otpRequest: defineEndpoint({
    method: 'POST',
    path: '/v1/auth/otp/request',
    request: otpRequestBody,
    response: emptyResponse, // 204
    auth: false,
  }),
  otpVerify: defineEndpoint({
    method: 'POST',
    path: '/v1/auth/otp/verify',
    request: otpVerifyBody,
    response: accessTokenResponse, // + refresh cookie
    auth: false,
  }),
  passwordLogin: defineEndpoint({
    method: 'POST',
    path: '/v1/auth/password/login',
    request: passwordLoginBody,
    response: accessTokenResponse, // + refresh cookie
    auth: false,
  }),
  /** ADR 0054: sets or replaces the password with an OTP code; logs in and ends other sessions. */
  passwordSet: defineEndpoint({
    method: 'POST',
    path: '/v1/auth/password/set',
    request: passwordSetBody,
    response: accessTokenResponse, // + refresh cookie
    auth: false,
  }),
  refresh: defineEndpoint({
    method: 'POST',
    path: '/v1/auth/refresh',
    request: noBody,
    response: accessTokenResponse, // reads and rotates the refresh cookie
    auth: false,
  }),
  logout: defineEndpoint({
    method: 'POST',
    path: '/v1/auth/logout',
    request: noBody,
    response: emptyResponse, // 204, clears the refresh cookie
    auth: false,
  }),
  me: defineEndpoint({
    method: 'GET',
    path: '/v1/me',
    request: noBody,
    response: meResponse,
    auth: true,
  }),
  /** ADR 0081: ends the impersonation session of the calling token (204). */
  impersonationEnd: defineEndpoint({
    method: 'POST',
    path: '/v1/auth/impersonation/end',
    request: noBody,
    response: emptyResponse,
    auth: true,
  }),
} as const;

/** Name of the HttpOnly refresh-token cookie, scoped to /v1/auth. */
export const REFRESH_COOKIE = 'stylist_refresh';
export const REFRESH_COOKIE_PATH = '/v1/auth';
