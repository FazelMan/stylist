import { expect } from '@playwright/test';
import { API, expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/* M2.9 (ADR 0028): a buyer finds a product in public search, opens it and clicks an order
   button; the click carries the search and the seller sees it as «از جستجوی عمومی» in the
   dashboard (price model OFF by default: no fee). The neutrality rule is in the public terms. */

const tag = () => `zr${Date.now().toString(36)}${String(Math.floor(Math.random() * 1e4))}`;

test('an order click from public search is counted for the seller', async ({ page, request }) => {
  test.setTimeout(180_000);
  const word = tag();
  const s = await seller(request);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  await activeProduct(
    request,
    s,
    { title: `شلوار پارچه‌ای راسته ${word}`, categoryId: 'bottom.trousers' },
    [{ colorName: 'طوسی', size: 'M', priceRial: '16900000' }],
  );
  await expect
    .poll(
      async () => {
        const res = await request.get(`${API}/v1/public/search`, { params: { q: word } });
        return res.ok() ? ((await res.json()) as { total: number }).total : -1;
      },
      { timeout: 30_000 },
    )
    .toBe(1);

  await page.goto(`/search?q=${encodeURIComponent(word)}`);
  await page.getByTestId('search-hit').first().click();
  await expect(page).toHaveURL(new RegExp(`/s/${s.slug}/p/`));
  const intent = page.waitForResponse(
    (r) => r.url().endsWith('/v1/public/order-intents') && r.request().method() === 'POST',
  );
  await page.getByTestId('order-TELEGRAM').click();
  const res = await intent;
  expect(res.status()).toBe(201);
  const sent = res.request().postDataJSON() as { searchLogId: string | null };
  expect(sent.searchLogId).toMatch(/^\d+$/);

  await page.goto('/legal/terms');
  await expect(page.getByTestId('legal-page')).toContainText('بی‌طرفی نتایج');

  await login(page, s.phone);
  await page.getByRole('link', { name: 'تحلیل فروشگاه' }).click();
  await expect(page).toHaveURL(/\/dashboard\/insights$/);
  // The click was stored before the 201 above: one load shows it.
  await expect(page.getByTestId('tile-orders')).toContainText('از جستجوی عمومی: ۱', {
    timeout: 20_000,
  });
  await expect(page.getByTestId('referrals')).toContainText('رایگان');
  await expect(page.getByTestId('referrals-total')).toContainText('۰');
  await expectNoHorizontalScroll(page);
});
