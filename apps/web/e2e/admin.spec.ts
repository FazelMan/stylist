import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import path from 'node:path';
import { type Page, expect } from '@playwright/test';
import { expectNoHorizontalScroll, login, randomPhone, test, toFa } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/* M1.11: the central console — TOTP login, grants with confirmation, roles, batches, suspend. */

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

/** The operator CLI (Decision Q113) against the E2E database and Redis. */
function setRole(phone: string, role: 'SUPPORT' | 'SUPER_ADMIN'): void {
  const redis = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  redis.pathname = '/1';
  execFileSync(
    'node',
    [
      path.resolve(import.meta.dirname, '../../api/dist/cli.js'),
      'admin:set-role',
      '--phone',
      phone,
      '--role',
      role,
    ],
    { env: { ...process.env, REDIS_URL: redis.toString(), NODE_ENV: 'test' }, stdio: 'pipe' },
  );
}

/** A new user with a platform role, signed in to the console through first-login TOTP enrollment. */
async function consoleAdmin(page: Page, role: 'SUPPORT' | 'SUPER_ADMIN'): Promise<void> {
  const phone = await login(page);
  await expect(page).toHaveURL(/\/dashboard/);
  setRole(phone.local, role);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByTestId('enroll-start').click();
  const secret = (await page.getByTestId('totp-secret').textContent()) ?? '';
  await page.getByTestId('totp-code').fill(totp(secret));
  await page.getByRole('button', { name: 'ورود', exact: true }).click();
  await expect(page.getByTestId('admin-role')).toBeVisible();
}

const uniqueSlug = () => `ad-${Date.now().toString(36)}-${String(Math.floor(Math.random() * 1e4))}`;

/** A seller signed in to the dashboard in its own browser context, with a new shop. */
async function sellerDashboard(page: Page): Promise<string> {
  await login(page);
  await expect(page).toHaveURL(/\/dashboard\/onboarding$/);
  const slug = uniqueSlug();
  await page.getByLabel('نام فروشگاه').fill('فروشگاه کنسول');
  await page.getByLabel('آدرس فروشگاه').fill(slug);
  await expect(page.getByText('این آدرس آزاد است.')).toBeVisible();
  await page.getByRole('button', { name: 'ساخت فروشگاه' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return slug;
}

test('a grant with confirmation reaches the seller header without a reload', async ({
  page,
  browser,
}) => {
  const sellerContext = await browser.newContext({ locale: 'fa-IR' });
  const sellerPage = await sellerContext.newPage();
  const slug = await sellerDashboard(sellerPage);
  await expect(sellerPage.getByTestId('credit-available')).toHaveText(`اعتبار: ${toFa('30')}`);

  await consoleAdmin(page, 'SUPER_ADMIN');
  await page.goto('/admin/credits/grant');
  await page.getByTestId('recipient-search').fill(slug);
  await page.getByTestId('recipient-results').getByRole('button').first().click();
  await page.getByTestId('grant-amount').fill('۱۲۰۰');
  await page.getByTestId('grant-reason').fill('جبران قطعی سرویس');
  await page.getByTestId('grant-review').click();
  // Above the typing threshold (1000): recipient, balance before → after, retype the amount.
  await expect(page.getByTestId('grant-confirm')).toContainText('فروشگاه کنسول');
  await expect(page.getByTestId('grant-confirm-balance')).toContainText(
    `${toFa('30')} ← ${toFa('1')}٬${toFa('230')}`,
  );
  await expect(page.getByTestId('grant-confirm-button')).toBeDisabled();
  await page.getByTestId('grant-retype').fill('1200');
  await page.getByTestId('grant-confirm-button').click();
  await expect(page.getByTestId('grant-done')).toBeVisible();
  await expectNoHorizontalScroll(page);

  await expect(sellerPage.getByTestId('credit-available')).toHaveText(`اعتبار: ${toFa('1230')}`, {
    timeout: 15_000,
  });
  // The seller also gets an in-app notification (the bell polls; a reload shows it at once).
  await sellerPage.reload();
  await expect(sellerPage.getByTestId('notification-count')).toHaveText(toFa('1'));
  await sellerPage.getByTestId('notification-bell').click();
  await expect(sellerPage.getByTestId('notification-list')).toContainText(toFa('1٬200'));
  await sellerContext.close();
});

test('SUPPORT reads the console but sees no change buttons', async ({ page, request }) => {
  const s = await seller(request);
  await consoleAdmin(page, 'SUPPORT');
  await expect(page.getByTestId('admin-role')).toHaveText('پشتیبان');
  await page.goto('/admin/credits/grant');
  await expect(page.getByText('دسترسی شما فقط مشاهده است.').first()).toBeVisible();
  await expect(page.getByTestId('grant-form')).toHaveCount(0);

  await page.goto('/admin/credits/accounts');
  await page.getByTestId('account-search').fill(s.slug);
  await page.getByRole('button', { name: 'جستجو' }).click();
  await page.getByTestId('account-results').getByRole('link').first().click();
  await expect(page.getByTestId('account-summary')).toBeVisible();
  await expect(page.getByTestId('account-freeze')).toHaveCount(0);
  await expect(page.getByTestId('grant-form')).toHaveCount(0);

  await page.goto(`/admin/shops/${s.shopId}`);
  await expect(page.getByTestId('shop-detail')).toBeVisible();
  await expect(page.getByTestId('shop-suspend')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('a user without a platform role gets the ordinary 404 page at /admin', async ({ page }) => {
  await login(page, randomPhone());
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto('/admin/credits');
  await expect(page.getByTestId('admin-role')).toHaveCount(0);
  await expect(page.getByText('۴۰۴').first()).toBeVisible();
});

test('a CSV batch shows its invalid rows and previews the valid ones', async ({
  page,
  request,
}) => {
  const s = await seller(request);
  await consoleAdmin(page, 'SUPER_ADMIN');
  await page.goto('/admin/credits/batches');
  await page.getByTestId('batch-name').fill('هدیه نوروز');
  await page
    .getByTestId('batch-csv')
    .fill(`${s.slug},۲۰\nnot-a-shop-${Date.now()},5\n${s.slug},10`);
  await page.getByTestId('batch-reason').fill('کمپین نوروز');
  await page.getByTestId('batch-create').click();
  await expect(page).toHaveURL(/\/admin\/credits\/batches\/[^/]+$/);
  await expect(page.getByTestId('batch-invalid')).toContainText('پیدا نشد');
  await expect(page.getByTestId('batch-invalid')).toContainText('تکراری');
  await page.getByTestId('batch-preview-button').click();
  await expect(page.getByTestId('batch-preview')).toContainText(
    `${toFa('1')} گیرنده، مجموع ${toFa('20')}`,
  );
  await page.getByTestId('batch-execute').click();
  await expect(page.getByTestId('batch-status')).toHaveText('انجام‌شده', { timeout: 15_000 });
  await expectNoHorizontalScroll(page);
});

test('suspending a shop takes its storefront down until it is restored', async ({
  page,
  request,
}) => {
  const s = await seller(request);
  await activeProduct(request, s, { title: 'شال نخی', categoryId: 'outer.manteau' }, [
    { colorName: 'سبز', size: 'M', priceRial: '3000000' },
  ]);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);

  await consoleAdmin(page, 'SUPER_ADMIN');
  await page.goto(`/admin/shops/${s.shopId}`);
  await page.getByTestId('shop-suspend').click();
  await page.getByTestId('shop-reason').fill('گزارش تخلف');
  await page.getByTestId('shop-confirm').click();
  await expect(page.getByTestId('shop-status')).toHaveText('تعلیق‌شده');

  await page.goto(`/s/${s.slug}`);
  await expect(page.getByText('فروشگاه موقتاً غیرفعال است')).toBeVisible();

  await page.goto(`/admin/shops/${s.shopId}`);
  await page.getByTestId('shop-unsuspend').click();
  await page.getByTestId('shop-reason').fill('بررسی شد');
  await page.getByTestId('shop-confirm').click();
  await expect(page.getByTestId('shop-status')).toHaveText('فعال');
});

test('a storefront abuse report reaches the console and is dismissed', async ({
  page,
  request,
}) => {
  const s = await seller(request);
  const productId = await activeProduct(
    request,
    s,
    { title: 'مانتو گزارش', categoryId: 'outer.manteau' },
    [{ colorName: 'آبی', size: 'M', priceRial: '2000000' }],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);

  await page.goto(`/s/${s.slug}/p/${productId}`);
  await page.getByTestId('report-link').click();
  await page.getByTestId('report-reason').selectOption('MISLEADING');
  await page.getByLabel('توضیح (اختیاری)').fill('عکس با محصول فرق دارد');
  await page.getByTestId('report-send').click();
  await expect(page.getByTestId('report-done')).toBeVisible();

  await consoleAdmin(page, 'SUPER_ADMIN');
  await page.goto('/admin/reports');
  const row = page.getByTestId('report-row').filter({ hasText: productId });
  await expect(row).toContainText('اطلاعات گمراه‌کننده');
  await row.getByTestId('report-dismiss').click();
  await page.getByTestId('report-note').fill('بررسی شد، مشکلی ندارد');
  await page.getByTestId('report-confirm').click();
  await expect(page.getByTestId('report-row').filter({ hasText: productId })).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('console jobs, costs, review and settings pages; a provider switch is saved', async ({
  page,
}, testInfo) => {
  const provider = 'apinex';
  await consoleAdmin(page, 'SUPER_ADMIN');
  for (const path of ['/admin/jobs', '/admin/costs', '/admin/review']) {
    await page.goto(path);
    await expect(page.getByTestId(`${path.split('/')[2] ?? ''}-page`)).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
  await expect(page.getByTestId('review-remaining')).toBeVisible();

  // The switch is one settings row: only one project flips it, so parallel runs cannot clash.
  if (testInfo.project.name.startsWith('mobile')) return;
  await page.goto('/admin/settings');
  const toggle = page.getByTestId(`provider-${provider}-enabled`);
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.getByTestId('providers-save').click();
  await expect(page.getByText('ذخیره شد.')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId(`provider-${provider}-enabled`)).not.toBeChecked();
  // Restore, so other runs and the local worker see the provider enabled.
  await page.getByTestId(`provider-${provider}-enabled`).check();
  await page.getByTestId('providers-save').click();
  await expect(page.getByText('ذخیره شد.')).toBeVisible();
  await expectNoHorizontalScroll(page);
});
