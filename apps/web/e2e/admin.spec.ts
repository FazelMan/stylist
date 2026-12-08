import { type Page, expect } from '@playwright/test';
import { consoleAdmin } from './console';
import { choose, expectNoHorizontalScroll, login, randomPhone, test, toFa } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/* M1.11: the central console — TOTP login, grants with confirmation, roles, batches, suspend. */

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

// M3.5 (ADR 0033): White Label from the console; the storefront links the brand's own pages.
test('White Label from the console shows the brand legal pages on the storefront', async ({
  page,
  request,
}) => {
  const s = await seller(request);
  await activeProduct(request, s, { title: 'مانتو کتان', categoryId: 'outer.manteau' }, [
    { colorName: 'کرم', size: 'M', priceRial: '4500000' },
  ]);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);

  await consoleAdmin(page, 'SUPER_ADMIN');
  await page.goto(`/admin/shops/${s.shopId}`);
  const section = page.getByTestId('shop-white-label');
  await section.getByTestId('white-label-on').check();
  await section.getByTestId('white-label-terms').fill('https://brand.example.ir/terms');
  await section.getByTestId('white-label-privacy').fill('https://brand.example.ir/privacy');
  await section.getByTestId('white-label-sla').selectOption('PREMIUM');
  await section.getByTestId('white-label-reason').fill('قرارداد سازمانی');
  await section.getByTestId('white-label-save').click();
  await expect(section).toContainText('ذخیره شد.');
  await expect(section).toContainText('ویژه');

  await page.goto(`/s/${s.slug}`);
  const legal = page.getByTestId('white-label-legal');
  await expect(legal.getByRole('link', { name: 'حریم خصوصی' })).toHaveAttribute(
    'href',
    'https://brand.example.ir/privacy',
  );
  await expectNoHorizontalScroll(page);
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
  await choose(page.getByTestId('report-reason'), 'MISLEADING');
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
