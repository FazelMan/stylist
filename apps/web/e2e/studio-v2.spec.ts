import { expect } from '@playwright/test';
import { t } from '@stylist/i18n';
import { allowFeatures } from './console';
import { choose, expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, fixture, seller } from './storefront-setup';

/*
 * M2.5 (ADR 0024), FakeAdapter in the worker: a new studio tool (garment extraction), a batch
 * over a collection with «approve all», and the crop / social template editor. The welcome grant
 * (30 credits) pays 5 + 6 + 6 + 2 × 4.
 */
const BIG = fixture('garment-1200x1600.jpg');

test('studio v2: extraction, restyle, rack, a collection batch with approve all, social templates', async ({
  page,
  request,
}) => {
  test.setTimeout(360_000);
  const s = await seller(request);
  await allowFeatures(request, s, 'studio.tools', 'studio.restyle', 'studio.rack');
  const a = await activeProduct(
    request,
    s,
    { title: 'پیراهن کتان', categoryId: 'top.shirt' },
    [{ colorName: 'سفید', size: 'M', priceRial: '9000000', compareAtRial: '12000000' }],
    [],
    undefined,
    [BIG],
  );
  const b = await activeProduct(
    request,
    s,
    { title: 'شلوار جین', categoryId: 'bottom.jeans' },
    [{ colorName: 'آبی', size: '38', priceRial: '11000000' }],
    [],
    undefined,
    [BIG],
  );

  await login(page, s.phone);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/dashboard/studio');

  // Garment extraction: cost 5, coded style.
  await page.getByTestId('studio-tool-GARMENT_EXTRACT').click();
  await choose(page.getByTestId('studio-product'), a);
  await choose(page.getByTestId('studio-extract-style'), 'FLAT');
  await page.getByTestId('studio-check').click();
  await expect(page.getByTestId('studio-precheck')).toContainText('۵');
  await page.getByTestId('studio-create').click();
  const job = page.getByTestId('studio-job').first();
  await expect(job.getByTestId('studio-output')).toBeVisible({ timeout: 90_000 });
  await expect(job).toContainText(t('studio.tools.GARMENT_EXTRACT'));
  await expectNoHorizontalScroll(page);

  // Restyle: the product photo, a new pose and a scene, by code (cost 6).
  await page.getByTestId('studio-tool-RESTYLE').click();
  await choose(page.getByTestId('studio-product'), a);
  await expect(page.getByTestId('studio-source-images').getByRole('button')).toHaveCount(1);
  await choose(page.getByTestId('studio-pose'), 'WALKING');
  await choose(page.getByTestId('studio-backdrop'), 'CAFE');
  await page.getByTestId('studio-check').click();
  await expect(page.getByTestId('studio-precheck')).toContainText('۶');
  await page.getByTestId('studio-create').click();
  await expect(
    page
      .getByTestId('studio-job')
      .filter({ hasText: t('studio.tools.RESTYLE') })
      .getByTestId('studio-output'),
  ).toBeVisible({ timeout: 90_000 });

  // Rack: both products on one rack (cost 6).
  await page.getByTestId('studio-tool-RACK').click();
  const rack = page.getByTestId('studio-rack-products');
  await rack.getByLabel('پیراهن کتان').check();
  await rack.getByLabel('شلوار جین').check();
  await page.getByTestId('studio-check').click();
  await expect(page.getByTestId('studio-precheck')).toContainText('۶');
  await page.getByTestId('studio-create').click();
  await expect(
    page
      .getByTestId('studio-job')
      .filter({ hasText: t('studio.tools.RACK') })
      .getByTestId('studio-output'),
  ).toBeVisible({ timeout: 90_000 });
  await expectNoHorizontalScroll(page);

  // Batch: both products, product shot; one confirmation, then approve all.
  const batch = page.getByTestId('studio-batch');
  await choose(batch.getByTestId('studio-batch-tool'), 'PRODUCT_SHOT');
  await batch.getByText(t('studio.batch.selectAll')).click();
  await batch.getByTestId('studio-batch-check').click();
  await expect(batch.getByTestId('studio-batch-precheck')).toContainText('۸');
  await batch.getByTestId('studio-batch-create').click();
  await expect(batch.getByTestId('studio-batch-approve-all')).toBeVisible({ timeout: 120_000 });
  await batch.getByTestId('studio-batch-approve-all').click();
  await expect(page.getByText(t('studio.batch.approvedAll'))).toBeVisible();
  await expect(batch.getByTestId('studio-batch-approve-all')).toHaveCount(0);
  await expectNoHorizontalScroll(page);

  // Social template editor on the product page: story size, sale template (old price exists).
  await page.goto(`/dashboard/products/${a}?tab=share`);
  const editor = page.getByTestId('social-editor');
  await expect(editor).toBeVisible();
  await choose(editor.getByTestId('social-editor-aspect'), '9:16');
  await choose(editor.getByTestId('social-editor-template'), 'SALE');
  const canvas = editor.getByTestId('social-editor-canvas');
  await expect
    .poll(() => canvas.evaluate((c: HTMLCanvasElement) => `${c.width}x${c.height}`))
    .toBe('1080x1920');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    editor.getByTestId('social-editor-download').click(),
  ]);
  expect(download.suggestedFilename()).toBe(`${a}-9x16-sale.png`);
  await expectNoHorizontalScroll(page);
  // A product without an old price offers no «تخفیف».
  await page.goto(`/dashboard/products/${b}?tab=share`);
  await expect(
    page
      .getByTestId('social-editor-template')
      .locator('option', { hasText: t('social.editor.templates.SALE') }),
  ).toHaveCount(0);
});
