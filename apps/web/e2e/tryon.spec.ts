import path from 'node:path';
import { expect } from '@playwright/test';
import { allowFeatures } from './console';
import { API, expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/*
 * M1.9 acceptance «E2E روی موبایل» (FakeAdapter in the worker): the seller turns try-on on; a
 * shopper on the product page gives consent, uploads a photo, waits through the free check and the
 * processing, sees the result with its labels and the AI badge, answers the survey under it,
 * finds the order buttons and deletes the photo. Then «مدل شبیه من» without a photo, the size-fit
 * link of an order and the seller's usage. The welcome grant (30) pays the try-ons (4 each).
 */
const PERSON = path.join(import.meta.dirname, 'fixtures', 'garment-1200x1600.jpg');

test('shopper try-on on the storefront: consent, photo, result, survey, delete', async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const s = await seller(request);
  await allowFeatures(request, s, 'tryon');
  const productId = await activeProduct(
    request,
    s,
    { title: 'تیشرت پرو', categoryId: 'top.tshirt' },
    [{ colorName: 'آبی', size: 'M', priceRial: '9000000' }],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}`, {
    tryOnEnabled: true,
    tryOnShowCount: true,
  });

  await page.goto(`/s/${s.slug}/p/${productId}`);
  await page.getByTestId('tryon-open').click();
  const sheet = page.getByTestId('tryon-sheet');

  // Step 1: both ticks before anything else.
  await expect(sheet.getByTestId('tryon-consent')).toBeVisible();
  const go = sheet.getByTestId('tryon-consent-continue');
  await expect(go).toBeDisabled();
  await sheet.getByTestId('tryon-consent-own').check();
  await expect(go).toBeDisabled();
  await sheet.getByTestId('tryon-consent-agree').check();
  await go.click();
  await expectNoHorizontalScroll(page);

  // Step 2–3: the guide, then the photo goes straight to the private bucket and is checked free.
  await expect(sheet.getByTestId('tryon-upload')).toContainText('رو به دوربین');
  await sheet.getByTestId('tryon-file').setInputFiles(PERSON);
  await expect(sheet.getByTestId('tryon-preview')).toBeVisible();
  await sheet.getByTestId('tryon-confirm-photo').click();

  // Step 4–5: processing with an ETA, then the result.
  const result = sheet.getByTestId('tryon-result');
  await expect(result).toBeVisible({ timeout: 120_000 });
  await expect(result.getByTestId('tryon-after')).toBeVisible();
  await expect(result.getByTestId('tryon-ai-badge')).toHaveText('ساخته‌شده با هوش مصنوعی');
  const labels = result.getByTestId('tryon-labels');
  await expect(labels).toContainText('پیش‌نمایش ظاهری؛ سایز را از جدول ابعاد بررسی کنید.');
  await expect(labels).toContainText('طول واقعی نامشخص');
  await expect(result.getByTestId('tryon-order-WHATSAPP')).toBeVisible();
  await expectNoHorizontalScroll(page);

  // The survey is under the result, after it was seen.
  await result.getByTestId('tryon-rating-3').click();
  await result.getByTestId('tryon-survey-send').click();
  await expect(result.getByTestId('tryon-thanks')).toBeVisible();

  // An order after the try-on is recorded with afterTryOn.
  const intent = page.waitForRequest(
    (r) => r.url().endsWith('/v1/public/order-intents') && r.method() === 'POST',
  );
  await result.getByTestId('tryon-order-TELEGRAM').click();
  const body = (await intent).postDataJSON() as { afterTryOn: boolean; fitToken: string };
  expect(body.afterTryOn).toBe(true);
  expect(body.fitToken).toMatch(/^[0-9a-f-]{36}$/);
  // The order sheet opens over the try-on sheet; Esc closes only the top one.
  await expect(page.getByTestId('order-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('order-sheet')).toBeHidden();

  // «حذف عکس من».
  await expect(result).toBeVisible();
  await result.getByTestId('tryon-delete').click();
  await expect(sheet).toContainText('عکس و نتیجه‌های آن حذف شد.');

  // The size-fit link of that order: one answer.
  await page.goto(`/s/${s.slug}/fit/${body.fitToken}`);
  await page.getByTestId('fit-OK').click();
  await expect(page.getByTestId('fit-done')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.reload();
  await page.getByTestId('fit-LARGE').click();
  await expect(page.getByTestId('fit-gone')).toBeVisible();

  // The seller sees this month's use in the settings.
  await page.context().clearCookies();
  await login(page, s.phone);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/dashboard/settings/shop');
  await expect(page.getByTestId('tryon-usage')).toContainText('این ماه ۱ از');
  await expect(page.getByTestId('tryon-enabled')).toBeChecked();
  await expectNoHorizontalScroll(page);
});

test('«مدل شبیه من»: a try-on without any photo; off and forbidden products have no button', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const s = await seller(request);
  await allowFeatures(request, s, 'tryon');
  const productId = await activeProduct(
    request,
    s,
    { title: 'بلوز پرو', categoryId: 'top.blouse' },
    [{ colorName: 'مشکی', size: 'M', priceRial: '9000000' }],
  );
  const underwear = await activeProduct(
    request,
    s,
    { title: 'لباس زیر', categoryId: 'restricted.underwear' },
    [{ colorName: 'مشکی', size: 'M', priceRial: '9000000' }],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);

  // Try-on off (the default): no button.
  await page.goto(`/s/${s.slug}/p/${productId}`);
  await expect(page.getByTestId('product-title')).toBeVisible();
  await expect(page.getByTestId('tryon-open')).toHaveCount(0);

  await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}`, { tryOnEnabled: true });
  const avail = await request.get(`${API}/v1/public/tryon/availability/${s.slug}/${underwear}`);
  expect(((await avail.json()) as { available: boolean }).available).toBe(false);
  await page.goto(`/s/${s.slug}/p/${underwear}`);
  await expect(page.getByTestId('product-title')).toBeVisible();
  await expect(page.getByTestId('tryon-open')).toHaveCount(0);

  await page.goto(`/s/${s.slug}/p/${productId}`);
  await page.getByTestId('tryon-open').click();
  const sheet = page.getByTestId('tryon-sheet');
  await sheet.getByTestId('tryon-consent-own').check();
  await sheet.getByTestId('tryon-consent-agree').check();
  await sheet.getByTestId('tryon-consent-continue').click();
  await sheet.getByTestId('tryon-lookalike').click();
  await sheet.getByTestId('tryon-height').fill('170');
  await sheet.getByRole('button', { name: 'منحنی' }).click();
  await expectNoHorizontalScroll(page);
  await sheet.getByTestId('tryon-lookalike-go').click();
  const result = sheet.getByTestId('tryon-result');
  await expect(result).toBeVisible({ timeout: 120_000 });
  await expect(result.getByTestId('tryon-ai-badge')).toBeVisible();
  // No photo of the shopper: nothing to delete.
  await expect(result.getByTestId('tryon-delete')).toHaveCount(0);
});
