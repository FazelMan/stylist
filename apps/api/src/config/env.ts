import { z } from 'zod';

/** Providers that only simulate sending; never allowed in production. */
const SIMULATED_SMS_PROVIDERS: readonly string[] = ['fake'];

const secret = z.string().min(32, 'must be at least 32 characters');
const positiveInt = z.coerce.number().int().positive();
const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: positiveInt.default(4000),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    JWT_SECRET: secret,
    OTP_HMAC_SECRET: secret,
    ACCESS_TOKEN_TTL_SECONDS: positiveInt.default(900),
    REFRESH_TOKEN_TTL_DAYS: positiveInt.default(30),
    REFRESH_REUSE_GRACE_SECONDS: z.coerce.number().int().min(0).max(60).default(10),
    COOKIE_SECURE: bool.default(true),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
    SMS_PROVIDER: z.enum(['fake']).default('fake'),
    OTP_TTL_SECONDS: positiveInt.default(120),
    OTP_MAX_ATTEMPTS: positiveInt.default(5),
    OTP_SEND_LIMIT_PER_PHONE: positiveInt.default(3),
    OTP_SEND_WINDOW_PHONE_SECONDS: positiveInt.default(600),
    OTP_SEND_LIMIT_PER_IP: positiveInt.default(20),
    OTP_SEND_WINDOW_IP_SECONDS: positiveInt.default(3600),
  })
  .superRefine((env, ctx) => {
    // T1/Q39: the fake SMS provider (which logs codes) must never run in production.
    if (env.NODE_ENV === 'production' && SIMULATED_SMS_PROVIDERS.includes(env.SMS_PROVIDER)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMS_PROVIDER'],
        message: 'SMS_PROVIDER=fake is not allowed when NODE_ENV=production',
      });
    }
    if (env.JWT_SECRET === env.OTP_HMAC_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTP_HMAC_SECRET'],
        message: 'must differ from JWT_SECRET',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Parses the environment; throws a readable error (names only, never values) when invalid. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
  }
  return result.data;
}

export const ENV = Symbol('ENV');
