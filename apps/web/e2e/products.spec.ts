import { readFileSync } from 'node:fs';
import path from 'node:path';
import { type Page, expect } from '@playwright/test';
import { expectNoHorizontalScroll, login, test, toFa } from './helpers';

const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, 'fixtures', name));
const uniqueSlug = () => `e2e-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`;

/** New seller with a shop, onboarding skipped; ends on /dashboard. */
async function sellerWithShop(page: Page): Promise<void> {
  await login(page);
  await expect(page).toHaveURL(/\/dashboard\/onboarding$/);
  await page.getByLabel('نام فروشگاه').fill('فروشگاه کاتالوگ');
  await page.getByLabel('آدرس فروشگاه').fill(uniqueSlug());
  await expect(page.getByText('این آدرس آزاد است.')).toBeVisible();
  await page.getByRole('button', { name: 'ساخت فروشگاه' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function newProduct(page: Page, title: string, category: string): Promise<void> {
  await page.getByRole('link', { name: 'محصولات' }).first().click();
  await expect(page).toHaveURL(/\/dashboard\/products$/);
  await page.getByRole('link', { name: 'محصول جدید' }).click();
  await page.getByLabel('عنوان محصول').fill(title);
  await page.getByLabel('دسته').selectOption({ label: category });
  await page.getByRole('button', { name: 'ساخت محصول' }).click();
  await expect(page).toHaveURL(/\/dashboard\/products\/[^/?]+\?tab=variants$/);
  await expect(page.getByTestId('product-title')).toHaveText(title);
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

test('a seller adds a 3 colors × 4 sizes product with full measurements in under 5 minutes', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const started = Date.now();
  await sellerWithShop(page);
  await newProduct(page, 'مانتو کتان تابستانی', 'مانتو');
  await expect(page.getByTestId('product-status')).toHaveText('پیش‌نویس');

  // Variants: colors and quick sizes build the whole matrix with one default price.
  const color = page.getByPlaceholder('مثلاً مشکی');
  for (const c of ['آبی', 'مشکی', 'قرمز']) {
    await color.fill(c);
    await color.press('Enter');
  }
  for (const s of ['S', 'M', 'L', 'XL']) {
    await page.getByRole('button', { name: s, exact: true }).click();
  }
  await page.getByLabel('قیمت پیش‌فرض (تومان)').fill('۱٬۲۵۰٬۰۰۰');
  await page.getByRole('button', { name: 'ساخت همه ترکیب‌ها' }).click();
  await expect(page.getByTestId('variant-row')).toHaveCount(12);
  await expect(page.getByTestId('variant-count')).toHaveText(`${toFa('12')} تنوع`);
  await page.getByLabel('قیمت (تومان) قرمز XL').fill('۱۳۹۰۰۰۰');
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'ذخیره' }).click();
  await expect(page.getByText('تنوع‌ها ذخیره شد.')).toBeVisible();

  // Measurements: every key × size, typed with Persian digits; out-of-range blocks saving.
  await tab(page, 'ابعاد');
  const sections = page.getByTestId('measurement-key');
  await expect(sections.first()).toBeVisible();
  const keyCount = await sections.count();
  expect(keyCount).toBeGreaterThan(0);
  for (let k = 0; k < keyCount; k++) {
    const inputs = sections.nth(k).locator('input');
    await expect(inputs).toHaveCount(4);
    for (let i = 0; i < 4; i++) await inputs.nth(i).fill(toFa(String(40 + k * 10 + i * 2)));
  }
  const firstCell = sections.first().locator('input').first();
  await firstCell.fill('۹۹۹');
  await expect(sections.first().getByRole('alert')).toContainText('باید بین');
  await expect(page.getByRole('button', { name: 'ذخیره' })).toBeDisabled();
  await firstCell.fill('۴۰');
  await page.getByLabel('با متر اندازه گرفتم').check();
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'ذخیره' }).click();
  await expect(page.getByText('ابعاد ذخیره شد.')).toBeVisible();
  await expect(page.getByTestId('health')).toContainText('اندازه تأییدشده');
  await expect(page.getByTestId('health-todo')).not.toContainText('ابعاد همه سایزها');

  // The data persists across a reload.
  await page.reload();
  await expect(sections.first().locator('input').first()).toHaveValue('۴۰');
  await tab(page, 'تنوع‌ها');
  await expect(page.getByTestId('variant-row')).toHaveCount(12);
  await expect(page.getByLabel('قیمت (تومان) قرمز XL')).toHaveValue('۱۳۹۰۰۰۰');

  const elapsed = Date.now() - started;
  expect(elapsed, `product entry took ${String(elapsed)} ms`).toBeLessThan(300_000);
});

test('10 images upload at once; a corrupt one is rejected with a Persian message', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await sellerWithShop(page);
  await newProduct(page, 'پیراهن نخی', 'مانتو');
  const color = page.getByPlaceholder('مثلاً مشکی');
  for (const c of ['آبی', 'مشکی']) {
    await color.fill(c);
    await color.press('Enter');
  }
  await page.getByRole('button', { name: 'M', exact: true }).click();
  await page.getByLabel('قیمت پیش‌فرض (تومان)').fill('۸۵۰۰۰۰');
  await page.getByRole('button', { name: 'ساخت همه ترکیب‌ها' }).click();
  await page.getByRole('button', { name: 'ذخیره' }).click();
  await expect(page.getByText('تنوع‌ها ذخیره شد.')).toBeVisible();

  await tab(page, 'تصاویر');
  const good = [
    { name: 'blue.jpg', mimeType: 'image/jpeg', buffer: fixture('garment-blue.jpg') },
    { name: 'black.jpg', mimeType: 'image/jpeg', buffer: fixture('garment-black.jpg') },
    { name: 'red.png', mimeType: 'image/png', buffer: fixture('garment-red.png') },
  ];
  const files = Array.from({ length: 10 }, (_, i) => {
    const f = good[i % good.length];
    if (!f) throw new Error('unreachable');
    return { ...f, name: `${String(i)}-${f.name}` };
  });
  files.push({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: fixture('corrupt.jpg') });
  await page.getByLabel('افزودن تصویر').setInputFiles(files);

  const tiles = page.getByTestId('image-tile');
  await expect(tiles).toHaveCount(11);
  await expect(tiles.and(page.locator('[data-status=APPROVED]'))).toHaveCount(10, {
    timeout: 120_000,
  });
  const rejected = tiles.and(page.locator('[data-status=error]'));
  await expect(rejected).toHaveCount(1);
  await expect(rejected.getByRole('alert')).toContainText('رد شد');
  await expect(rejected.getByRole('alert')).not.toContainText(/[A-Z_]{5,}/);
  await expectNoHorizontalScroll(page);

  // Colors per image; the rejected tile can be removed.
  await page.getByLabel(`رنگ تصویر ${toFa('1')}`, { exact: true }).selectOption('آبی');
  await page.getByLabel(`رنگ تصویر ${toFa('2')}`, { exact: true }).selectOption('مشکی');
  await rejected.getByRole('button', { name: /حذف/ }).click();
  await expect(tiles).toHaveCount(10);

  // After a reload the 10 approved images are still there, in order, with their colors.
  await page.reload();
  await expect(tiles).toHaveCount(10);
  await expect(page.getByLabel(`رنگ تصویر ${toFa('1')}`, { exact: true })).toHaveValue('آبی');
  await expect(page.getByTestId('health-todo')).not.toContainText('حداقل دو تصویر');
});

test('CSV import creates products and reports row errors in Persian', async ({ page }) => {
  await sellerWithShop(page);
  await page.getByRole('link', { name: 'محصولات' }).first().click();
  await page.getByRole('link', { name: 'ورود از CSV' }).click();
  await expect(page).toHaveURL(/\/dashboard\/products\/import$/);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'دانلود قالب CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);

  const csv = [
    'title,category,gender,color,size,price_toman,m_waist_flat',
    'شلوار جین راسته,bottom.jeans,FEMALE,آبی,38,950000,36',
    'شلوار جین راسته,bottom.jeans,FEMALE,آبی,40,950000,38',
    'شلوار جین راسته,bottom.jeans,FEMALE,مشکی,38,980000,36',
    'دامن پلیسه,bottom.skirt,FEMALE,کرم,M,650000,',
    'محصول ناقص,no.such,FEMALE,قرمز,M,10,',
  ].join('\n');
  await page.getByLabel('انتخاب فایل CSV').setInputFiles({
    name: 'products.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`\uFEFF${csv}\n`),
  });
  await expect(page.getByTestId('csv-file-name')).toHaveText('products.csv');
  await page.getByRole('button', { name: 'ورود محصولات' }).click();
  await expect(page.getByText(`${toFa('2')} محصول ساخته شد (${toFa('4')} سطر)`)).toBeVisible();
  await expect(page.getByText(`${toFa('1')} محصول به خاطر خطا وارد نشد`)).toBeVisible();
  await expect(page.getByText(`سطر ${toFa('6')} · ستون category`)).toBeVisible();
  await expect(page.getByText('دسته شناخته نشد.')).toBeVisible();
  await expectNoHorizontalScroll(page);

  // The imported products are drafts in the list; search filters by title.
  await page.getByRole('link', { name: 'بازگشت به محصولات' }).click();
  const rows = page.getByTestId('product-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('پیش‌نویس');
  await page.getByLabel('جستجو در عنوان').fill('دامن');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('دامن پلیسه');
  await expectNoHorizontalScroll(page);
});
