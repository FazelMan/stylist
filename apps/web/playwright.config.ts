import { existsSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Local runs read .env (if the developer created it) and then .env.example; CI sets env directly.
const root = path.resolve(import.meta.dirname, '../..');
for (const file of ['.env', '.env.example']) {
  const p = path.join(root, file);
  if (existsSync(p)) process.loadEnvFile(p);
}

/**
 * E2E uses its own Redis database (1), so its rate-limit counters and keys never fill up those of
 * the local `pnpm dev` API, which shares the same Redis server (database 0).
 */
function e2eRedisUrl(): string {
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  url.pathname = '/1';
  return url.toString();
}

const apiEnv = {
  ...process.env,
  REDIS_URL: e2eRedisUrl(),
  NODE_ENV: 'test', // keeps the FakeSmsProvider outbox endpoint; no code logging
  COOKIE_SECURE: 'false',
  // The developer's .env may use the real SMS service or the narrow production worker scope.
  SMS_PROVIDER: 'fake',
  WORKER_SCOPE: 'all',
  API_PORT: '4100',
  // E2E checks the login flow, not limits (those have integration tests); repeated local runs from
  // one IP must not hit the hourly per-IP limit.
  OTP_SEND_LIMIT_PER_IP: '100000',
  // Every browser click reaches the API through the Next proxy, from one address.
  ORDER_INTENT_LIMIT_PER_IP: '100000',
  // Product images go browser → signed PUT → MinIO → ai-worker, so E2E needs real S3 storage
  // (MinIO in docker compose locally, a service container in CI).
  STORAGE_DRIVER: 's3',
  // Payments go to the fake gateway page of the E2E web server and come back to it (M1.6, Q117).
  PAYMENT_GATEWAY: 'fake',
  // M2.6 (ADR 0025): storefront orders pay through the fake facilitator (off by default elsewhere).
  ORDER_PAYMENTS: 'fake',
  PUBLIC_SITE_URL: 'http://localhost:3100',
  CREDITS_SCHEDULER: 'false',
  OPS_SCHEDULER: 'false',
  WOO_SCHEDULER: 'false',
  // M1.10: the E2E fake WooCommerce site listens on http://127.0.0.1 (refused in production).
  WOO_ALLOW_HTTP: 'true',
  // M2.7: the E2E feed site and webhook receiver listen on http://127.0.0.1 (refused in production).
  INTEGRATIONS_ALLOW_PRIVATE: 'true',
  FEED_SCHEDULER: 'false',
  // ADR 0047: E2E never reads other shops' sites.
  RADAR_SCHEDULER: 'false',
  WEBHOOK_DISPATCH_MS: '1000',
  // No metrics port: a local `st run all` API already listens on the one from .env.
  API_METRICS_PORT: '',
  // Storefront view events of every page come through the Next proxy, from one address (M1.13).
  EVENTS_LIMIT_PER_IP: '100000',
  // Dev panel (ADR 0023): one fixed test phone; the developer's own list never reaches E2E.
  DEV_PANEL_PHONES: '09350000777,09350000778', // one per project (they run in parallel)
};

/** The ai-worker processes uploaded images (MEDIA_PROCESS jobs, Decision Q60). */
const workerEnv = {
  ...process.env,
  NODE_ENV: 'test',
  FAKE_PROVIDER: 'true',
  // As in CI: the fake pictures have no face, so local face models would (rightly) refuse them.
  LOCAL_MODELS_DIR: path.join(import.meta.dirname, 'e2e', 'no-models'),
  WORKER_SCOPE: 'all', // the same as the API above: the fake adapter makes every AI job
  WORKER_METRICS_PORT: '',
  WORKER_POLL_INTERVAL: '0.2',
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3100',
    trace: 'retain-on-failure',
    locale: 'fa-IR',
    // Local only: the Playwright CDN refuses downloads from Iran (403), so a developer may point to
    // an already-installed Chromium. CI leaves it unset and uses the pinned browser.
    launchOptions: process.env.PW_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PW_CHROMIUM_EXECUTABLE }
      : {},
  },
  projects: [
    {
      name: 'mobile-375',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 375, height: 812 },
        isMobile: true,
        hasTouch: true,
      },
    },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: [
    {
      command: 'node ../api/dist/main.js',
      url: 'http://localhost:4100/v1/health',
      env: apiEnv,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'uv run --frozen python -m ai_worker',
      cwd: '../ai-worker',
      env: workerEnv,
      // The worker has no HTTP port; its first log line says it is polling the queue.
      wait: { stdout: /ai-worker ready/ },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      // Next.js compiles rewrites at build time, so the E2E build points /v1/* at the E2E API.
      command: 'pnpm exec next build && pnpm exec next start --port 3100',
      url: 'http://localhost:3100/login',
      // Playwright merges this over process.env; NODE_ENV=development (.env.example) breaks next build.
      env: {
        NODE_ENV: 'production',
        API_INTERNAL_URL: 'http://localhost:4100',
        // Canonical URLs, Open Graph and the sitemap (Decision Q82).
        PUBLIC_SITE_URL: 'http://localhost:3100',
        // The /dev page in this production build (its API exists because the E2E API is not
        // production); a real deployment never sets it (ADR 0023).
        DEV_PANEL_WEB: '1',
      },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
