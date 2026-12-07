import { type Page, expect } from '@playwright/test';
import { t } from '@stylist/i18n';
import { choose, expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/** Signs in and waits until the login page has finished (cookie and hint are set). */
async function signIn(page: Page, phone?: Parameters<typeof login>[1]): Promise<void> {
  await login(page, phone);
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

// phase-2 M2.6 (ADR 0025): cart, address, online payment through the (fake) facilitator, order
// status for the buyer and the seller; wishlist; the shop directory and public profile.
test('checkout: cart → sign in → address → pay → status; the seller moves it on', async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const s = await seller(request);
  const productId = await activeProduct(
    request,
    s,
    { title: 'مانتو کتان', categoryId: 'top.tshirt' },
    [
      { colorName: 'آبی', size: 'M', priceRial: '12000000' },
      { colorName: 'آبی', size: 'L', priceRial: '12000000' },
    ],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}`, { checkoutEnabled: true });

  await page.goto(`/s/${s.slug}/p/${productId}`);
  await page.getByRole('button', { name: 'M', exact: true }).click();
  await page.getByTestId('add-to-cart').click();
  await expect(page.getByText(t('orders.added'))).toBeVisible();
  await expect(page.getByTestId('cart-link')).toHaveText(t('orders.cartCount', { n: '۱' }));
  await page.getByTestId('cart-link').click();
  await expect(page).toHaveURL(new RegExp(`/s/${s.slug}/cart$`));
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
  await expectNoHorizontalScroll(page);

  // Signing in keeps the cart (it lives in this browser).
  await expect(page.getByTestId('cart-login')).toBeVisible();
  await signIn(page);
  await page.goto(`/s/${s.slug}/cart`);
  await choose(page.getByTestId('cart-qty'), '2');
  await expect(page.getByTestId('cart-total')).toContainText('۲٬۴۰۰٬۰۰۰');
  await page.getByTestId('checkout-recipientName').fill('سارا رضایی');
  await page.getByTestId('checkout-phone').fill('۰۹۱۲۱۱۱۲۲۳۳');
  await page.getByTestId('checkout-province').fill('تهران');
  await page.getByTestId('checkout-city').fill('تهران');
  await page.getByTestId('checkout-address').fill('خیابان آزادی، کوچه یکم، پلاک ۱۲');
  await page.getByTestId('checkout-postalCode').fill('۱۲۳۴۵۶۷۸۹۰');
  await page.getByTestId('checkout-payment-ONLINE').check();
  await expectNoHorizontalScroll(page);
  await page.getByTestId('checkout-place').click();

  // The facilitator's (fake) page, then back to the order.
  await expect(page).toHaveURL(/\/pay\/fake\//);
  await page.getByRole('button', { name: t('pay.pay') }).click();
  await expect(page).toHaveURL(/\/account\/orders\/[^/?]+\?payment=ok/);
  await expect(page.getByTestId('payment-result')).toHaveText(t('orders.paymentOk'));
  await expect(page.getByTestId('order-status')).toHaveText(t('orders.statuses.PLACED'));
  await expect(page.getByTestId('order-item')).toContainText('مانتو کتان');
  await expectNoHorizontalScroll(page);

  // The seller sees it and confirms it.
  const ctx = await browser.newContext({ locale: 'fa-IR' });
  const sellerPage = await ctx.newPage();
  await signIn(sellerPage, s.phone);
  await sellerPage.goto('/dashboard/orders');
  await sellerPage.getByTestId('seller-orders').getByRole('link').first().click();
  await expect(sellerPage.getByTestId('order')).toContainText('سارا رضایی');
  await sellerPage.getByTestId('order-move-CONFIRMED').click();
  await expect(sellerPage.getByTestId('order-status')).toHaveText(t('orders.statuses.CONFIRMED'));
  await ctx.close();

  await page.reload();
  await expect(page.getByTestId('order-status')).toHaveText(t('orders.statuses.CONFIRMED'));
  await expect(page.getByTestId('order-cancel')).toHaveCount(0);
});

test('wishlist, directory and the public profile', async ({ page, request }) => {
  test.setTimeout(240_000);
  const s = await seller(request);
  const productId = await activeProduct(
    request,
    s,
    { title: 'دامن پلیسه', categoryId: 'bottom.skirt' },
    [{ colorName: 'مشکی', size: 'S', priceRial: '7000000' }],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);

  // A visitor is sent to sign in first.
  await page.goto(`/s/${s.slug}/p/${productId}`);
  await expect(page.getByTestId('wish-login')).toBeVisible();
  await signIn(page);
  await page.goto(`/s/${s.slug}/p/${productId}`);
  await page.getByTestId('wish-toggle').click();
  await expect(page.getByTestId('wish-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/account/wishlist');
  await expect(page.getByTestId('wishlist-item')).toContainText('دامن پلیسه');
  await expectNoHorizontalScroll(page);

  await page.goto('/account');
  await expect(page.getByTestId('tryon-history')).toBeVisible();
  await expect(page.getByTestId('size-profile-section')).toContainText(t('buyer.sizeNone'));

  await page.goto('/shops');
  await expect(page.getByRole('heading', { name: t('directory.title') })).toBeVisible();
  await expect(page.locator(`a[href="/s/${s.slug}"]`)).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.goto(`/s/${s.slug}/about`);
  await expect(page.getByTestId('shop-profile')).toContainText(t('directory.ratingNone'));
  await expect(page.getByTestId('shop-profile')).toContainText('تهران');
  await expectNoHorizontalScroll(page);
});
