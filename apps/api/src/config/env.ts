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
    SMS_PROVIDER: z.enum(['fake', 'kavenegar']).default('fake'),
    // ADR 0054: Kavenegar. The key is a secret (Vault in development, .env.prod on the server).
    KAVENEGAR_API_KEY: z.string().default(''),
    /** Verify Lookup template approved in the Kavenegar panel, with %token for the code. */
    KAVENEGAR_OTP_TEMPLATE: z.string().default(''),
    /** Dedicated line for notices (plain send); empty: notices are not sent by SMS. */
    KAVENEGAR_SENDER: z.string().default(''),
    KAVENEGAR_TIMEOUT_MS: positiveInt.default(10_000),
    /**
     * ADR 0042: a public demo of a production build. Only then may the fake SMS provider, the fake
     * credits gateway and the fake order facilitator run with NODE_ENV=production; every page shows
     * «نسخهٔ نمایشی» and no real money moves. Never on a real launch.
     */
    DEMO_MODE: bool.default(false),
    OTP_TTL_SECONDS: positiveInt.default(120),
    OTP_MAX_ATTEMPTS: positiveInt.default(5),
    OTP_SEND_LIMIT_PER_PHONE: positiveInt.default(3),
    OTP_SEND_WINDOW_PHONE_SECONDS: positiveInt.default(600),
    OTP_SEND_LIMIT_PER_IP: positiveInt.default(20),
    OTP_SEND_WINDOW_IP_SECONDS: positiveInt.default(3600),
    /** Order-button clicks per IP per window (M1.4; the IP itself is never stored). */
    ORDER_INTENT_LIMIT_PER_IP: positiveInt.default(30),
    ORDER_INTENT_WINDOW_SECONDS: positiveInt.default(60),
    /** "memory" keeps files in the process (tests only); refused in production. */
    STORAGE_DRIVER: z.enum(['s3', 'memory']).default('s3'),
    S3_ENDPOINT: z.url().default('http://localhost:9000'),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_ACCESS_KEY: z.string().default(''),
    S3_SECRET_KEY: z.string().default(''),
    S3_BUCKET_PUBLIC: z.string().min(3).default('public-media'),
    /** docs/04 §3: original product images, only through short-lived signed URLs. */
    S3_BUCKET_PRIVATE: z.string().min(3).default('shop-private'),
    /** Shopper photos (CLAUDE.md rule 7): a separate bucket, read by the try-on module only. */
    S3_BUCKET_SHOPPER: z.string().min(3).default('shopper-private'),
    /** S3 endpoint as browsers reach it, for signed URLs (defaults to S3_ENDPOINT; our own host). */
    S3_PUBLIC_ENDPOINT: z.url().optional(),
    /** docs/04 §3: signed URLs live at most 10 minutes. */
    SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(600).default(600),
    /** Base URL browsers use for public-media objects (docs/04 §2: our own CDN, never external). */
    PUBLIC_MEDIA_BASE_URL: z.url().default('http://localhost:9000/public-media'),
    LOGO_MAX_BYTES: positiveInt.default(2 * 1024 * 1024),
    IDEMPOTENCY_TTL_SECONDS: positiveInt.default(86_400),
    /** M1.5: LISTEN jobs_done (Media for finished AI jobs, SSE). Off only in unit tests. */
    JOBS_LISTENER: bool.default(true),
    /** M1.5 SSE: fallback poll and heartbeat intervals (docs/01 §4: poll every 2 s). */
    JOBS_SSE_POLL_MS: positiveInt.default(2000),
    JOBS_SSE_HEARTBEAT_MS: positiveInt.default(15_000),
    /** M1.6: public origin of the web app (payment return pages; Next proxies /v1 there). */
    PUBLIC_SITE_URL: z.url().default('http://localhost:3000'),
    /** M1.6: payment gateway (Q117). `fake` is for development and tests only. */
    PAYMENT_GATEWAY: z.enum(['fake', 'none', 'zarinpal']).default('fake'),
    ZARINPAL_MERCHANT_ID: z.string().trim().optional(),
    WORKER_SCOPE: z.enum(['all', 'media', 'media_stylist']).default('all'),
    /** ADR 0074: the media_stylist worker also claims STUDIO_DRESS (same variable as the worker). */
    WORKER_STUDIO_DRESS: z
      .enum(['true', 'false', '1', '0'])
      .default('false')
      .transform((v) => v === 'true' || v === '1'),
    /** ADR 0082: the media_stylist worker also claims STUDIO_RESTYLE (same variable as the worker). */
    WORKER_STUDIO_RESTYLE: z
      .enum(['true', 'false', '1', '0'])
      .default('false')
      .transform((v) => v === 'true' || v === '1'),
    /** ADR 0084: and STUDIO_RACK; the virtual photoshoot (shots and brand model) has one switch. */
    WORKER_STUDIO_RACK: z
      .enum(['true', 'false', '1', '0'])
      .default('false')
      .transform((v) => v === 'true' || v === '1'),
    WORKER_PHOTOSHOOT: z
      .enum(['true', 'false', '1', '0'])
      .default('false')
      .transform((v) => v === 'true' || v === '1'),
    STYLIST_LOCAL_EXPERT: bool.default(false),
    APINEX_PAID_FALLBACK: bool.default(false),
    /**
     * ADR 0075: Vault (KV v2 at `secret/`) holds the AI account keys and the proxy links. Empty
     * = no Vault: the accounts and connectivity pages answer VAULT_UNAVAILABLE and the worker
     * keeps the env keys. The token comes from a file (mounted read-only); VAULT_TOKEN only
     * outside production.
     */
    // An empty line in .env (as in .env.example) means unset.
    VAULT_ADDR: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
    VAULT_TOKEN_FILE: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.string().trim().min(1).optional(),
    ),
    VAULT_TOKEN: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.string().trim().min(16).optional(),
    ),
    VAULT_KV_PREFIX: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,30}$/)
      .default('stylist'),
    STYLIST_AI_CREDITS: z.coerce.number().int().min(0).max(10000).default(1),
    /**
     * M2.6 (ADR 0025, T16): online payment of storefront orders through a licensed payment
     * facilitator. Off by default; `fake` is for development and tests only.
     */
    ORDER_PAYMENTS: z.enum(['off', 'fake']).default('off'),
    /** M2.6: the facilitator's fee on an online order, in basis points [پیکربندی]. */
    ORDER_FEE_BPS: z.coerce.number().int().min(0).max(10_000).default(0),
    /** M2.6: shops get `{slug}.{root}` storefronts; empty = path storefronts only (ADR 0009). */
    STOREFRONT_ROOT_DOMAIN: z.string().trim().default(''),
    /** M1.6: key that encrypts admin TOTP secrets at rest (AES-256-GCM; Q113). */
    TOTP_ENC_KEY: secret.optional(),
    /** M1.6: a TOTP step-up stays valid this long (docs/07 §6: 10 minutes). */
    ADMIN_STEP_UP_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(600),
    /** M1.6: admin credit changes per admin per minute (docs/07 §6) [پیکربندی]. */
    ADMIN_MUTATION_LIMIT_PER_MINUTE: positiveInt.default(60),
    /**
     * The console session ends after this much inactivity. ADR 0083 (owner request): one month,
     * like the site login (REFRESH_TOKEN_TTL_DAYS); docs/07 §6 said 30 minutes.
     */
    ADMIN_SESSION_IDLE_SECONDS: z.coerce.number().int().min(60).max(2_592_000).default(2_592_000),
    /** M1.11: comma-separated client IPs allowed on /v1/admin/*; empty = no IP check. */
    PRIVATE_BETA_OWNER_SHA256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    /**
     * ADR 0074: SHA-256 of the E.164 phones (comma-separated) of the super admins who may change
     * feature switches. Empty: every SUPER_ADMIN may. The phones themselves never enter the repo.
     * ADR 0083: these owner phones are also the only ones whose console login asks for TOTP.
     */
    FEATURE_ADMIN_PHONES_SHA256: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter((s) => s.length > 0),
      )
      .pipe(z.array(z.string().regex(/^[a-f0-9]{64}$/))),
    ADMIN_IP_ALLOWLIST: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.length > 0),
      ),
    /**
     * Dev panel (ADR 0023): comma-separated phones that may switch their own roles at /dev.
     * Development only: refused when NODE_ENV=production, and the module is not even loaded there.
     */
    DEV_PANEL_PHONES: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.length > 0),
      ),
    /** M1.6 scheduled jobs (Q119): lot expiry hourly, reconciliation nightly. Off in tests. */
    CREDITS_SCHEDULER: bool.default(true),
    CREDITS_EXPIRE_INTERVAL_MS: positiveInt.default(3_600_000),
    CREDITS_RECONCILE_INTERVAL_MS: positiveInt.default(86_400_000),
    /** M1.13: client analytics batches per IP per window (POST /v1/public/events). */
    EVENTS_LIMIT_PER_IP: positiveInt.default(60),
    EVENTS_WINDOW_SECONDS: positiveInt.default(60),
    /** M1.13 scheduled jobs: retention daily, alerts hourly, analytics partitions daily. Off in tests. */
    OPS_SCHEDULER: bool.default(true),
    RETENTION_INTERVAL_MS: positiveInt.default(86_400_000),
    ALERTS_INTERVAL_MS: positiveInt.default(3_600_000),
    /** M3.6: the trend index re-aggregates yesterday and today this often (with OPS_SCHEDULER). */
    TRENDS_INTERVAL_MS: positiveInt.default(21_600_000),
    /**
     * M1.12 «AI در دسترس نیست»: with at least this many AI jobs failed by the provider (timeout,
     * network, 5xx) and none delivered in the window, new AI jobs are refused before any credit.
     */
    /** Public search (M2.1, ADR 0020). Defaults to the local node outside isolated tests. */
    OPENSEARCH_URL: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
    OPENSEARCH_USER: z.string().optional(),
    OPENSEARCH_PASSWORD: z.string().optional(),
    /** Prefix of index names and aliases (tests use one per file). */
    OPENSEARCH_INDEX_PREFIX: z
      .string()
      .regex(/^[a-z0-9_-]{1,40}$/)
      .default('stylist'),
    /** The search indexer loop in this process (one API instance). */
    SEARCH_INDEXER: bool.default(true),
    SEARCH_INDEXER_INTERVAL_MS: positiveInt.default(2000),
    /** Anonymous search log rows older than this are deleted (hourly, with the shop scores). */
    SEARCH_LOG_RETENTION_DAYS: positiveInt.default(180),
    AI_UNAVAILABLE_MIN_FAILURES: positiveInt.default(3),
    AI_UNAVAILABLE_WINDOW_MINUTES: positiveInt.default(10),
    /** The failures must come from this many shops: one shop's bad input never turns AI off. */
    AI_UNAVAILABLE_MIN_SHOPS: positiveInt.default(2),
    /** M1.10: key that encrypts WooCommerce API keys and the plugin secret (AES-256-GCM, docs/04). */
    WOO_ENC_KEY: secret.optional(),
    /** M1.10 (Q193): public origin of this API, for the WooCommerce callback_url. */
    PUBLIC_API_URL: z.url().default('http://localhost:4000'),
    /** M1.10: http:// shop sites (development and tests only; production needs https). */
    WOO_ALLOW_HTTP: bool.default(false),
    /** M1.10: nightly full sync and 6-hourly health check (phase file). Off in tests. */
    WOO_SCHEDULER: bool.default(true),
    WOO_SYNC_INTERVAL_MS: positiveInt.default(86_400_000),
    WOO_HEALTH_INTERVAL_MS: positiveInt.default(21_600_000),
    /** M1.10: one request to a shop site; retries back off on 429 and 5xx. */
    WOO_HTTP_TIMEOUT_MS: positiveInt.default(20_000),
    WOO_HTTP_RETRIES: z.coerce.number().int().min(0).max(8).default(4),
    /** M2.7 (ADR 0026): feeds, seller API, webhooks and site widget; default off in production. */
    INTEGRATIONS_V2: bool.optional(),
    /** M2.7: encrypts webhook secrets (AES-256-GCM); WOO_ENC_KEY when unset. */
    INTEGRATIONS_ENC_KEY: secret.optional(),
    /** M2.7: http:// and private addresses for feed and webhook URLs (development and tests only). */
    INTEGRATIONS_ALLOW_PRIVATE: bool.default(false),
    FEED_SCHEDULER: bool.default(true),
    FEED_TICK_MS: positiveInt.default(60_000),
    FEED_MAX_BYTES: positiveInt.default(50 * 1024 * 1024),
    FEED_HTTP_TIMEOUT_MS: positiveInt.default(60_000),
    /** ADR 0047: market radar of the console. The scheduler refreshes a shop older than the TTL. */
    RADAR_SCHEDULER: bool.default(true),
    RADAR_TICK_MS: positiveInt.default(600_000),
    RADAR_TTL_HOURS: positiveInt.default(6),
    /** Pause between two requests to one shop (more when its robots.txt Crawl-delay says so). */
    RADAR_DELAY_MS: positiveInt.default(1_500),
    RADAR_HTTP_TIMEOUT_MS: positiveInt.default(20_000),
    /** Shops refreshed at the same time (each one is still one request at a time). */
    RADAR_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(3),
    // ADR 0051: product photos fetched per shop and run (each photo once; the first run is the long one).
    RADAR_IMAGES_PER_RUN: z.coerce.number().int().min(0).max(2000).default(300),
    // ADR 0052: daily counts of radar items in the public search, kept 13 months.
    RADAR_STATS_RETENTION_DAYS: positiveInt.default(400),
    /** M2.7 [پیکربندی]: requests per minute of one API key. */
    API_KEY_RATE_LIMIT: positiveInt.default(60),
    WEBHOOK_DISPATCHER: bool.default(true),
    WEBHOOK_DISPATCH_MS: positiveInt.default(5_000),
    WEBHOOK_TIMEOUT_MS: positiveInt.default(10_000),
    /** M2.7: widget target lookups per minute, per public key and per IP. */
    WIDGET_RATE_LIMIT: positiveInt.default(120),
    /** M1.13 (Q161): shopper try-on outputs are deleted after these many days. */
    TRYON_OUTPUT_RETENTION_DAYS: positiveInt.default(30),
    TRYON_OUTPUT_RETENTION_CONSENT_DAYS: positiveInt.default(365),
    /** M1.13 (Q163): Prometheus metrics on a separate, non-public port; unset = off. */
    API_METRICS_PORT: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.coerce.number().int().min(1).max(65535).optional(),
    ),
    /** Bind address of the metrics port; 0.0.0.0 only where a private network reaches it. */
    API_METRICS_HOST: z.string().default('127.0.0.1'),
    /** OpenTelemetry export (Decision Q90): unset = no export. */
    // Empty (`OTEL_EXPORTER_OTLP_ENDPOINT=` in .env.example) means tracing export is off (Q90).
    OTEL_EXPORTER_OTLP_ENDPOINT: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.url().optional(),
    ),
  })
  .superRefine((env, ctx) => {
    // T1/Q39: the fake SMS provider (which logs codes) must never run in production.
    if (
      env.NODE_ENV === 'production' &&
      !env.DEMO_MODE &&
      SIMULATED_SMS_PROVIDERS.includes(env.SMS_PROVIDER)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMS_PROVIDER'],
        message: 'SMS_PROVIDER=fake is not allowed when NODE_ENV=production',
      });
    }
    if (
      env.SMS_PROVIDER === 'kavenegar' &&
      (env.KAVENEGAR_API_KEY === '' || env.KAVENEGAR_OTP_TEMPLATE === '')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['KAVENEGAR_API_KEY'],
        message: 'SMS_PROVIDER=kavenegar needs KAVENEGAR_API_KEY and KAVENEGAR_OTP_TEMPLATE',
      });
    }
    if (env.NODE_ENV === 'production' && env.STORAGE_DRIVER === 'memory') {
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_DRIVER'],
        message: 'STORAGE_DRIVER=memory is not allowed when NODE_ENV=production',
      });
    }
    if (env.STORAGE_DRIVER === 's3' && (!env.S3_ACCESS_KEY || !env.S3_SECRET_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_ACCESS_KEY'],
        message: 'S3_ACCESS_KEY and S3_SECRET_KEY are required when STORAGE_DRIVER=s3',
      });
    }
    if (env.PAYMENT_GATEWAY === 'zarinpal') {
      if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(env.ZARINPAL_MERCHANT_ID ?? ''))
        ctx.addIssue({
          code: 'custom',
          path: ['ZARINPAL_MERCHANT_ID'],
          message: 'Merchant ID required',
        });
      if (!env.PUBLIC_SITE_URL.startsWith('https://'))
        ctx.addIssue({
          code: 'custom',
          path: ['PUBLIC_SITE_URL'],
          message: 'HTTPS required for Zarinpal',
        });
    }
    if (env.NODE_ENV === 'production' && !env.DEMO_MODE && env.PAYMENT_GATEWAY === 'fake') {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_GATEWAY'],
        message: 'PAYMENT_GATEWAY=fake is not allowed when NODE_ENV=production',
      });
    }
    if (env.NODE_ENV === 'production' && !env.DEMO_MODE && env.ORDER_PAYMENTS === 'fake') {
      ctx.addIssue({
        code: 'custom',
        path: ['ORDER_PAYMENTS'],
        message: 'ORDER_PAYMENTS=fake is not allowed when NODE_ENV=production',
      });
    }
    if (env.DEMO_MODE && env.NODE_ENV !== 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['DEMO_MODE'],
        message: 'DEMO_MODE is only for a production build (ADR 0042)',
      });
    }
    if (env.NODE_ENV === 'production' && env.DEV_PANEL_PHONES.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['DEV_PANEL_PHONES'],
        message: 'DEV_PANEL_PHONES is not allowed when NODE_ENV=production',
      });
    }
    if (env.NODE_ENV === 'production' && !env.TOTP_ENC_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['TOTP_ENC_KEY'],
        message: 'TOTP_ENC_KEY is required when NODE_ENV=production',
      });
    }
    if (env.NODE_ENV === 'production' && !env.WOO_ENC_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['WOO_ENC_KEY'],
        message: 'WOO_ENC_KEY is required when NODE_ENV=production',
      });
    }
    if (env.NODE_ENV === 'production' && env.INTEGRATIONS_ALLOW_PRIVATE) {
      ctx.addIssue({
        code: 'custom',
        path: ['INTEGRATIONS_ALLOW_PRIVATE'],
        message: 'INTEGRATIONS_ALLOW_PRIVATE is not allowed when NODE_ENV=production',
      });
    }
    if (env.NODE_ENV === 'production' && env.WOO_ALLOW_HTTP) {
      ctx.addIssue({
        code: 'custom',
        path: ['WOO_ALLOW_HTTP'],
        message: 'WOO_ALLOW_HTTP is not allowed when NODE_ENV=production',
      });
    }
    if (env.NODE_ENV === 'production' && env.VAULT_TOKEN) {
      ctx.addIssue({
        code: 'custom',
        path: ['VAULT_TOKEN'],
        message: 'use VAULT_TOKEN_FILE when NODE_ENV=production',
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
