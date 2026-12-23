import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type APIRequestContext, type Page, expect } from '@playwright/test';
import type { FeatureKey } from '@stylist/contracts';
import { login, test } from './helpers';
import { type Seller, call } from './storefront-setup';

/* Console sign-in for E2E (M1.11, ADR 0083): operator CLI role; no TOTP for a non-owner admin. */

/** The operator CLI (Decisions Q113, Q232) against the E2E database and Redis; returns stdout. */
export function runCli(args: string[], env: Record<string, string> = {}): string {
  const redis = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  redis.pathname = '/1';
  return execFileSync(
    'node',
    [path.resolve(import.meta.dirname, '../../api/dist/cli.js'), ...args],
    {
      env: {
        ...process.env,
        REDIS_URL: redis.toString(),
        NODE_ENV: 'test',
        SMS_PROVIDER: 'fake',
        ...env,
      },
      stdio: 'pipe',
    },
  ).toString();
}

export function setRole(phone: string, role: 'SUPPORT' | 'SUPER_ADMIN'): void {
  runCli(['admin:set-role', '--phone', phone, '--role', role]);
}

/**
 * A new user with a platform role, signed in to the console. ADR 0083: only the owner's phone is
 * asked for TOTP, so a new admin enters without a code.
 */
export async function consoleAdmin(page: Page, role: 'SUPPORT' | 'SUPER_ADMIN'): Promise<void> {
  const phone = await login(page);
  await expect(page).toHaveURL(/\/dashboard/);
  setRole(phone.local, role);
  await page.goto('/admin');
  await expect(page.getByTestId('admin-role')).toBeVisible();
}

/**
 * The projects run in parallel and all shops' switches are one setting (read, change, save), so two
 * changes at once would lose one. A lock left by a killed run is dropped after a minute.
 */
async function oneAtATime(name: string, run: () => void): Promise<void> {
  const lock = path.join(tmpdir(), `stylist-e2e-${name}.lock`);
  await expect
    .poll(
      () => {
        if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 60_000) rmdirSync(lock);
        try {
          mkdirSync(lock);
          return true;
        } catch {
          return false;
        }
      },
      { timeout: 70_000, intervals: [250] },
    )
    .toBe(true);
  try {
    run();
  } finally {
    rmdirSync(lock);
  }
}

/**
 * Features that are not READY are off by default (ADR 0074): the operator switches them on for this
 * shop only. The API keeps settings for up to 60 s, so wait until it sees the change; that wait is
 * added to the test's own time limit.
 */
export async function allowFeatures(
  request: APIRequestContext,
  s: Seller,
  ...keys: FeatureKey[]
): Promise<void> {
  test.setTimeout(test.info().timeout + 90_000);
  setRole(s.phone.local, 'SUPER_ADMIN');
  await oneAtATime('features-switch', () => {
    for (const key of keys) {
      runCli(
        [
          'features:switch',
          ...['--feature', key, '--shop', s.shopId, '--on'],
          ...['--reason', 'E2E', '--phone', s.phone.local],
        ],
        // The developer's own owner list never decides an E2E run.
        { FEATURE_ADMIN_PHONES_SHA256: '' },
      );
    }
  });
  await expect
    .poll(
      async () => {
        const { features } = await call<{ features: Partial<Record<FeatureKey, boolean>> }>(
          request,
          s.token,
          'GET',
          `/v1/shops/${s.shopId}/features`,
        );
        return keys.filter((key) => !features[key]);
      },
      { timeout: 70_000, intervals: [2_000] },
    )
    .toEqual([]);
}
