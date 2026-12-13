import { type APIRequestContext, type Page, expect } from '@playwright/test';
import { expectNoHorizontalScroll, login, test, toFa } from './helpers';
import { type Seller, activeProduct, call, seller } from './storefront-setup';

/* M1.6: the wallet is always visible, packages and plans are bought through the fake gateway. */

const uniqueSlug = () => `cr-${Date.now().toString(36)}-${String(Math.floor(Math.random() * 1e4))}`;

/** Logs in as a new seller and creates a shop (onboarding with the optional steps skipped). */
async function newShop(page: Page): Promise<void> {
  await login(page);
  await expect(page).toHaveURL(/\/dashboard\/onboarding$/);
  await page.getByLabel('نام فروشگاه').fill('فروشگاه اعتبار');
  await page.getByLabel('آدرس فروشگاه').fill(uniqueSlug());
  await expect(page.getByText('این آدرس آزاد است.')).toBeVisible();
  await page.getByRole('button', { name: 'ساخت فروشگاه' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

/** Pays (or cancels) on the fake gateway page and returns to the wallet page. */
async function payOnFakeGateway(page: Page, result: 'pay' | 'cancel', amount: string) {
  await expect(page).toHaveURL(/\/pay\/fake\/F[0-9a-f]{32}$/);
  await expect(page.getByTestId('fake-amount')).toContainText(amount);
  await page.getByRole('button', { name: result === 'pay' ? 'تأیید' : 'رد', exact: true }).click();
}

/**
 * A published storefront (it needs an active product). Uses the `request` fixture, not
 * `page.request`: that one shares the page's cookies and would replace the shopper's session.
 */
async function publishedShop(request: APIRequestContext): Promise<Seller> {
  const s = await seller(request);
  await activeProduct(request, s, { title: 'شال نخی', categoryId: 'outer.manteau' }, [
    { colorName: 'سبز', size: 'M', priceRial: '3000000' },
  ]);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  return s;
}

const badge = (page: Page) => page.getByTestId('credit-available');

test('a new shop shows the 30-credit welcome grant in the header', async ({ page }) => {
  await newShop(page);
  await expect(badge(page)).toHaveText(`اعتبار: ${toFa('30')}`);
  await expectNoHorizontalScroll(page);
  // The header links to the wallet page: lot, ledger row with its Persian note.
  await page.getByTestId('credit-badge').click();
  await expect(page).toHaveURL(/\/dashboard\/credits$/);
  await expect(page.getByTestId('wallet-available')).toHaveText(toFa('30'));
  await expect(page.getByTestId('wallet-lots')).toContainText('هدیه');
  await expect(page.getByTestId('wallet-ledger')).toContainText('اعتبار هدیه');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expectNoHorizontalScroll(page);
});

test('buying a package adds its credits; a canceled payment changes nothing', async ({ page }) => {
  await newShop(page);
  await page.getByRole('link', { name: 'اعتبار', exact: true }).click();
  await expect(page.getByTestId('wallet-available')).toHaveText(toFa('30'));

  // Canceled at the gateway: the wallet stays as it was.
  await page.getByRole('button', { name: `خرید ${toFa('50')} اعتبار` }).click();
  await payOnFakeGateway(page, 'cancel', '۴۹۰٬۰۰۰ تومان');
  await expect(page).toHaveURL(/\/dashboard\/credits\?.*status=failed/);
  await expect(page.getByTestId('payment-result')).toContainText('پرداخت انجام نشد');
  await expect(page.getByTestId('wallet-available')).toHaveText(toFa('30'));
  await expect(badge(page)).toHaveText(`اعتبار: ${toFa('30')}`);

  // Paid: 50 more credits in the header and a PURCHASE row in the ledger.
  await page.getByRole('button', { name: `خرید ${toFa('50')} اعتبار` }).click();
  await payOnFakeGateway(page, 'pay', '۴۹۰٬۰۰۰ تومان');
  await expect(page).toHaveURL(/\/dashboard\/credits\?.*status=paid/);
  await expect(page.getByTestId('payment-result')).toContainText('پرداخت موفق بود');
  await expect(badge(page)).toHaveText(`اعتبار: ${toFa('80')}`);
  await expect(page.getByTestId('wallet-ledger').getByTestId('ledger-kind').first()).toHaveText(
    'خرید اعتبار',
  );
  await expectNoHorizontalScroll(page);
});

test('upgrading to a plan adds its monthly credits and shows the plan', async ({ page }) => {
  await newShop(page);
  await page.goto('/dashboard/credits');
  await expect(page.getByTestId('current-plan')).toHaveText('پلن فعالی ندارید.');
  await page.getByRole('button', { name: 'خرید پلن حرفه‌ای' }).click();
  await payOnFakeGateway(page, 'pay', '۲٬۹۹۰٬۰۰۰ تومان');
  await expect(page).toHaveURL(/status=paid/);
  await expect(page.getByTestId('current-plan')).toContainText('پلن فعلی: حرفه‌ای');
  await expect(badge(page)).toHaveText(`اعتبار: ${toFa('430')}`);
  await expect(page.getByTestId('wallet-ledger')).toContainText('اعتبار ماهانه پلن');
});

test('a signed-in user sees and tops up their own wallet on /account/credits', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await page.goto('/account/credits');
  // Not signed in: login, then back to the wallet.
  await expect(page).toHaveURL(/\/login\?next=/);
  await login(page);
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto('/account/credits');
  await expect(page.getByRole('heading', { name: 'اعتبار من' })).toBeVisible();
  await expect(page.getByTestId('wallet-available')).toHaveText(toFa('0'));
  await expect(page.getByText('هنوز اعتباری ندارید.')).toBeVisible();
  await expect(page.getByTestId('plans')).toHaveCount(0);

  await page.getByRole('button', { name: `خرید ${toFa('50')} اعتبار` }).click();
  await payOnFakeGateway(page, 'pay', '۴۹۰٬۰۰۰ تومان');
  await expect(page).toHaveURL(/\/account\/credits\?.*status=paid/);
  await expect(page.getByTestId('wallet-available')).toHaveText(toFa('50'));
  await expectNoHorizontalScroll(page);

  // The storefront header shows the signed-in shopper's own credits.
  const shop = await publishedShop(request);
  await page.goto(`/s/${shop.slug}`);
  await expect(page.getByTestId('shopper-wallet')).toHaveText(`اعتبار: ${toFa('50')}`);
  await expectNoHorizontalScroll(page);
});

test('a visitor who never signed in sees no wallet on the storefront', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const shop = await publishedShop(request);
  const refreshes: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/v1/auth/')) refreshes.push(r.url());
  });
  await page.goto(`/s/${shop.slug}`);
  await expect(page.getByTestId('shop-name')).toBeVisible();
  await expect(page.getByTestId('shopper-wallet')).toHaveCount(0);
  expect(refreshes).toEqual([]);
});
