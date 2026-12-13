import { describe, expect, it } from 'vitest';
import { testEnv } from '../helpers/env';

describe('env config', () => {
  it('applies the docs/04 §1 OTP defaults', () => {
    const env = testEnv();
    expect(env).toMatchObject({
      OTP_TTL_SECONDS: 120,
      OTP_MAX_ATTEMPTS: 5,
      OTP_SEND_LIMIT_PER_PHONE: 3,
      OTP_SEND_WINDOW_PHONE_SECONDS: 600,
      OTP_SEND_LIMIT_PER_IP: 20,
      OTP_SEND_WINDOW_IP_SECONDS: 3600,
      ACCESS_TOKEN_TTL_SECONDS: 900,
      REFRESH_TOKEN_TTL_DAYS: 30,
      COOKIE_SECURE: true,
    });
  });

  it('reads an empty OTEL_EXPORTER_OTLP_ENDPOINT as unset and still checks real values', () => {
    expect(
      testEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: '' }).OTEL_EXPORTER_OTLP_ENDPOINT,
    ).toBeUndefined();
    expect(
      testEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://otel:4318' }).OTEL_EXPORTER_OTLP_ENDPOINT,
    ).toBe('http://otel:4318');
    expect(() => testEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: 'not a url' })).toThrow(/OTEL/);
  });

  it('refuses the dev panel in production (ADR 0023)', () => {
    expect(testEnv({ DEV_PANEL_PHONES: '09120000000, 09350000901' }).DEV_PANEL_PHONES).toEqual([
      '09120000000',
      '09350000901',
    ]);
    expect(() =>
      testEnv({ NODE_ENV: 'production', SMS_PROVIDER: 'fake', DEV_PANEL_PHONES: '09120000000' }),
    ).toThrow(/DEV_PANEL_PHONES/);
  });

  it('allows the fakes in a production build only in demo mode (ADR 0042)', () => {
    const demo = testEnv({
      NODE_ENV: 'production',
      DEMO_MODE: 'true',
      SMS_PROVIDER: 'fake',
      PAYMENT_GATEWAY: 'fake',
      ORDER_PAYMENTS: 'fake',
      STORAGE_DRIVER: 's3',
      INTEGRATIONS_ALLOW_PRIVATE: 'false',
      WOO_ALLOW_HTTP: 'false',
      S3_ACCESS_KEY: 'demo-access',
      S3_SECRET_KEY: 'demo-secret-0123456789',
    });
    expect(demo.DEMO_MODE).toBe(true);
    expect(() => testEnv({ NODE_ENV: 'development', DEMO_MODE: 'true' })).toThrow(/DEMO_MODE/);
  });

  it('refuses the fake SMS provider in production', () => {
    expect(() => testEnv({ NODE_ENV: 'production', SMS_PROVIDER: 'fake' })).toThrow(/SMS_PROVIDER/);
  });

  it('refuses short secrets and never prints their values', () => {
    let message = '';
    try {
      testEnv({ JWT_SECRET: 'short-secret' });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/JWT_SECRET/);
    expect(message).not.toContain('short-secret');
  });

  it('refuses a missing DATABASE_URL', () => {
    expect(() => testEnv({ DATABASE_URL: '' })).toThrow(/DATABASE_URL/);
  });
});
