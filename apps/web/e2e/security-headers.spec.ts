import { expect } from '@playwright/test';
import { test } from './helpers';

// M1.12 task 4 (docs/04 §9): CSP without outside sources and no framing of the panel; the API
// answers with its own strict headers.

test('pages send a CSP without outside sources and refuse frames', async ({ page, request }) => {
  const res = await request.get('/login');
  const headers = res.headers();
  const csp = headers['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).not.toContain("'unsafe-eval'");
  // Every source other than this origin, data: and blob: is our own media storage.
  const hosts = csp.match(/https?:\/\/[^\s;]+/g) ?? [];
  expect(hosts.every((h) => h.startsWith('http://localhost:'))).toBe(true);
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-content-type-options']).toBe('nosniff');

  const dashboard = await request.get('/dashboard');
  expect(dashboard.headers()['x-frame-options']).toBe('DENY');

  // The login page renders and works under the policy (the fixture fails on any CSP error).
  await page.goto('/login');
  await expect(page.getByLabel('شماره موبایل')).toBeVisible();
});

test('API responses carry strict headers', async ({ request }) => {
  const res = await request.get('/v1/public/ai-status');
  expect(res.ok()).toBe(true);
  const h = res.headers();
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");
  expect(h['x-frame-options']).toBe('DENY');
});
