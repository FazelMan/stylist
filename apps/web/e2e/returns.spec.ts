import { expect } from '@playwright/test';
import { expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/* M3.3 (ADR 0031): the seller consents, records returns with a reason, and sees which product's
   sizing goes wrong; with the A/B test on but little data there is no «fewer returns» claim. */

test('returns: consent, record with reasons, the sizing report and no claim without a test', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const s = await seller(request);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  const productId = await activeProduct(
    request,
    s,
    { title: 'شلوار جین مام فیت', categoryId: 'bottom.jeans' },
    ['36', '38', '40'].map((size) => ({ colorName: 'آبی', size, priceRial: '21500000' })),
  );

  await login(page, s.phone);
  await page.getByRole('link', { name: 'مرجوعی و سایز' }).click();
  await expect(page).toHaveURL(/\/dashboard\/returns$/);
  await expect(page.getByTestId('returns-form')).toHaveCount(0);
  await page.getByTestId('returns-consent').click();
  await expect(page.getByTestId('returns-consent')).toBeChecked();
  await expect(page.getByTestId('returns-form')).toBeVisible();
  await expectNoHorizontalScroll(page);

  const form = page.getByTestId('returns-form');
  await form.getByTestId('returns-product').selectOption(productId);
  await expect(form.getByTestId('returns-size')).toContainText('۳۸');
  await form.getByTestId('returns-size').selectOption('38');
  await form.getByTestId('returns-reason').selectOption('SMALL');
  for (let i = 0; i < 5; i++) {
    const done = page.waitForResponse(
      (r) => r.url().endsWith(`/v1/shops/${s.shopId}/returns`) && r.request().method() === 'POST',
    );
    await form.getByTestId('returns-submit').click();
    expect((await done).status()).toBe(201);
  }

  await expect(page.getByTestId('returns-totals')).toContainText('۵');
  const problem = page.getByTestId('returns-problem');
  await expect(problem).toContainText(
    '«شلوار جین مام فیت» در ۱۰۰٪ مرجوعی‌ها «کوچک» گزارش شده است.',
  );
  await expect(problem).toContainText('سایزهای مشکل‌دار: ۳۸');

  await expect(page.getByTestId('returns-ab')).toContainText('آزمایش روشن نیست');
  await page.getByTestId('returns-experiment').click();
  await expect(page.getByTestId('returns-experiment')).toBeChecked();
  await expect(page.getByTestId('returns-ab-verdict')).toContainText('هنوز سفارش کافی');
  await expect(page.getByTestId('returns-ab')).not.toContainText('کمتر بود');
  await expectNoHorizontalScroll(page);
});
