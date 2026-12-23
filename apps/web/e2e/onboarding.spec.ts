import { expect } from '@playwright/test';
import { choose, expectNoHorizontalScroll, login, randomPhone, test, toFa } from './helpers';

// 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const uniqueSlug = () => `e2e-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`;

test('a seller creates a shop in under 3 minutes (3-step onboarding)', async ({ page }) => {
  const started = Date.now();
  await login(page);
  await expect(page).toHaveURL(/\/dashboard\/onboarding$/);
  await expect(page.getByTestId('onboarding-step')).toContainText('مرحله ۱ از ۳');
  await expectNoHorizontalScroll(page);

  // Step 1: the slug is suggested from the name and checked live.
  await page.getByLabel('نام فروشگاه').fill('Mezon Roz');
  await expect(page.getByLabel('آدرس فروشگاه')).toHaveValue('mezon-roz');
  const slug = uniqueSlug();
  await page.getByLabel('آدرس فروشگاه').fill('admin');
  await expect(page.locator('form').getByRole('alert')).toContainText('رزرو');
  await page.getByLabel('آدرس فروشگاه').fill(slug);
  await expect(page.getByText('این آدرس آزاد است.')).toBeVisible();
  await page.getByLabel('نام فروشگاه').fill('مزون آزمایشی');
  await page.getByRole('button', { name: 'ساخت فروشگاه' }).click();

  // Step 2: logo and brand color.
  await expect(page.getByTestId('onboarding-step')).toContainText('مرحله ۲ از ۳');
  await page.getByLabel('انتخاب لوگو').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await expect(page.getByAltText('لوگوی فروشگاه')).toHaveAttribute(
    'src',
    /\/public-media\/shops\/.+\/logo\/[0-9a-f]{64}\.png$/,
  );
  await page.getByRole('button', { name: 'ادامه' }).click();

  // Step 3: a WhatsApp channel typed with Persian digits gets a normalized link.
  await expect(page.getByTestId('onboarding-step')).toContainText('مرحله ۳ از ۳');
  await page.getByRole('button', { name: 'افزودن کانال' }).click();
  await page.getByLabel('شماره یا شناسه').fill('۰۹۱۲ ۱۲۳ ۴۵۶۷');
  await expect(page.getByTestId('channel-link')).toHaveText('https://wa.me/989121234567');
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'پایان و رفتن به پنل' }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  const card = page.getByTestId('shop-card');
  await expect(card).toContainText('مزون آزمایشی');
  await expect(card).toContainText(`/s/${slug}`);
  await expect(card).toContainText('پیش‌نویس');
  await expect(card).toContainText('مالک');

  const elapsed = Date.now() - started;
  expect(elapsed, `onboarding took ${String(elapsed)} ms`).toBeLessThan(180_000);
});

test('channels and members can be managed after onboarding', async ({ page }) => {
  await login(page);
  await expect(page).toHaveURL(/\/dashboard\/onboarding$/);
  await page.getByLabel('نام فروشگاه').fill('فروشگاه تنظیمات');
  await page.getByLabel('آدرس فروشگاه').fill(uniqueSlug());
  await expect(page.getByText('این آدرس آزاد است.')).toBeVisible();
  await page.getByRole('button', { name: 'ساخت فروشگاه' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // Channels: add two, an invalid value blocks saving, order and values persist.
  await page.getByRole('link', { name: 'کانال‌های پیام‌رسان' }).first().click();
  await expect(page).toHaveURL(/\/settings\/channels$/);
  await expect(page.getByText('هنوز کانالی اضافه نشده است.')).toBeVisible();
  await page.getByRole('button', { name: 'افزودن کانال' }).click();
  const first = page.getByTestId('channel-row').nth(0);
  await choose(first.getByLabel('پیام‌رسان'), 'TELEGRAM');
  await first.getByLabel('شماره یا شناسه').fill('ab');
  await expect(first.getByRole('alert')).toContainText('معتبر نیست');
  await expect(page.getByRole('button', { name: 'ذخیره' })).toBeDisabled();
  await first.getByLabel('شماره یا شناسه').fill('https://t.me/my_shop');
  await page.getByRole('button', { name: 'افزودن کانال' }).click();
  const second = page.getByTestId('channel-row').nth(1);
  await choose(second.getByLabel('پیام‌رسان'), 'PHONE');
  await second.getByLabel('شماره یا شناسه').fill('021-88776655');
  await second.getByRole('button', { name: 'بالا' }).click();
  await page.getByRole('button', { name: 'ذخیره' }).click();
  await expect(page.getByText('ذخیره شد.')).toBeVisible();

  await page.reload();
  const rows = page.getByTestId('channel-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).getByTestId('channel-link')).toHaveText('tel:+982188776655');
  await expect(rows.nth(1).getByTestId('channel-link')).toHaveText('https://t.me/my_shop');
  await expectNoHorizontalScroll(page);

  // Members: invite by phone; the list shows it in Persian digits with its role.
  await page.getByRole('link', { name: 'اعضا' }).first().click();
  await expect(page).toHaveURL(/\/settings\/members$/);
  const member = randomPhone();
  await page.getByLabel('شماره موبایل').fill(member.local);
  await choose(page.getByLabel('نقش'), 'VIEWER');
  await page.getByRole('button', { name: 'افزودن عضو' }).click();
  const list = page.getByTestId('members');
  await expect(list).toContainText(toFa(member.local));
  await expect(list).toContainText('بیننده');
  expect(await list.innerText()).not.toMatch(/[0-9]/);
  await expectNoHorizontalScroll(page);
});

test('the owner edits shop details in settings and they persist', async ({ page }) => {
  await login(page);
  await expect(page).toHaveURL(/\/dashboard\/onboarding$/);
  await page.getByLabel('نام فروشگاه').fill('فروشگاه ویرایش');
  await page.getByLabel('آدرس فروشگاه').fill(uniqueSlug());
  await expect(page.getByText('این آدرس آزاد است.')).toBeVisible();
  await page.getByRole('button', { name: 'ساخت فروشگاه' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole('link', { name: 'اطلاعات فروشگاه' }).click();
  await expect(page).toHaveURL(/\/settings\/shop$/);
  await page.getByLabel('نام فروشگاه').fill('نام جدید فروشگاه');
  await page.getByLabel('شهر').fill('اصفهان');
  await page.getByLabel('معرفی کوتاه').fill('پوشاک زنانه');
  // The try-on settings form on the same page has its own «ذخیره» (M1.9).
  await page
    .locator('form', { has: page.getByLabel('معرفی کوتاه') })
    .getByRole('button', { name: 'ذخیره' })
    .click();
  await expect(page.getByText('ذخیره شد.')).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('نام فروشگاه')).toHaveValue('نام جدید فروشگاه');
  await expect(page.getByLabel('شهر')).toHaveValue('اصفهان');
  await expect(page.getByLabel('معرفی کوتاه')).toHaveValue('پوشاک زنانه');
  await expectNoHorizontalScroll(page);
  // The side menu, or the bottom bar on a phone (its name for the same page is shorter).
  await page.locator('a[href="/dashboard"]:visible').first().click();
  await expect(page.getByTestId('shop-card')).toContainText('نام جدید فروشگاه');
});
