import { type Page, expect } from '@playwright/test';
import { createPrismaClient } from '@stylist/db';
import { t } from '@stylist/i18n';
import {
  choose,
  expectNoHorizontalScroll,
  lastCodeFor,
  type randomPhone,
  test,
  toFa,
} from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

// phase-1 M1.4: storefront pages, order buttons, SEO and the social kit. The seller's catalog is
// set up through the API (the catalog UI has its own E2E); publishing and the share tab go
// through the dashboard UI, and the buyer side through the storefront.

async function loginUi(page: Page, phone: ReturnType<typeof randomPhone>) {
  await page.goto('/login');
  await page.getByLabel('شماره موبایل').fill(phone.local);
  await page.getByRole('button', { name: 'دریافت کد' }).click();
  // Wait for the new code: the outbox still holds the code of the API login until then.
  await expect(page.getByText(/ارسال شد/)).toBeVisible();
  await page.getByLabel('کد تأیید').fill(await lastCodeFor(page.request, phone.e164));
  await page.getByRole('button', { name: 'ورود', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

/** Realistic flat measurements (cm) of one size; L is a little larger than M. */
const MEASURE = (size: string, step: number) =>
  Object.entries({ length: 95, chest_flat: 50, shoulder: 40, sleeve_length: 58 }).map(
    ([key, cm]) => ({ size, key, valueCm: cm + step }),
  );

test('seller publishes the storefront; a buyer filters, opens a product and orders', async ({
  page,
  request,
  context,
}) => {
  test.setTimeout(240_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const s = await seller(request);
  const manteau = await activeProduct(
    request,
    s,
    {
      title: 'مانتو کتان تابستانی',
      categoryId: 'outer.manteau',
      description: 'کتان خنک، مناسب تابستان.',
      modelHeightCm: 170,
    },
    [
      { colorName: 'آبی', size: 'M', priceRial: '12500000' },
      { colorName: 'آبی', size: 'L', priceRial: '13900000' },
      { colorName: 'مشکی', size: 'M', priceRial: '12500000' },
      { colorName: 'مشکی', size: 'L', priceRial: '13900000' },
    ],
    [...MEASURE('M', 0), ...MEASURE('L', 3)],
  );
  await activeProduct(request, s, { title: 'دامن پلیسه', categoryId: 'bottom.skirt' }, [
    { colorName: 'کرم', size: 'S', priceRial: '6500000' },
  ]);

  // Seller: the storefront is a draft until the owner publishes it.
  await loginUi(page, s.phone);
  await page.goto('/dashboard/settings/shop');
  const card = page.getByTestId('storefront-card');
  await expect(card.getByTestId('storefront-status')).toHaveText(
    'ویترین هنوز منتشر نشده و برای خریداران دیده نمی‌شود.',
  );
  await card.getByRole('button', { name: 'انتشار ویترین' }).click();
  await expect(card.getByTestId('storefront-status')).toHaveText('ویترین منتشر شده است.');
  await expectNoHorizontalScroll(page);

  // Buyer: shop page with header, channels and both products, newest first.
  await page.goto(`/s/${s.slug}`);
  await expect(page.getByTestId('shop-name')).toHaveText('مزون رز');
  await expect(page.getByText('مانتو و دامن دوخت تهران')).toBeVisible();
  await expect(page.getByRole('link', { name: 'واتساپ' })).toHaveAttribute(
    'href',
    'https://wa.me/989121234567',
  );
  const cards = page.getByTestId('storefront-product');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText('دامن پلیسه');
  await expect(page).toHaveTitle('مزون رز');
  await expectNoHorizontalScroll(page);

  // Sort: most expensive first; the price is from the lowest variant, in toman.
  await choose(page.getByLabel('مرتب‌سازی'), { label: 'گران‌ترین' });
  await expect(page).toHaveURL(/sort=price_desc/);
  await expect(cards.first()).toContainText('مانتو کتان تابستانی');
  await expect(cards.first().getByTestId('storefront-price')).toHaveText('از ۱٬۲۵۰٬۰۰۰ تومان');

  // Filter: color and price range in the sheet; category chips.
  await page.getByRole('button', { name: 'فیلتر' }).click();
  await choose(page.getByLabel('رنگ'), 'مشکی');
  await page.getByRole('button', { name: 'نمایش نتایج' }).click();
  await expect(page).toHaveURL(/color=/);
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('مانتو کتان تابستانی');
  await page.getByRole('button', { name: /فیلتر/ }).click();
  await page.getByRole('button', { name: 'حذف فیلترها' }).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole('button', { name: 'فیلتر' }).click();
  await page.getByLabel('محدوده قیمت (تومان) تا').fill('۱۰۰۰۰۰۰');
  await page.getByRole('button', { name: 'نمایش نتایج' }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('دامن پلیسه');
  await page.goto(`/s/${s.slug}`);
  await page.getByRole('link', { name: 'مانتو', exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('مانتو کتان تابستانی');

  // Product page.
  await cards.first().click();
  await expect(page).toHaveURL(new RegExp(`/s/${s.slug}/p/${manteau}$`));
  await expect(page.getByTestId('product-title')).toHaveText('مانتو کتان تابستانی');
  await expect(page.getByTestId('product-price')).toHaveText('از ۱٬۲۵۰٬۰۰۰ تومان');
  await expect(page).toHaveTitle('مانتو کتان تابستانی | مزون رز');
  await expect(page.getByTestId('size-verified')).toContainText('اندازه تأییدشده');
  await expect(page.getByTestId('size-table')).toContainText(toFa('98'));
  await expect(page.getByTestId('model-info')).toContainText('قد مدل ۱۷۰ سانتی‌متر');
  await expect(page.getByText('کتان خنک، مناسب تابستان.')).toBeVisible();
  // The AI badge is off by default and these are uploaded photos.
  await expect(page.getByTestId('ai-badge')).toHaveCount(0);
  const main = page.getByTestId('gallery-main');
  await expect(main).toHaveAttribute('srcset', /w400\.webp 400w, .*w1200\.webp 1200w/);
  const blueSrc = await main.getAttribute('src');
  await page.getByRole('button', { name: 'مشکی' }).click();
  await expect(main).not.toHaveAttribute('src', blueSrc ?? '');
  await page.getByRole('button', { name: 'L', exact: true }).click();
  await expect(page.getByTestId('product-price')).toHaveText('۱٬۳۹۰٬۰۰۰ تومان');
  await expectNoHorizontalScroll(page);

  // SEO: canonical, Open Graph image and JSON-LD Product/Offer in rial (Decision Q32).
  const canonical = `http://localhost:3100/s/${s.slug}/p/${manteau}`;
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', canonical);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    /w1200\.webp$/,
  );
  const ld = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}',
  ) as Record<string, unknown>;
  expect(ld).toMatchObject({
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: 'مانتو کتان تابستانی',
    url: canonical,
    offers: {
      '@type': 'AggregateOffer',
      lowPrice: '12500000',
      highPrice: '13900000',
      priceCurrency: 'IRR',
      availability: 'https://schema.org/InStock',
    },
  });
  expect((ld.image as string[]).length).toBe(2);

  // WhatsApp opens with the order text (the link is checked, not followed: it is external).
  const text = `سلام، این محصول را می‌خواهم: مانتو کتان تابستانی — رنگ مشکی — سایز L — ${canonical}`;
  await expect(page.getByTestId('order-WHATSAPP')).toHaveAttribute(
    'href',
    `https://wa.me/989121234567?text=${encodeURIComponent(text)}`,
  );
  // Telegram: the text is copied and a sheet tells the buyer to send it; the click is recorded.
  const intent = page.waitForResponse(
    (r) => r.url().endsWith('/v1/public/order-intents') && r.request().method() === 'POST',
  );
  await page.getByTestId('order-TELEGRAM').click();
  expect((await intent).status()).toBe(201);
  const sheet = page.getByTestId('order-sheet');
  await expect(page.getByRole('heading', { name: 'متن سفارش کپی شد' })).toBeVisible();
  await expect(sheet).toContainText('حالا در تلگرام به فروشگاه بفرستید.');
  // M1.9 task 8: the copied text ends with this order's «سایز مناسب بود؟» link.
  const escaped = text.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
  const withFit = new RegExp(
    `^${escaped}\\nبعد از تحویل: سایز مناسب بود؟ https?://[^/]+/s/[^/]+/fit/[0-9a-f-]{36}$`,
  );
  await expect(sheet.getByTestId('order-text')).toHaveValue(withFit);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(withFit);
  await expect(sheet.getByRole('link', { name: 'باز کردن تلگرام' })).toHaveAttribute(
    'href',
    'https://t.me/maison_rose',
  );
  await page.getByRole('button', { name: 'بستن' }).click();
  await page.getByTestId('order-BALE').click();
  await expect(page.getByTestId('order-sheet')).toContainText('حالا در بله به فروشگاه بفرستید.');
  await expect(page.getByRole('link', { name: 'باز کردن بله' })).toHaveAttribute(
    'href',
    'https://ble.ir/maison_rose',
  );
  await page.getByRole('button', { name: 'بستن' }).click();

  // Sitemap and Persian 404.
  const sitemap = await page.request.get(`/s/${s.slug}/sitemap.xml`);
  expect(sitemap.headers()['content-type']).toContain('application/xml');
  expect(await sitemap.text()).toContain(`<loc>${canonical}</loc>`);
  await page.goto(`/s/${s.slug}/p/no-such-product`);
  await expect(page.getByRole('heading', { name: 'صفحه پیدا نشد' })).toBeVisible();

  // Social kit in the panel: 1:1 and 9:16 images per photo, ready text per messenger.
  await page.goto(`/dashboard/products/${manteau}?tab=share`);
  const kit = page.getByTestId('social-kit');
  await expect(kit.getByTestId('social-image')).toHaveCount(2);
  const square = kit.getByRole('img', { name: 'مربع ۱:۱ ۱' });
  await expect(square).toBeVisible();
  // Visible is not loaded: wait for the image itself (lazy-loaded, from MinIO).
  const size = (img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight];
  await expect.poll(() => square.evaluate(size)).toEqual([1080, 1080]);
  const story = kit.getByRole('img', { name: 'عمودی ۹:۱۶ ۱' });
  await story.scrollIntoViewIfNeeded();
  await expect.poll(() => story.evaluate(size)).toEqual([1080, 1920]);
  await expect(kit.getByTestId('social-text')).toHaveValue(
    'مانتو کتان تابستانی\nقیمت: از ۱٬۲۵۰٬۰۰۰ تومان\nسایزها: M، L\nلینک خرید در بیو',
  );
  await kit.getByRole('tab', { name: 'روبیکا' }).click();
  await expect(kit.getByTestId('social-text')).toHaveValue(
    new RegExp(`سفارش: http://localhost:3100/s/${s.slug}/p/${manteau}$`),
  );
  await kit.getByRole('button', { name: 'کپی متن' }).click();
  await expect(page.getByText('متن کپی شد.')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('a suspended shop shows only the inactive notice; an unknown shop is a Persian 404', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const s = await seller(request);
  await activeProduct(request, s, { title: 'شال نخی', categoryId: 'outer.manteau' }, [
    { colorName: 'سبز', size: 'M', priceRial: '3000000' },
  ]);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  const db = createPrismaClient(process.env.DATABASE_URL ?? '');
  try {
    await db.shop.update({ where: { id: s.shopId }, data: { status: 'SUSPENDED' } });
  } finally {
    await db.$disconnect();
  }
  await page.goto(`/s/${s.slug}`);
  await expect(page.getByRole('heading', { name: 'فروشگاه موقتاً غیرفعال است' })).toBeVisible();
  await expect(page.getByTestId('storefront-product')).toHaveCount(0);
  await expectNoHorizontalScroll(page);

  await page.goto('/s/no-such-shop-xyz');
  await expect(page.getByRole('heading', { name: 'صفحه پیدا نشد' })).toBeVisible();
});

test('the AI badge shows on an AI-generated photo only when the seller turns it on (Decision Q10)', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const s = await seller(request);
  const productId = await activeProduct(
    request,
    s,
    { title: 'بلوز حریر', categoryId: 'outer.manteau' },
    [{ colorName: 'سفید', size: 'M', priceRial: '4000000' }],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  // No studio yet (M1.6): mark the photo as AI-generated directly.
  const db = createPrismaClient(process.env.DATABASE_URL ?? '');
  try {
    await db.media.updateMany({
      where: { shopId: s.shopId, productId },
      data: { aiGenerated: true },
    });
  } finally {
    await db.$disconnect();
  }
  await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}`, {
    showAiBadgeOnProductPhotos: true,
  });
  await page.goto(`/s/${s.slug}/p/${productId}`);
  await expect(page.getByTestId('gallery-main')).toBeVisible();
  await expect(page.getByTestId('ai-badge')).toHaveText(t('storefront.aiBadge'));
});
