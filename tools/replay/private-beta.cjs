// Isolated browser check of the owner beta page. Run from apps/web:
//   node ../../tools/replay/private-beta.cjs [origin]
// Every /v1/ request is intercepted: no real session, no photo, no provider call. Passing this
// does not prove a real login. REVIEW_ONLY=1 also checks the refused-output labelling flow.
const { chromium } = require(process.cwd() + '/node_modules/@playwright/test');
const assert = require('node:assert/strict');
const host = process.argv[2] || 'https://stylist.varzeshkar.com';
const pixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const base = { remaining: 30, cap: 30, day: '2026-12-19' };
const stopped = {
  ...base,
  id: '00000000-0000-4000-8000-000000000001',
  status: 'review_unavailable',
  reason: {
    stage: 'review',
    error: 'RATE_LIMITED',
    detail: '429',
    tries: 3,
    seconds: 9.4,
    paid: false,
  },
};
const refused = {
  ...base,
  id: '00000000-0000-4000-8000-000000000002',
  status: 'done',
  expires: Date.now() + 600000,
  results: [
    {
      model: 'nano-banana-3',
      status: 'quality',
      cents: 3,
      seconds: 31.2,
      face: 0.6154,
      color: 1.19,
      failed: ['face_preservation', 'garment_similarity_missing'],
      checks: { face_preservation: 0.6154, color_delta_e: 1.19 },
      signers: ['openai'],
      ...(process.env.REVIEW_ONLY ? { image: pixel, review_only: true } : {}),
    },
  ],
};
(async () => {
  const b = await chromium.launch(
    process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {},
  );
  try {
    for (const viewport of [
      { width: 365, height: 800 },
      { width: 1366, height: 900 },
    ]) {
      for (const state of [stopped, refused]) {
        const page = await b.newPage({ viewport, serviceWorkers: 'block' });
        page.setDefaultTimeout(22000);
        const feedback = [];
        await page.addInitScript(() => localStorage.setItem('stylist.signedIn', '1'));
        await page.route('**/v1/**', (r) => {
          const path = new URL(r.request().url()).pathname;
          let json = {};
          if (path === '/v1/auth/refresh') json = { accessToken: 'test' };
          if (path === '/v1/admin/auth/status') json = { role: 'SUPER_ADMIN', enrolled: true };
          if (path === '/v1/admin/auth/me')
            json = { role: 'SUPER_ADMIN', name: null, userId: 'test', stepUpUntil: null };
          if (path === '/v1/admin/private-beta') json = state;
          if (path === '/v1/admin/private-beta/gallery') json = [];
          if (path === '/v1/admin/private-beta/feedback') {
            feedback.push(r.request().postDataJSON());
            json = { ok: true };
          }
          return r.fulfill({ json });
        });
        await page.goto(host + '/admin/private-beta', { waitUntil: 'domcontentloaded' });
        await page.getByText('نتیجهٔ آخرین درخواست').waitFor();
        if (state === stopped) {
          await page.getByText('سرویس بررسی اولیه در دسترس نبود').waitFor();
          await page.getByText(/مرحله: بررسی اولیهٔ رایگان · علت: محدودیت تعداد درخواست/).waitFor();
          await page.getByText(/۳ تلاش/).waitFor();
        } else {
          await page.getByText(/کنترل‌های ردکننده: شباهت چهره، شباهت لباس \(اجرا نشد\)/).waitFor();
          await page.getByText(/امضای منشأ فایل: OpenAI · سرویس به‌جای مدل درخواستی/).waitFor();
          if (process.env.REVIEW_ONLY) {
            await page.getByText(/فقط برای داوری تو نمایش داده می‌شود/).waitFor();
            assert.ok(await page.getByRole('button', { name: 'تأیید نشده' }).isDisabled());
            await page.getByRole('button', { name: 'ایراد چهره' }).click();
            await page.waitForTimeout(300);
            assert.deepEqual(feedback, [{ id: refused.id, index: 0, value: 'face' }]);
            await page.getByRole('button', { name: 'نتیجهٔ ساخته‌شده با هوش مصنوعی' }).click();
            assert.equal(await page.getByText('دانلود عکس').count(), 0);
          }
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        console.log(viewport.width, state.status, 'OK');
        await page.close();
      }
    }
  } finally {
    await b.close();
  }
})().catch((err) => {
  console.error(err.message.slice(0, 400));
  process.exitCode = 1;
});
