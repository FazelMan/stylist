import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { type Page, expect } from '@playwright/test';
import { login } from './helpers';

/* Console sign-in for E2E (M1.11, ADR 0083): operator CLI role; no TOTP for a non-owner admin. */

/** The operator CLI (Decisions Q113, Q232) against the E2E database and Redis; returns stdout. */
export function runCli(args: string[]): string {
  const redis = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  redis.pathname = '/1';
  return execFileSync(
    'node',
    [path.resolve(import.meta.dirname, '../../api/dist/cli.js'), ...args],
    {
      env: { ...process.env, REDIS_URL: redis.toString(), NODE_ENV: 'test' },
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
