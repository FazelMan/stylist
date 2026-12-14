import { expect } from '@playwright/test';
import { expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/* M2.8 (ADR 0027): a shopper views a product and clicks an order button on the storefront; the
   seller sees the view, the order click per channel and the product without measurements in
   the insights dashboard. */

test('storefront view and order click show up in the seller dashboard', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const s = await seller(request);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  await activeProduct(request, s, { title: 'شومیز ساتن یقه‌دار', categoryId: 'top.shirt' }, [
    { colorName: 'شیری', size: 'M', priceRial: '24500000' },
  ]);
  const list = await call<{ items: { id: string }[] }>(
    request,
    s.token,
    'GET',
    `/v1/shops/${s.shopId}/products`,
  );
  const productId = list.items[0]?.id ?? '';

  await page.goto(`/s/${s.slug}/p/${productId}`);
  const intent = page.waitForResponse(
    (r) => r.url().endsWith('/v1/public/order-intents') && r.request().method() === 'POST',
  );
  await page.getByTestId('order-TELEGRAM').click();
  expect((await intent).status()).toBe(201);
  // Leaving the page sends the queued view event (sendBeacon on pagehide). The test browser drops
  // a beacon of a page that page.goto leaves, so the pagehide is fired with the page still open
  // and the batch is awaited before leaving.
  const sent = page.waitForResponse(
    (r) => r.url().endsWith('/v1/public/events') && r.request().method() === 'POST',
  );
  await page.evaluate(() => dispatchEvent(new Event('pagehide')));
  expect((await sent).status()).toBe(204);
  await page.goto('/');

  await login(page, s.phone);
  await page.getByRole('link', { name: 'تحلیل فروشگاه' }).click();
  await expect(page).toHaveURL(/\/dashboard\/insights$/);
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId('tile-product-views')).toContainText('۱', { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByTestId('tile-orders')).toContainText('۱');
  await expect(page.getByTestId('channels-table')).toContainText('تلگرام');
  await expect(page.getByTestId('missing')).toContainText('شومیز ساتن یقه‌دار');
  await expect(page.getByTestId('ab-verdict')).toContainText('هنوز داده کافی نیست');
  await page.getByTestId('period-7').click();
  await expect(page.getByTestId('tile-orders')).toContainText('۱');
  await expectNoHorizontalScroll(page);
});
