import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import path from 'node:path';
import { type Page, expect } from '@playwright/test';
import { login } from './helpers';

/* Console sign-in for E2E (M1.11): operator CLI role, first-login TOTP enrollment. */

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(s: string): Buffer {
  let bits = '';
  for (const c of s.replace(/[\s=]/g, '').toUpperCase()) {
    const v = BASE32.indexOf(c);
    if (v < 0) throw new Error('bad base32');
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238 code (SHA-1, 30 s, 6 digits), as an authenticator app would show it. */
function totp(secret: string, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, '0');
}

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

/** A new user with a platform role, signed in to the console through first-login TOTP enrollment. */
export async function consoleAdmin(page: Page, role: 'SUPPORT' | 'SUPER_ADMIN'): Promise<void> {
  const phone = await login(page);
  await expect(page).toHaveURL(/\/dashboard/);
  setRole(phone.local, role);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByTestId('enroll-start').click();
  await expect(page.getByTestId('totp-qr')).toBeVisible();
  const secret = (await page.getByTestId('totp-secret').textContent()) ?? '';
  await page.getByTestId('totp-code').fill(totp(secret));
  await page.getByRole('button', { name: 'ورود', exact: true }).click();
  await expect(page.getByTestId('admin-role')).toBeVisible();
}
