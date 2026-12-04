import type { NestExpressApplication } from '@nestjs/platform-express';
import { inject } from 'vitest';
import { createApp } from '../../src/app.factory';
import { RedisService } from '../../src/infra/redis.service';
import { FakeSmsProvider } from '../../src/modules/auth/sms/fake-sms.provider';
import { testEnv } from '../helpers/env';

export interface TestApp {
  app: NestExpressApplication;
  lastCode(phone: string): string;
  flushRedis(): Promise<void>;
}

export async function startApp(overrides: Record<string, string> = {}): Promise<TestApp> {
  const env = testEnv({
    DATABASE_URL: inject('databaseUrl'),
    REDIS_URL: inject('redisUrl'),
    COOKIE_SECURE: 'false',
    ...overrides,
  });
  const app = await createApp(env);
  await app.init();
  const sms = app.get(FakeSmsProvider);
  const redis = app.get(RedisService).client;
  return {
    app,
    lastCode: (phone) => {
      const code = sms.messagesFor(phone)[0]?.code;
      if (!code) throw new Error('no code sent');
      return code;
    },
    flushRedis: async () => {
      await redis.flushdb();
    },
  };
}
