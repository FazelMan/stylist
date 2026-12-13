import { type Env, loadEnv } from '../../src/config/env';

export function testEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    REDIS_URL: 'redis://localhost:6379',
    JWT_SECRET: 'test-jwt-secret-0123456789abcdef0123456789',
    OTP_HMAC_SECRET: 'test-otp-secret-0123456789abcdef0123456789',
    STORAGE_DRIVER: 'memory',
    // Shared test databases hold failures of other tests; the AI-down tests set their own value.
    AI_UNAVAILABLE_MIN_FAILURES: '100000',
    JOBS_LISTENER: 'false',
    CREDITS_SCHEDULER: 'false',
    OPS_SCHEDULER: 'false',
    WOO_SCHEDULER: 'false',
    SEARCH_INDEXER: 'false',
    WOO_ALLOW_HTTP: 'true',
    WOO_ENC_KEY: 'test-woo-key-0123456789abcdef0123456789ab',
    TOTP_ENC_KEY: 'test-totp-key-0123456789abcdef0123456789',
    FEED_SCHEDULER: 'false',
    RADAR_SCHEDULER: 'false',
    WEBHOOK_DISPATCHER: 'false',
    INTEGRATIONS_ALLOW_PRIVATE: 'true',
    ...overrides,
  });
}
