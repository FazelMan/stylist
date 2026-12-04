import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  authEndpoints,
  createApiClient,
  normalizeIranMobile,
  otpVerifyBody,
} from '../src/index';

describe('normalizeIranMobile', () => {
  it.each([
    ['09123456789', '+989123456789'],
    ['9123456789', '+989123456789'],
    ['+989123456789', '+989123456789'],
    ['00989123456789', '+989123456789'],
    ['۰۹۱۲ ۳۴۵ ۶۷۸۹', '+989123456789'],
    ['٠٩١٢-٣٤٥-٦٧٨٩', '+989123456789'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeIranMobile(input)).toBe(expected);
  });

  it.each(['02112345678', '0912345678', '+14155550100', 'abc', ''])('rejects %s', (input) => {
    expect(normalizeIranMobile(input)).toBeNull();
  });
});

describe('otpVerifyBody', () => {
  it('accepts a 6-digit code written with Persian digits', () => {
    expect(otpVerifyBody.parse({ phone: '09123456789', code: '۱۲۳۴۵۶' }).code).toBe('123456');
  });
  it('rejects codes that are not 6 digits', () => {
    expect(otpVerifyBody.safeParse({ phone: '09123456789', code: '12345' }).success).toBe(false);
  });
});

describe('createApiClient', () => {
  it('sends the bearer token on auth endpoints and validates the response', async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ id: 'u1', phone: '+989123456789', name: null, platformRole: 'USER' }),
        ),
      ),
    );
    const client = createApiClient({ baseUrl: '', getAccessToken: () => 'tok', fetch: fetchMock });
    const me = await client.call(authEndpoints.me);
    expect(me.id).toBe('u1');
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.headers).toMatchObject({ authorization: 'Bearer tok' });
  });

  it('turns an error envelope into ApiError with the domain code', async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ error: { code: 'OTP_INVALID', message: 'کد واردشده درست نیست.' } }),
          {
            status: 400,
          },
        ),
      ),
    );
    const client = createApiClient({ baseUrl: '', fetch: fetchMock });
    await expect(
      client.call(authEndpoints.otpVerify, { phone: '09123456789', code: '123456' }),
    ).rejects.toMatchObject(new ApiError('OTP_INVALID', 'کد واردشده درست نیست.', 400));
  });
});
