import { expect } from '@playwright/test';
import { API, expectNoHorizontalScroll, test } from './helpers';
import { consoleAdmin } from './console';
import { type Seller, activeProduct, call, seller } from './storefront-setup';

// phase-2 M2.1: public search across shops. Two shops sell the same garment (same photo); a buyer
// searches in Persian with a price, the admin merges the pair, and the buyer compares both offers
// on the cluster page. Runs on mobile (375px) and desktop.

/** A word no other run uses, so results are this test's own products. */
const tag = () => `zq${Date.now().toString(36)}${String(Math.floor(Math.random() * 1e4))}`;

async function published(request: Parameters<typeof seller>[0]): Promise<Seller> {
  const s = await seller(request);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  return s;
}

/** Waits until the indexer (every 2 s) has made both products searchable. */
async function indexed(request: Parameters<typeof seller>[0], q: string, count: number) {
  await expect
    .poll(
      async () => {
        const res = await request.get(`${API}/v1/public/search`, { params: { q } });
        if (!res.ok()) return -1;
        return ((await res.json()) as { total: number }).total;
      },
      { timeout: 30_000 },
    )
    .toBe(count);
}

test('a buyer searches across shops and compares the offers of one product', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const word = tag();
  const a = await published(request);
  const b = await published(request);
  const pa = await activeProduct(
    request,
    a,
    { title: `مانتو لینن ${word}`, categoryId: 'outer.manteau' },
    [{ colorName: 'آبی', size: 'M', priceRial: '12500000' }],
  );
  const pb = await activeProduct(
    request,
    b,
    { title: `مانتوی لینن ${word}`, categoryId: 'outer.manteau' },
    [{ colorName: 'آبی', size: 'M', priceRial: '11900000' }],
  );
  await indexed(request, word, 2);

  // Home: the search box and the main categories.
  // The page is cached for a minute, so right after the build it may still show the empty catalog.
  await expect(async () => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByTestId('home-categories')).toContainText('رویی', { timeout: 2_000 });
  }).toPass({ timeout: 90_000, intervals: [2_000] });
  await expectNoHorizontalScroll(page);

  // Search in Persian with a price ceiling in words.
  await page.getByLabel('جستجوی پوشاک').fill(`مانتو ${word} زیر دو میلیون`);
  await page.getByRole('button', { name: 'جستجو' }).click();
  await expect(page).toHaveURL(/\/search\?q=/);
  await expect(page.getByTestId('search-understood')).toContainText('دسته: مانتو');
  await expect(page.getByTestId('search-understood')).toContainText('تا ۲٬۰۰۰٬۰۰۰ تومان');
  const hits = page.getByTestId('search-hit');
  await expect(hits).toHaveCount(2);
  await expect(page.getByTestId('search-count')).toHaveText('۲ نتیجه');
  for (const price of await page.getByTestId('search-hit-price').allInnerTexts()) {
    expect(price).not.toMatch(/[0-9]/);
  }
  await expectNoHorizontalScroll(page);

  // A price ceiling below both products finds nothing.
  await page.goto(`/search?q=${encodeURIComponent(`${word} زیر یک میلیون`)}`);
  await expect(page.getByTestId('search-empty')).toBeVisible();

  // A word no product has: the closest products, and the page says they are not an exact match.
  await page.goto(`/search?q=${encodeURIComponent(`مانتو ناموجود${word} زیر دو میلیون`)}`);
  await expect(page.getByTestId('search-closest')).toBeVisible();
  await expect(page.getByTestId('search-hit').first()).toBeVisible();

  // Console: the same photo in two shops is suggested; the admin merges the pair.
  const admin = await page.context().browser()?.newContext();
  if (!admin) throw new Error('no browser');
  const adminPage = await admin.newPage();
  await consoleAdmin(adminPage, 'SUPER_ADMIN');
  await adminPage.goto('/admin/search');
  await adminPage.getByTestId('search-scan').click();
  await expect(adminPage.getByText(/پیشنهاد تازه پیدا شد/)).toBeVisible();
  await adminPage.getByTestId('search-candidate-filter').fill(pa);
  const row = adminPage.getByTestId('search-candidate').filter({ hasText: `مانتوی لینن ${word}` });
  await expect(row).toHaveCount(1);
  await row.getByTestId('search-approve').click();
  await expect(adminPage.getByText('ادغام شد.')).toBeVisible();
  await admin.close();

  // One result now, with two offers; the cluster page lists both, cheapest first.
  await expect
    .poll(
      async () => {
        const res = await request.get(`${API}/v1/public/search`, { params: { q: word } });
        return ((await res.json()) as { items: { offerCount: number }[] }).items.map(
          (i) => i.offerCount,
        );
      },
      { timeout: 30_000 },
    )
    .toEqual([2]);
  await page.goto(`/search?q=${word}`);
  await expect(hits).toHaveCount(1);
  await expect(page.getByTestId('search-hit-offers')).toHaveText('۲ فروشگاه');
  await hits.first().click();
  await expect(page).toHaveURL(/\/p\/[a-z0-9]+$/);
  const offers = page.getByTestId('cluster-offer');
  await expect(offers).toHaveCount(2);
  await expect(page.getByTestId('cluster-offer-price').first()).toHaveText('۱٬۱۹۰٬۰۰۰ تومان');
  await expectNoHorizontalScroll(page);

  // An offer leads to that shop's own product page, where the order happens.
  await offers.first().click();
  await expect(page).toHaveURL(new RegExp(`/s/${b.slug}/p/${pb}$`));
});

test('a category page lists that category across shops', async ({ page, request }) => {
  test.setTimeout(180_000);
  const word = tag();
  const s = await published(request);
  await activeProduct(request, s, { title: `دامن پلیسه ${word}`, categoryId: 'bottom.skirt' }, [
    { colorName: 'کرم', size: 'S', priceRial: '6500000' },
  ]);
  await indexed(request, word, 1);
  await page.goto(`/c/bottom.skirt?q=${word}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('دامن');
  await expect(page.getByTestId('search-hit')).toHaveCount(1);
  await expect(page.getByTestId('search-hit')).toContainText(`دامن پلیسه ${word}`);
  await expectNoHorizontalScroll(page);
  await page.goto('/c/no.such.category');
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('دامن');
});
