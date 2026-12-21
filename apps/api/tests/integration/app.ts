import type { NestExpressApplication } from '@nestjs/platform-express';
import { inject } from 'vitest';
import { createApp } from '../../src/app.factory';
import { ADMIN_SESSION_COOKIE } from '@stylist/contracts';
import { RedisService } from '../../src/infra/redis.service';
import { AdminAuthService } from '../../src/modules/admin';
import { totp } from '../../src/modules/admin/totp';
import { FakeSmsProvider } from '../../src/modules/auth/sms/fake-sms.provider';
import { TokenService } from '../../src/modules/auth/token.service';
import { UsersService } from '../../src/modules/auth/users.service';
import { testEnv } from '../helpers/env';
import { enableAllFeatures } from '../../src/testing';

export interface TestApp {
  app: NestExpressApplication;
  lastCode(phone: string): string;
  flushRedis(): Promise<void>;
  /** Creates (or finds) the user and returns an access token, without the OTP flow. */
  login(phone: string): Promise<{ userId: string; token: string }>;
  /**
   * A user with this platform role and an open console session: bearer token plus the session
   * cookie (TOTP enrolled through the CLI path, then a real login).
   */
  admin(
    phone: string,
    role: 'SUPPORT' | 'SUPER_ADMIN',
  ): Promise<{ userId: string; token: string; cookie: string }>;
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
  await enableAllFeatures(app);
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
    login: async (phone) => {
      const user = await app.get(UsersService).findOrCreateByPhone(phone);
      const token = await app.get(TokenService).sign({ sub: user.id, role: user.platformRole });
      return { userId: user.id, token };
    },
    admin: async (phone, role) => {
      const admin = app.get(AdminAuthService);
      const user = await app.get(UsersService).findOrCreateByPhone(phone);
      await admin.setRole(user.id, role, null);
      const { secret } = await admin.enroll(user.id, user.id);
      const step = Math.floor(Date.now() / 30_000);
      await redis.del(...[-1, 0, 1].map((d) => `totp-used:${user.id}:${step + d}`));
      const { token: session } = await admin.login(user.id, totp(secret), {});
      const token = await app.get(TokenService).sign({ sub: user.id, role });
      return { userId: user.id, token, cookie: `${ADMIN_SESSION_COOKIE}=${session}` };
    },
  };
}
