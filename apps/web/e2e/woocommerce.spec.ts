import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type Page, expect } from '@playwright/test';
import { API, expectNoHorizontalScroll, login, test } from './helpers';

/* M1.10: the seller connects a WooCommerce store from the panel (pairing code → wc-auth
   callback → handshake), sees its status and sync runs, and disconnects. */

const uniqueSlug = () =>
  `woo-${Date.now().toString(36)}-${String(Math.floor(Math.random() * 1e4))}`;
const KEY = 'ck_e2e_0123456789abcdef';
const SECRET = 'cs_e2e_0123456789abcdef';

/** The smallest WooCommerce site the platform needs: keys check, handshake, one product page. */
async function fakeWoo(): Promise<{ url: string; close: () => Promise<void> }> {
  const auth = `Basic ${Buffer.from(`${KEY}:${SECRET}`).toString('base64')}`;
  const server: Server = createServer((req, res) => {
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(body));
    };
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/wp-json/wc-fashion-ai/v1/handshake') {
      req.resume();
      json(200, { ok: true, pluginVersion: '0.1.0' });
      return;
    }
    if (req.headers.authorization !== auth) {
      json(401, { code: 'unauthorized' });
      return;
    }
    if (url.pathname === '/wp-json/wc/v3/settings/general/woocommerce_currency') {
      json(200, { id: 'woocommerce_currency', value: 'IRT' });
      return;
    }
    if (url.pathname === '/wp-json/wc/v3/products') {
      json(
        200,
        [
          {
            id: 7,
            name: 'پیراهن بدون نگاشت',
            regular_price: '1000000',
            categories: [{ id: 3, name: 'x' }],
          },
        ],
        { 'x-wp-totalpages': '1' },
      );
      return;
    }
    json(404, { code: 'rest_no_route' });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    close: () => new Promise<void>((r) => server.close(() => { r(); })),
  };
}

async function newShop(page: Page): Promise<void> {
  await login(page);
  await expect(page).toHaveURL(/\/dashboard\/onboarding$/);
  await page.getByLabel('نام فروشگاه').fill('فروشگاه ووکامرسی');
  await page.getByLabel('آدرس فروشگاه').fill(uniqueSlug());
  await expect(page.getByText('این آدرس آزاد است.')).toBeVisible();
  await page.getByRole('button', { name: 'ساخت فروشگاه' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test('connect WooCommerce with a pairing code, see the sync run, disconnect', async ({ page }) => {
  const woo = await fakeWoo();
  try {
    await newShop(page);
    await page.getByRole('link', { name: 'اتصال ووکامرس' }).click();
    await expect(page).toHaveURL(/\/dashboard\/integrations\/woocommerce$/);
    await expect(page.getByRole('heading', { name: 'اتصال ووکامرس' })).toBeVisible();
    await expect(page.getByText('مراحل اتصال')).toBeVisible();
    await expectNoHorizontalScroll(page);

    await page.getByRole('button', { name: 'ساخت کد اتصال' }).click();
    const code = (await page.getByTestId('pairing-code').textContent()) ?? '';
    expect(code).toMatch(/^[A-Z0-9]{8}$/);
    await expect(page.getByText('منتظر تأیید در وردپرس…')).toBeVisible();
    await expectNoHorizontalScroll(page);

    // What WooCommerce does after the seller approves in WordPress (wc-auth callback_url).
    const res = await page.request.post(
      `${API}/v1/integrations/woocommerce/callback?site=${encodeURIComponent(woo.url)}`,
      {
        data: {
          key_id: 1,
          user_id: code,
          consumer_key: KEY,
          consumer_secret: SECRET,
          key_permissions: 'read_write',
        },
      },
    );
    expect(res.status()).toBe(200);

    // The page notices the connection by itself.
    await expect(page.getByTestId('woo-status')).toHaveText('فعال', { timeout: 15_000 });
    await expect(page.getByTestId('woo-site')).toHaveText(woo.url);
    await expect(page.getByText('تومان')).toBeVisible();
    await expect(page.getByText(/هنوز هیچ دسته‌ای نگاشت نشده/)).toBeVisible();
    await expect(page.getByTestId('woo-runs')).toContainText('موفق', { timeout: 15_000 });
    await expect(page.getByTestId('woo-runs')).toContainText('بدون نگاشت دسته: ۱');
    await expectNoHorizontalScroll(page);

    await page.getByRole('button', { name: 'همگام‌سازی کامل' }).click();
    await expect(page.getByText('همگام‌سازی کامل شروع شد.')).toBeVisible();

    await page.getByRole('button', { name: 'قطع اتصال' }).click();
    await expect(page.getByRole('dialog')).toContainText('محصولات همگام‌شده در پلتفرم می‌مانند');
    await page.getByRole('dialog').getByRole('button', { name: 'قطع اتصال' }).click();
    await expect(page.getByText('اتصال قطع شد.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'ساخت کد اتصال' })).toBeVisible();
  } finally {
    await woo.close();
  }
});
