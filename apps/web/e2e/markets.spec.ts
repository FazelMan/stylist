import { expect } from '@playwright/test';
import { runCli, setRole } from './console';
import { expectNoHorizontalScroll, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/* M3.7 (ADR 0035): a Turkish shop — the operator enables the market and a display rate and moves
   the shop (CLI, SUPER_ADMIN, audited); its storefront is Turkish, left-to-right, priced in lira,
   and a visitor may also see an approximate toman price; Iranian-only parts are not shown. */

test('a Turkish storefront: language, direction, lira, and an approximate toman price', async ({
  page,
  request,
}) => {
  // Each CLI call starts the API application once; the API keeps settings for up to 60 s.
  test.setTimeout(200_000);
  const s = await seller(request);
  setRole(s.phone.local, 'SUPER_ADMIN');
  const cli = (args: string[]) =>
    runCli([...args, '--reason', 'بررسی حقوقی بازار ترکیه', '--phone', s.phone.local]);
  cli(['markets:enable', '--market', 'TR', '--on']);
  cli(['markets:rate', '--currency', 'TRY', '--rial', '25000']);
  cli(['markets:shop', '--shop', s.shopId, '--market', 'TR']);

  const productId = await activeProduct(
    request,
    s,
    { title: 'Keten gömlek elbise', categoryId: 'one.dress' },
    [{ colorName: 'Kırmızı', size: 'M', priceRial: '149990' }],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);

  await page.goto(`/s/${s.slug}`);
  const root = page.getByTestId('storefront-root');
  await expect(root).toHaveAttribute('lang', 'tr-TR');
  await expect(root).toHaveAttribute('dir', 'ltr');
  await expect(page.getByTestId('storefront-price').first()).toHaveText('1.499,90 TL');
  await expect(page.getByRole('button', { name: /Filtre/ })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.goto(`/s/${s.slug}/p/${productId}`);
  await expect(page.getByTestId('product-price')).toHaveText('1.499,90 TL');
  await expect(page.getByRole('link', { name: 'WhatsApp ile sipariş ver' })).toBeVisible();
  // Iranian-only for now: the buyer wishlist (OTP account) and the online cart.
  await expect(page.getByTestId('add-to-cart')).toHaveCount(0);

  // The visitor's display currency: always «≈», with the note that the order is in lira. An API that
  // read the rates just before the change offers it only after its settings cache expires.
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId('display-currency')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 70_000, intervals: [2_000] });
  await page.getByTestId('display-currency').selectOption('IRR');
  await expect(page.getByTestId('price-approx')).toHaveText('≈ 3.749.750 tümen');
  await expect(page.getByTestId('approx-note')).toContainText('Sipariş TL üzerindendir');
  await expectNoHorizontalScroll(page);
  // Back to lira for the next test of this browser.
  await page.getByTestId('display-currency').selectOption('TRY');
  await expect(page.getByTestId('price-approx')).toHaveCount(0);
});
