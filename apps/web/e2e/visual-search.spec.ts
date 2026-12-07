import { expect } from '@playwright/test';
import { API, expectNoHorizontalScroll, test } from './helpers';
import { uniqueImage } from './png';
import { type Seller, activeProduct, call, seller } from './storefront-setup';

// phase-2 M2.2: visual search. Two shops sell the same garment (same photo, different prices). A
// buyer searches with that photo and finds both; «شبیه این» and «همین را ارزان‌تر» from the
// results; feedback with a coded reason. Works with SigLIP (model files present) or the
// FakeEmbedder (CI without them). Runs on mobile (375px) and desktop.

const tag = () => `vq${Date.now().toString(36)}${String(Math.floor(Math.random() * 1e4))}`;

async function published(request: Parameters<typeof seller>[0]): Promise<Seller> {
  const s = await seller(request);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  return s;
}

test('a buyer finds a garment by its photo, then the same one cheaper', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const word = tag();
  const photo = uniqueImage();
  const a = await published(request);
  const b = await published(request);
  const pa = await activeProduct(
    request,
    a,
    { title: `بلوز طرح‌دار ${word}`, categoryId: 'top.blouse' },
    [{ colorName: 'سفید', size: 'M', priceRial: '9000000' }],
    [],
    [photo],
  );
  const pb = await activeProduct(
    request,
    b,
    { title: `بلوز طرح‌دار ارزان ${word}`, categoryId: 'top.blouse' },
    [{ colorName: 'سفید', size: 'M', priceRial: '7500000' }],
    [],
    [photo],
  );
  // The worker embeds both images; the indexer writes the vectors (every 2 s).
  await expect
    .poll(
      async () => {
        const res = await request.get(`${API}/v1/public/products/${pa}/similar`);
        if (!res.ok()) return [];
        return ((await res.json()) as { items: { productId: string }[] }).items.map(
          (i) => i.productId,
        );
      },
      { timeout: 90_000 },
    )
    .toContain(pb);

  // From the search box to the photo search page.
  await page.goto('/');
  await page.getByTestId('visual-link').click();
  await expect(page).toHaveURL(/\/visual$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('جستجو با عکس');
  await expect(page.getByText(/بلافاصله بعد از بررسی پاک می‌شود/)).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.getByTestId('visual-file').setInputFiles({
    name: 'screenshot.png',
    mimeType: 'image/png',
    buffer: photo,
  });
  await expect(page.getByTestId('visual-feedback')).toBeVisible({ timeout: 60_000 });
  // The category is the model's estimate of an abstract test image (SigLIP may call it a skirt):
  // the shopper removes it, as the chip offers.
  const chip = page.getByTestId('visual-category');
  if ((await chip.count()) > 0 && (await chip.getAttribute('aria-pressed')) === 'true') {
    await chip.click();
    await expect(chip).toHaveText('همه دسته‌ها');
  }
  const results = page.getByTestId('visual-results');
  // Both offers of the same photo come first (one result per cluster: not merged here).
  await expect
    .poll(async () =>
      (await results.getByTestId('search-hit').allInnerTexts()).slice(0, 2).join(' '),
    )
    .toContain(word);
  for (const price of await results.getByTestId('search-hit-price').allInnerTexts()) {
    expect(price).not.toMatch(/[0-9]/);
  }
  await expectNoHorizontalScroll(page);

  // Feedback: not helpful, with a coded reason.
  const feedback = page.getByTestId('visual-feedback');
  await feedback.getByRole('button', { name: 'نه' }).click();
  await feedback.getByRole('button', { name: 'شبیه نیست' }).click();
  await feedback.getByRole('button', { name: 'ارسال' }).click();
  await expect(page.getByText('ممنون از بازخوردتان.')).toBeVisible();

  // «شبیه این» from a text search result, then «همین را ارزان‌تر».
  await page.goto(`/similar/${pa}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('شبیه');
  await expect(page.getByTestId('similar-results')).toContainText(`ارزان ${word}`);
  await page.getByRole('link', { name: 'همین را ارزان‌تر' }).click();
  await expect(page).toHaveURL(/mode=cheaper/);
  // Contains, not first: abstract test images of earlier runs may be as close and as cheap.
  await expect(page.getByTestId('similar-results')).toContainText(`ارزان ${word}`);
  await expect(page.getByTestId('similar-results')).not.toContainText(`بلوز طرح‌دار ${word}`);
  await expectNoHorizontalScroll(page);

  // Nothing is cheaper than the cheapest.
  await page.goto(`/similar/${pb}?mode=cheaper`);
  await expect(page.getByTestId('similar-empty')).toBeVisible();

  // Never on the seller's own storefront (ADR 0021 decision 7).
  await page.goto(`/s/${a.slug}/p/${pa}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('همین را ارزان‌تر')).toHaveCount(0);
  await expect(page.getByText('شبیه این')).toHaveCount(0);
});
