import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxyWarning } from '../../src/app.factory';
import { pinoParams } from '../../src/common/log';
import type { Env } from '../../src/config/env';
import { AuthModule } from '../../src/modules/auth';
import { DevSmsController } from '../../src/modules/auth/dev-sms.controller';
import { OtpService } from '../../src/modules/auth/otp.service';
import { FakeSmsProvider } from '../../src/modules/auth/sms/fake-sms.provider';
import { testEnv } from '../helpers/env';
import { MemoryRedis } from '../helpers/memory-redis';

const PHONE = '+989121234567';

/** Captures everything the Nest loggers were asked to write, as one string. */
function captureLogs(): () => string {
  const calls: unknown[][] = [];
  for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
      calls.push(args);
    });
  }
  return () => JSON.stringify(calls);
}

/** Env with a value the schema would refuse (fake SMS in production), to test defence in depth. */
const productionEnv = (): Env => ({ ...testEnv(), NODE_ENV: 'production' });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('no personal data in logs (docs/04 §8)', () => {
  it('OtpService logs neither the full phone nor the code, outside development', async () => {
    const logs = captureLogs();
    const sms = new FakeSmsProvider(testEnv());
    const otp = new OtpService(testEnv(), new MemoryRedis(), sms);
    await otp.request(PHONE, '10.0.0.1');
    const code = sms.messagesFor(PHONE)[0]?.code ?? '';
    await otp.verify(PHONE, code);
    const written = logs();
    expect(written).toContain('***4567');
    expect(written).not.toContain('9121234567');
    expect(written).not.toContain(code);
  });

  it('FakeSmsProvider logs the full phone and code only in development', async () => {
    const logs = captureLogs();
    await new FakeSmsProvider(testEnv({ NODE_ENV: 'development' })).sendOtp(PHONE, '123456');
    expect(logs()).toContain('123456');

    vi.restoreAllMocks();
    const silent = captureLogs();
    await new FakeSmsProvider(testEnv({ NODE_ENV: 'test' })).sendOtp(PHONE, '654321');
    expect(silent()).not.toContain('654321');
    expect(silent()).not.toContain('9121234567');
  });

  it('request logs keep the path but drop the query string', () => {
    const http = pinoParams(testEnv()).pinoHttp as {
      serializers: { req: (r: { method: string; url: string }) => unknown };
    };
    expect(
      http.serializers.req({ method: 'GET', url: '/v1/dev/sms-outbox?phone=09121234567' }),
    ).toEqual({ method: 'GET', path: '/v1/dev/sms-outbox' });
  });
});

describe('production safety', () => {
  it('warns when production trusts no proxy hops', () => {
    expect(proxyWarning(productionEnv())).toMatch(/TRUST_PROXY_HOPS/);
    expect(proxyWarning({ ...productionEnv(), TRUST_PROXY_HOPS: 2 })).toBeNull();
    expect(proxyWarning(testEnv())).toBeNull();
  });

  it('FakeSmsProvider refuses to run in production', () => {
    expect(() => new FakeSmsProvider(productionEnv())).toThrow(/production/);
  });

  it('in demo mode FakeSmsProvider runs in production and logs the code with a masked phone', async () => {
    const logs = captureLogs();
    await new FakeSmsProvider({ ...productionEnv(), DEMO_MODE: true }).sendOtp(PHONE, '246810');
    const written = logs();
    expect(written).toContain('246810');
    expect(written).toContain('***4567');
    expect(written).not.toContain('9121234567');
  });

  it('the dev SMS outbox endpoint is not registered in production', () => {
    expect(AuthModule.register(productionEnv()).controllers).not.toContain(DevSmsController);
    expect(AuthModule.register(testEnv()).controllers).toContain(DevSmsController);
  });
});

describe('OTP single use under concurrency', () => {
  it('only one of two simultaneous verifies with the right code succeeds', async () => {
    const sms = new FakeSmsProvider(testEnv());
    const otp = new OtpService(testEnv(), new MemoryRedis(), sms);
    await otp.request(PHONE, '10.0.0.1');
    const code = sms.messagesFor(PHONE)[0]?.code ?? '';
    const results = await Promise.allSettled([otp.verify(PHONE, code), otp.verify(PHONE, code)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
});
