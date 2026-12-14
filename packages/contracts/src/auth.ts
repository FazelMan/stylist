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
/** ADR 0049: staff (SUPPORT, SUPER_ADMIN) password login; buyers and sellers log in with OTP. */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 200;
export const passwordLoginBody = z.object({
  phone: phoneSchema,
  password: z
    .string()
    .min(1, 'PASSWORD_LOGIN_INVALID')
    .max(PASSWORD_MAX_LENGTH, 'PASSWORD_LOGIN_INVALID'),
});
export const meResponse = z.object({
  id: z.string(),
  phone: z.string(),
  name: z.string().nullable(),
  platformRole: platformRoleSchema,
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
} as const;

/** Name of the HttpOnly refresh-token cookie, scoped to /v1/auth. */
export const REFRESH_COOKIE = 'stylist_refresh';
export const REFRESH_COOKIE_PATH = '/v1/auth';
