// Isolated browser smoke test. Run from apps/web. All /v1/ requests are intercepted.
const { chromium } = require(process.cwd() + '/node_modules/@playwright/test');
const assert = require('node:assert/strict');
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
      const host = 'https://stylist.varzeshkar.com';
      let inspections = 0;
      let memory = { profile: null, revision: null };
      await page.addInitScript(() => localStorage.setItem('stylist.signedIn', '1'));
      await page.route('**/v1/**', (r) => {
        const path = new URL(r.request().url()).pathname;
        let json = {};
        if (path === '/v1/auth/refresh') json = { accessToken: 'test' };
        if (path === '/v1/admin/auth/status') json = { role: 'SUPER_ADMIN', enrolled: true };
        if (path === '/v1/admin/auth/me')
          json = { role: 'SUPER_ADMIN', name: null, userId: 'test', stepUpUntil: null };
        if (path === '/v1/me/style-memory/inspect') {
          inspections++;
          const body = r.request().postDataJSON();
          assert.equal(body.consent, true);
          assert.deepEqual(Object.keys(body).sort(), ['consent', 'image']);
          json = JSON.parse(
            '{"status":"ok","vision":{"pieces":["تی\u200cشرت"],"style":["مینیمال"],"palette":["آبی","مشکی"],"fit":["راسته"],"texture":["مات"],"pattern":["ساده"],"details":["یقه گرد","آستین کوتاه"],"composition":["تک\u200cرنگ"],"occasion":["روزمره"],"season":["بهار"]}}\n',
          );
        }
        if (path === '/v1/me/style-memory') {
          if (r.request().method() === 'PUT')
            memory = {
              ...r.request().postDataJSON(),
              revision: require('node:crypto').randomUUID(),
            };
          json = memory;
        }
        return r.fulfill({ json });
      });
      await page.goto(host + '/stylist#taste', { waitUntil: 'domcontentloaded' });
      await page.locator('#taste textarea').fill('کتان روشن');
      await page.getByRole('button', { name: 'مینیمال', exact: true }).click();
      await page
        .locator('#taste input[type=file]')
        .setInputFiles('../api/tests/fixtures/garment-600x800.jpg');
      await page.locator('#taste img').waitFor();
      const button = page.getByRole('button', { name: 'تحلیل رایگان عکس' });
      assert.ok(await button.isDisabled());
      assert.equal(inspections, 0);
      await page.getByLabel(/اجازه می‌دهم نسخه/).check();
      await button.click();
      await page.getByRole('button', { name: 'تأیید ویژگی‌ها' }).waitFor();
      assert.equal(inspections, 1);
      await page.locator('#taste summary').filter({ hasText: 'سبک' }).last().click();
      await page
        .locator('#taste details details')
        .filter({ hasText: 'سبک' })
        .getByRole('button', { name: 'کلاسیک', exact: true })
        .click();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.getByRole('button', { name: 'تأیید ویژگی‌ها' }).click();
      await page.getByRole('button', { name: 'ذخیره در حساب' }).click();
      await page.getByText('در حسابت ذخیره شد.', { exact: false }).waitFor();
      assert.ok(memory.profile.examples[0].vision.style.includes('کلاسیک'));

      assert.equal(memory.profile.note, 'کتان روشن');
      assert.equal(memory.profile.tags[0], 'مینیمال');
      assert.ok(memory.profile.examples[0].palette.length);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#taste img').waitFor();
      await page.getByText(/مینیمال، کلاسیک/).waitFor();
      assert.equal(inspections, 1);
      assert.equal(await page.locator('#taste textarea').inputValue(), 'کتان روشن');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      console.log(viewport.width, 'style saved, palette, restored');
      await page.goto(host + '/admin/glossary', { waitUntil: 'domcontentloaded' });
      await page.getByLabel('جست‌وجو در واژه‌نامه').fill('فلر');
      await page.getByText('فلر · GPT Image 2.6 Flare', { exact: true }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      console.log(viewport.width, 'glossary filter OK');
      await page.close();
    }
  } finally {
    await b.close();
  }
})().catch((err) => {
  console.error(err.message.slice(0, 350));
  process.exitCode = 1;
});
