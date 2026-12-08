import { readFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { type Page, expect } from '@playwright/test';
import { API, expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/* M2.7 (ADR 0026): the seller's integrations page — an inbound Google Merchant feed from a local
   site, the public feed export, an API key shown once, a webhook with a test delivery to a local
   receiver, and a site for widget v2 with its install snippet. No internet. */

const FIX = path.resolve(import.meta.dirname, '../../api/tests/fixtures');
const uniqueSlug = () =>
  `int-${Date.now().toString(36)}-${String(Math.floor(Math.random() * 1e4))}`;

/** The seller's own site: the feed, its product photos and a webhook receiver. */
async function sellerSite(): Promise<{
  base: string;
  hooks: string[];
  close: () => Promise<void>;
}> {
  const images: Record<string, Buffer> = {
    '/img/garment-1200x1600.jpg': readFileSync(path.join(FIX, 'garment-1200x1600.jpg')),
    '/img/garment-600x800.jpg': readFileSync(path.join(FIX, 'garment-600x800.jpg')),
  };
  const hooks: string[] = [];
  let base = '';
  const server: Server = createServer((req, res) => {
    const url = req.url ?? '/';
    const img = images[url];
    if (img) {
      res.writeHead(200, { 'content-type': 'image/jpeg' }).end(img);
      return;
    }
    if (url === '/feed.xml') {
      const xml = readFileSync(path.join(FIX, 'feeds/merchant.xml'), 'utf8').replaceAll(
        '{{BASE}}',
        `${base}/img`,
      );
      res.writeHead(200, { 'content-type': 'application/xml' }).end(xml);
      return;
    }
    if (url === '/hooks' && req.method === 'POST') {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString('utf8')));
      req.on('end', () => {
        hooks.push(body);
        res.writeHead(200).end('ok');
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return {
    base,
    hooks,
    close: () =>
      new Promise<void>((r) =>
        server.close(() => {
          r();
        }),
      ),
  };
}

async function newShop(page: Page): Promise<void> {
  await login(page);
  await expect(page).toHaveURL(/\/dashboard\/onboarding$/);
  await page.getByLabel('نام فروشگاه').fill('فروشگاه یکپارچه');
  await page.getByLabel('آدرس فروشگاه').fill(uniqueSlug());
  await expect(page.getByText('این آدرس آزاد است.')).toBeVisible();
  await page.getByRole('button', { name: 'ساخت فروشگاه' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test('feed in and out, API key, webhook test and widget snippet', async ({ page, request }) => {
  test.setTimeout(180_000);
  const site = await sellerSite();
  try {
    await newShop(page);
    await page.getByRole('link', { name: 'یکپارچگی‌ها' }).click();
    await expect(page).toHaveURL(/\/dashboard\/integrations$/);
    await expect(page.getByRole('heading', { name: 'یکپارچگی‌ها' })).toBeVisible();

    // Inbound feed: save, run, the run's counts and the feed's categories to map.
    await page.getByTestId('feed-url').fill(`${site.base}/feed.xml`);
    await page.getByTestId('feed-save').click();
    await expect(page.getByTestId('feed-status')).toHaveText('فعال');
    await page.getByTestId('feed-run').click();
    await expect(page.getByTestId('feed-runs')).toContainText('موفق', { timeout: 60_000 });
    await expect(page.getByTestId('feed-categories')).toContainText('پوشاک زنانه');

    // Outbound feed.
    await page.getByTestId('tab-feedOut').click();
    // A controlled checkbox: it turns on once the API answers.
    await page.getByTestId('feed-export-toggle').click();
    await expect(page.getByTestId('feed-export-toggle')).toBeChecked();
    await expect(page.getByTestId('feed-export-links')).toContainText('/google.xml');

    // API key: shown once, then only its prefix.
    await page.getByTestId('tab-apiKeys').click();
    await page.getByTestId('api-key-name').fill('حسابداری');
    await page.getByTestId('api-key-create').click();
    const secret = (await page.getByTestId('api-key-secret').textContent()) ?? '';
    expect(secret).toMatch(/^sk_live_/);
    await expect(page.getByTestId('api-key-list')).toContainText('حسابداری');
    await expect(page.getByTestId('api-key-list')).not.toContainText(secret);

    // M3.5: a sandbox key, a v2 call with it, and the call in the usage report.
    await page.getByTestId('api-key-name').fill('سندباکس');
    await page.getByTestId('api-key-mode').getByLabel('آزمایشی (Sandbox)').check();
    await page.getByTestId('api-key-create').click();
    await expect(page.getByTestId('api-key-secret')).toContainText('sk_test_');
    const sandbox = (await page.getByTestId('api-key-secret').textContent()) ?? '';
    await expect(page.getByTestId('api-key-test-badge')).toHaveCount(1);
    const me = await request.get(`${API}/v2/me`, {
      headers: { authorization: `Bearer ${sandbox}` },
    });
    expect(((await me.json()) as { mode: string }).mode).toBe('TEST');
    await page.getByTestId('api-usage').getByRole('button', { name: 'نمایش' }).click();
    await expect(page.getByTestId('api-usage-row')).toContainText('کاتالوگ و حساب');
    await expect(page.getByTestId('api-usage-total')).toContainText('۰');

    // Webhook and a test delivery to the receiver.
    await page.getByTestId('tab-webhooks').click();
    await page.getByTestId('webhook-url').fill(`${site.base}/hooks`);
    await page.getByTestId('webhook-create').click();
    await expect(page.getByTestId('webhook-secret')).toContainText('whsec_');
    await page.getByRole('button', { name: 'ارسال آزمایشی' }).click();
    await expect(page.getByTestId('webhook-deliveries')).toContainText('تحویل شد');
    expect(site.hooks.some((h) => h.includes('"event":"ping"'))).toBe(true);

    // Widget: a site and its snippet.
    await page.getByTestId('tab-widget').click();
    await page.getByTestId('site-origin').fill('https://shop.example.ir/products');
    await page.getByTestId('site-add').click();
    await expect(page.getByTestId('site-list')).toContainText('https://shop.example.ir');
    await expect(page.getByTestId('site-snippet')).toContainText('data-stylist-product');

    await page.setViewportSize({ width: 375, height: 800 });
    await expectNoHorizontalScroll(page);
  } finally {
    await site.close();
  }
});

test('widget v2 on the seller site opens the size chart; another origin gets nothing', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const s = await seller(request);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  const productId = await activeProduct(
    request,
    s,
    { title: 'مانتو کتان جلوباز', categoryId: 'top.shirt' },
    [{ colorName: 'کرم', size: 'M', priceRial: '28900000' }],
    [{ size: 'M', key: 'length', valueCm: 98 }],
  );
  // The seller's own shop page on another origin, with the widget snippet.
  let html = '';
  const server: Server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  try {
    const site = await call<{ publicKey: string }>(
      request,
      s.token,
      'POST',
      `/v1/shops/${s.shopId}/sites`,
      { origin },
    );
    const webBase = 'http://localhost:3100';
    html = `<!doctype html><html lang="fa" dir="rtl"><body><h1>فروشگاه من</h1>
<div data-stylist-product="${productId}" data-stylist-key="${site.publicKey}"></div>
<script src="${webBase}/v1/public/widget/v2.js" async></script></body></html>`;
    await page.goto(origin);
    await page.getByRole('button', { name: 'جدول سایز' }).click();
    const frame = page.frameLocator('#stylist-w2 iframe');
    await expect(frame.getByTestId('size-table')).toContainText('۹۸');
    await frame.getByRole('button', { name: 'بستن' }).click();
    await expect(page.locator('#stylist-w2')).toHaveCount(0);

    // The embed page refuses to be framed by an origin that is not registered.
    const res = await request.get(`${webBase}/embed/size/${site.publicKey}/${productId}`);
    expect(res.headers()['content-security-policy']).toContain(`frame-ancestors ${origin}`);
    const other = await request.get(`${webBase}/embed/size/pk_unknownkey0000/${productId}`);
    expect(other.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  } finally {
    await new Promise<void>((r) =>
      server.close(() => {
        r();
      }),
    );
  }
});
