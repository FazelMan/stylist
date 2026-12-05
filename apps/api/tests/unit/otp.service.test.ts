import { beforeEach, describe, expect, it } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import { OtpService } from '../../src/modules/auth/otp.service';
import type { SmsProvider } from '../../src/modules/auth/sms/sms-provider';
import { testEnv } from '../helpers/env';
import { MemoryRedis } from '../helpers/memory-redis';

class CapturingSms implements SmsProvider {
  sent: { phone: string; code: string }[] = [];
  sendOtp(phone: string, code: string): Promise<void> {
    this.sent.push({ phone, code });
    return Promise.resolve();
  }
  sendNotice(): Promise<void> {
    return Promise.resolve();
  }
  last(): string {
    const m = this.sent.at(-1);
    if (!m) throw new Error('no sms');
    return m.code;
  }
}

const PHONE = '+989121234567';
const IP = '10.0.0.1';

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof DomainError) return err.code;
    throw err;
  }
  return 'OK';
}

describe('OtpService', () => {
  let redis: MemoryRedis;
  let sms: CapturingSms;
  let otp: OtpService;

  beforeEach(() => {
    redis = new MemoryRedis();
    sms = new CapturingSms();
    otp = new OtpService(testEnv(), redis, sms);
  });

  it('sends a 6-digit code that verifies once', async () => {
    await otp.request(PHONE, IP);
    const code = sms.last();
    expect(code).toMatch(/^\d{6}$/);
    await expect(otp.verify(PHONE, code)).resolves.toBeUndefined();
    expect(await codeOf(otp.verify(PHONE, code))).toBe('OTP_EXPIRED');
  });

  it('never stores the code or the phone in plain text', async () => {
    await otp.request(PHONE, IP);
    const keys = [...(redis as unknown as { data: Map<string, { value: string }> }).data.entries()];
    for (const [key, { value }] of keys) {
      expect(key).not.toContain('9121234567');
      expect(value).not.toBe(sms.last());
    }
  });

  it('expires the code after 120 seconds', async () => {
    await otp.request(PHONE, IP);
    redis.advance(119);
    const code = sms.last();
    expect(await codeOf(otp.verify(PHONE, '000000' === code ? '111111' : '000000'))).toBe(
      'OTP_INVALID',
    );
    redis.advance(1);
    expect(await codeOf(otp.verify(PHONE, code))).toBe('OTP_EXPIRED');
  });

  it('invalidates the code after 5 wrong attempts', async () => {
    await otp.request(PHONE, IP);
    const code = sms.last();
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect(await codeOf(otp.verify(PHONE, wrong))).toBe('OTP_INVALID');
    expect(await codeOf(otp.verify(PHONE, code))).toBe('OTP_EXPIRED');
  });

  it('allows the right code on the 5th attempt', async () => {
    await otp.request(PHONE, IP);
    const code = sms.last();
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) await codeOf(otp.verify(PHONE, wrong));
    expect(await codeOf(otp.verify(PHONE, code))).toBe('OK');
  });

  it('limits sends to 3 per phone per 10 minutes', async () => {
    for (let i = 0; i < 3; i++) expect(await codeOf(otp.request(PHONE, IP))).toBe('OK');
    expect(await codeOf(otp.request(PHONE, IP))).toBe('OTP_RATE_LIMITED');
    expect(sms.sent).toHaveLength(3);
    redis.advance(599);
    expect(await codeOf(otp.request(PHONE, IP))).toBe('OTP_RATE_LIMITED');
    redis.advance(1);
    expect(await codeOf(otp.request(PHONE, IP))).toBe('OK');
  });

  it('limits sends to 20 per IP per hour', async () => {
    for (let i = 0; i < 20; i++) {
      expect(await codeOf(otp.request(`+98912000${String(i).padStart(4, '0')}`, IP))).toBe('OK');
    }
    expect(await codeOf(otp.request('+989129999999', IP))).toBe('OTP_RATE_LIMITED');
    expect(await codeOf(otp.request('+989129999999', '10.0.0.2'))).toBe('OK');
    redis.advance(3600);
    expect(await codeOf(otp.request('+989128888888', IP))).toBe('OK');
  });

  it('reports retryAfterSeconds when rate limited', async () => {
    for (let i = 0; i < 3; i++) await otp.request(PHONE, IP);
    redis.advance(100);
    try {
      await otp.request(PHONE, IP);
      expect.unreachable();
    } catch (err) {
      expect((err as DomainError).details).toEqual({ retryAfterSeconds: 500 });
      expect((err as DomainError).status).toBe(429);
    }
  });

  it('a new code replaces the old one', async () => {
    await otp.request(PHONE, IP);
    const first = sms.last();
    await otp.request(PHONE, IP);
    const second = sms.last();
    if (first !== second) expect(await codeOf(otp.verify(PHONE, first))).toBe('OTP_INVALID');
    expect(await codeOf(otp.verify(PHONE, second))).toBe('OK');
  });
});
