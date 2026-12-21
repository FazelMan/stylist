// Isolated browser check of the feature switches page (ADR 0074). Run from apps/web:
//   node ../../tools/replay/admin-features.cjs [origin]
// Every /v1/ request is intercepted: no real session and no real change. Passing this does not
// prove a real login or that the server stored anything.
const { chromium } = require(process.cwd() + '/node_modules/@playwright/test');
const assert = require('node:assert/strict');
const host = process.argv[2] || 'https://stylist.varzeshkar.com';

const feature = (key, title, readiness, extra = {}) => ({
  key,
  title,
  targets: ['SHOP'],
  readiness,
  enforced: true,
  detail: 'شرح آزمایشی',
  missing: readiness === 'READY' ? [] : ['مورد ناقص آزمایشی'],
  defaultOn: readiness === 'READY',
  globalOn: readiness === 'READY',
  globalSet: false,
  ...extra,
});
const view = (switches) => ({
  features: [
    feature('studio.dress', 'لباس روی مدل (استودیو)', 'BETA'),
    feature('tryon', 'پرو مجازی خریدار', 'NOT_READY', { targets: ['SHOP', 'USER'] }),
    feature('publicSearch', 'جستجوی عمومی', 'READY', { targets: [] }),
    feature('stylist', 'استایلیست', 'READY', { targets: ['USER'], enforced: false }),
  ],
  shops: [
    {
      id: 'shop-1',
      name: 'فروشگاه آزمایشی',
      switches,
      effective: { 'studio.dress': switches['studio.dress'] ?? false, tryon: false },
    },
  ],
  users: [],
  canEdit: true,
});

(async () => {
  const b = await chromium.launch(
    process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {},
  );
  try {
    for (const viewport of [
      { width: 365, height: 800 },
      { width: 1366, height: 900 },
    ]) {
      const page = await b.newPage({ viewport, serviceWorkers: 'block' });
      page.setDefaultTimeout(22000);
      const changes = [];
      let switches = {};
      await page.addInitScript(() => localStorage.setItem('stylist.signedIn', '1'));
      await page.route('**/v1/**', (r) => {
        const path = new URL(r.request().url()).pathname;
        let json = {};
        if (path === '/v1/auth/refresh') json = { accessToken: 'test' };
        if (path === '/v1/admin/auth/status') json = { role: 'SUPER_ADMIN', enrolled: true };
        if (path === '/v1/admin/auth/me')
          json = { role: 'SUPER_ADMIN', name: null, userId: 'test', stepUpUntil: null };
        if (path === '/v1/admin/features') {
          if (r.request().method() === 'PUT') {
            const body = r.request().postDataJSON();
            changes.push(body);
            switches = { ...switches, [body.feature]: body.enabled };
          }
          json = view(switches);
        }
        return r.fulfill({ json });
      });
      await page.goto(host + '/admin/features', { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: 'مدیریت قابلیت‌ها' }).waitFor();
      await page.getByText('آزمایشی', { exact: true }).first().waitFor();
      await page.getByText('ناقص', { exact: true }).first().waitFor();
      await page.getByText('این کلید هنوز به سرور متصل نیست').waitFor();
      await page.getByTestId('shop-studio.dress').getByRole('radio', { name: 'روشن' }).click();
      await page.getByText('ذخیره شد').waitFor();
      assert.deepEqual(changes, [
        { feature: 'studio.dress', target: { kind: 'SHOP', id: 'shop-1' }, enabled: true },
      ]);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      console.log(viewport.width, 'OK');
      await page.close();
    }
  } finally {
    await b.close();
  }
})().catch((err) => {
  console.error(err.message.slice(0, 400));
  process.exitCode = 1;
});
