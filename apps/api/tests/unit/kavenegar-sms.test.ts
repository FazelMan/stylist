// ADR 0054: the Kavenegar SMS provider against a fake fetch (no request leaves the test).
import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import {
  KavenegarSmsProvider,
  receptorOf,
} from '../../src/modules/auth/sms/kavenegar-sms.provider';
import { testEnv } from '../helpers/env';

const KEY = 'TEST-KEY-123';
const env = (extra: Record<string, string> = {}) =>
  testEnv({
    SMS_PROVIDER: 'kavenegar',
    KAVENEGAR_API_KEY: KEY,
    KAVENEGAR_OTP_TEMPLATE: 'stylist-login',
    ...extra,
  });

function make(reply: () => Promise<Response>, extra: Record<string, string> = {}) {
  const sms = new KavenegarSmsProvider(env(extra));
  const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() => reply());
  sms.fetcher = fetcher as unknown as typeof fetch;
  return { sms, fetcher };
}
const ok = () =>
  Promise.resolve(
    new Response(JSON.stringify({ return: { status: 200, message: 'تایید شد' }, entries: [] })),
  );

describe('KavenegarSmsProvider', () => {
  it('sends the code through the Verify Lookup template to the 09… number', async () => {
    const { sms, fetcher } = make(ok);
    await sms.sendOtp('+989121234567', '123456');
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe(`https://api.kavenegar.com/v1/${KEY}/verify/lookup.json`);
    expect(init?.method).toBe('POST');
    const form = new URLSearchParams(init?.body as string);
    expect(Object.fromEntries(form)).toEqual({
      receptor: '09121234567',
      token: '123456',
      template: 'stylist-login',
    });
  });

  it('a refusal or a network error is SMS_UNAVAILABLE', async () => {
    const refused = make(() =>
      Promise.resolve(
        new Response(JSON.stringify({ return: { status: 411, message: 'receptor' } }), {
          status: 400,
        }),
      ),
    );
    await expect(refused.sms.sendOtp('+989121234567', '123456')).rejects.toMatchObject({
      code: 'SMS_UNAVAILABLE',
    });
    const down = make(() => Promise.reject(new TypeError(`fetch failed ${KEY}`)));
    const err: unknown = await down.sms.sendOtp('+989121234567', '1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DomainError);
    // The key never reaches the error the caller sees.
    expect((err as Error).message).not.toContain(KEY);
  });

  it('a notice needs a sender line; without one it is skipped', async () => {
    const none = make(ok);
    await none.sms.sendNotice('+989121234567', 'سفارش رسید');
    expect(none.fetcher).not.toHaveBeenCalled();
    const line = make(ok, { KAVENEGAR_SENDER: '10008663' });
    await line.sms.sendNotice('+989121234567', 'سفارش رسید');
    const [url, init] = line.fetcher.mock.calls[0] ?? [];
    expect(url).toBe(`https://api.kavenegar.com/v1/${KEY}/sms/send.json`);
    expect(new URLSearchParams(init?.body as string).get('sender')).toBe('10008663');
  });

  it('receptor form and the configuration check', () => {
    expect(receptorOf('+989121234567')).toBe('09121234567');
    expect(() => env({ KAVENEGAR_API_KEY: '' })).toThrow(/KAVENEGAR/);
  });
});
