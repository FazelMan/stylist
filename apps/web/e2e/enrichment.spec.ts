import { expect } from '@playwright/test';
import { expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/*
 * M1.8: the seller asks for an analysis, the AI suggestions appear with the «پیشنهاد AI» label
 * (FakeAdapter: a valid instance of the schema), one click confirms them all, and the storefront
 * image alt is built from the confirmed attributes. No AI value reaches the storefront before
 * the seller confirms it (Q77, Q170).
 */
test('AI attribute suggestions: analyse, confirm all, alt text from confirmed attributes', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const s = await seller(request);
  const productId = await activeProduct(
    request,
    s,
    { title: 'تاپ آبی', categoryId: 'top.tshirt' },
    [{ colorName: 'آبی', size: 'M', priceRial: '9000000' }],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);

  await login(page, s.phone);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(`/dashboard/products/${productId}?tab=attributes`);
  const panel = page.getByTestId('ai-suggestions');
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'تحلیل دوباره' }).click();
  // The worker runs the job (no debounce for a click); the panel polls and reloads the product.
  const fit = page.getByTestId('ai-attr-fit');
  await expect(fit).toBeVisible({ timeout: 60_000 });
  await expect(fit).toContainText('پیشنهاد AI');
  await expect(fit).toContainText('جذب');
  await expect(panel.getByTestId('suggestion-title')).toContainText('نمونه آزمایشی');
  await expectNoHorizontalScroll(page);

  await page.getByTestId('ai-accept-all').click();
  await expect(page.getByTestId('ai-attr-fit')).toHaveCount(0);
  await expect(page.getByText('تأییدشده توسط فروشنده').first()).toBeVisible();
  // The title suggestion is applied only by a click.
  await panel.getByTestId('suggestion-title').getByRole('button', { name: 'اعمال' }).click();
  await expect(page.getByTestId('product-title')).toHaveText('نمونه آزمایشی');

  // First storefront visit (pages are cached 60 s, Q81): the alt names the confirmed attributes.
  await page.goto(`/s/${s.slug}/p/${productId}`);
  await expect(page.getByTestId('gallery-main')).toHaveAttribute(
    'alt',
    /^نمونه آزمایشی، .*رنگ آبی.*فرم \(فیت\) جذب.* — تصویر ۱$/,
  );
});
