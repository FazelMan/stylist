import { expect } from '@playwright/test';
import { runCli, setRole } from './console';
import { API, expectNoHorizontalScroll, login, test } from './helpers';
import { seller } from './storefront-setup';

/* M3.6 (ADR 0034): the operator publishes a seasonal trend report (CLI, SUPER_ADMIN, audited) and
   everyone can read it; the trend dashboard is locked until the shop has a plan or a contract. */

test('a published seasonal report is public; the dashboard opens with a contract', async ({
  page,
  request,
  browser,
}, testInfo) => {
  // One season per viewport (the two projects run in parallel on one database).
  const season = testInfo.project.name.includes('mobile') ? '1390-1' : '1390-2';

  const ctx = await browser.newContext();
  const adminPage = await ctx.newPage();
  const admin = await login(adminPage);
  await expect(adminPage).toHaveURL(/\/dashboard/);
  setRole(admin.local, 'SUPER_ADMIN');
  await ctx.close();
  try {
    runCli(['trends:report', '--season', season, '--phone', admin.local]);
  } catch {
    // Already published by an earlier run: a published report never changes.
  }
  runCli([
    'trends:report',
    '--season',
    season,
    '--publish',
    '--reason',
    'بازبینی گزارش فصل',
    '--phone',
    admin.local,
  ]);

  await page.goto('/trends');
  await expect(page.getByRole('heading', { name: 'روند مد ایران' })).toBeVisible();
  const label = season.endsWith('-1') ? 'گزارش روند بهار ۱۳۹۰' : 'گزارش روند تابستان ۱۳۹۰';
  await page.getByRole('link', { name: label }).click();
  await expect(page.getByTestId('trend-report')).toBeVisible();
  await expect(page.getByTestId('trend-thresholds')).toContainText('فقط داده تجمیعی');
  await expectNoHorizontalScroll(page);
  // A draft or unknown season is not public.
  const missing = await page.goto('/trends/1391-4');
  expect(missing?.status()).toBe(404);

  // The dashboard: locked without a plan, open after an operator's contract grant.
  const s = await seller(request);
  await login(page, s.phone);
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto('/dashboard/trends');
  await expect(page.getByTestId('trends-locked')).toBeVisible();
  runCli([
    'trends:dashboard',
    '--shop',
    s.shopId,
    '--add',
    '--reason',
    'قرارداد تولیدکننده',
    '--phone',
    admin.local,
  ]);
  // The grant takes effect at once (the dashboard check reads the config fresh).
  await expect
    .poll(
      async () => {
        const res = await request.get(
          `${API}/v1/shops/${s.shopId}/trends?from=2026-01-01&to=2026-01-31`,
          { headers: { authorization: `Bearer ${s.token}` } },
        );
        return `${String(res.status())} ${res.ok() ? '' : await res.text()}`.trim();
      },
      { timeout: 30_000 },
    )
    .toBe('200');
  await page.reload();
  await expect(page.getByTestId('trends-dashboard')).toBeVisible();
  await expect(page.getByTestId('trends-locked')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'دسته‌ها' })).toBeVisible();
  await expectNoHorizontalScroll(page);
});
