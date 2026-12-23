import { readFileSync } from 'node:fs';
import path from 'node:path';
import { type APIRequestContext, expect } from '@playwright/test';
import { allowFeatures } from './console';
import { choose, expectNoHorizontalScroll, login, test } from './helpers';
import { type Seller, call, seller } from './storefront-setup';

/*
 * M1.7 الف (FakeAdapter in the worker): the seller makes a synthetic brand model and locks it,
 * runs a collection after preflight (the back shot is dropped: no back photo), reviews the
 * result, approves it and publishes it to the storefront, where it becomes the first image.
 * The 30-credit welcome grant pays for the pack (20) and one shot (10).
 */
const BIG = readFileSync(path.join(import.meta.dirname, 'fixtures', 'garment-1200x1600.jpg'));

async function productWithFront(
  request: APIRequestContext,
  s: Seller,
): Promise<{ productId: string; front: string }> {
  const base = `/v1/shops/${s.shopId}/products`;
  const p = await call<{ id: string }>(request, s.token, 'POST', base, {
    title: 'تاپ قرمز عکاسی',
    categoryId: 'top.tshirt',
    gender: 'FEMALE',
  });
  await call(request, s.token, 'PUT', `${base}/${p.id}/variants`, {
    variants: [
      { colorName: 'قرمز', colorHex: '#B02C34', size: 'M', priceRial: '9000000', sku: 'RED-M' },
    ],
  });
  const signed = await call<{
    mediaId: string;
    uploadUrl: string;
    headers: Record<string, string>;
  }>(request, s.token, 'POST', `/v1/shops/${s.shopId}/media/upload-url`, {
    contentType: 'image/jpeg',
    bytes: BIG.length,
    productId: p.id,
  });
  const put = await fetch(signed.uploadUrl, {
    method: 'PUT',
    headers: signed.headers,
    body: new Uint8Array(BIG),
  });
  expect(put.status).toBe(200);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/media/${signed.mediaId}/complete`);
  await expect
    .poll(
      async () =>
        (
          await call<{ status: string }>(
            request,
            s.token,
            'GET',
            `/v1/shops/${s.shopId}/media/${signed.mediaId}`,
          )
        ).status,
      { timeout: 60_000 },
    )
    .toBe('APPROVED');
  await call(request, s.token, 'POST', `${base}/${p.id}/garment-photos`, {
    role: 'FRONT',
    mediaId: signed.mediaId,
  });
  await call(request, s.token, 'PUT', `${base}/${p.id}/photoshoot-spec`, {
    knitType: 'PLAIN',
    thickness: 'THIN',
    modelWearsSize: 'M',
  });
  await call(request, s.token, 'PATCH', `${base}/${p.id}`, { status: 'ACTIVE' });
  return { productId: p.id, front: signed.mediaId };
}

test('virtual photoshoot: brand model, preflight, collection, review, publish', async ({
  page,
  request,
}) => {
  test.setTimeout(360_000);
  const s = await seller(request);
  await allowFeatures(request, s, 'photoshoot');
  const { productId, front } = await productWithFront(request, s);

  await login(page, s.phone);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/dashboard/photoshoot');

  // 1. A synthetic brand model: six images from the worker, then lock.
  await page.getByTestId('pack-new-synthetic').click();
  await page.getByTestId('pack-name').fill('مدل برند رز');
  await page.getByTestId('pack-create').click();
  const pack = page.getByTestId('pack');
  await expect(pack.getByTestId('pack-status')).toContainText('آماده قفل', { timeout: 90_000 });
  await expectNoHorizontalScroll(page);
  await pack.getByTestId('pack-lock').click();
  await page.getByTestId('pack-lock-confirm').click();
  await expect(pack.getByTestId('pack-status')).toContainText('قفل‌شده');

  // 2. Preflight: no back photo → the back shot is dropped; one shot, 10 credits.
  const batch = page.getByTestId('new-batch');
  await expect(batch.getByTestId('shot-FRONT_FULL')).toBeChecked();
  await expect(batch.getByTestId('shot-BACK_FULL')).toBeChecked();
  await batch.getByTestId('batch-product').first().check();
  await batch.getByTestId('preflight').click();
  await expect(batch.locator('[data-code="NO_BACK_PHOTO"]')).toBeVisible();
  await expect(batch.getByTestId('preflight-cost')).toContainText('۱۰');
  await expectNoHorizontalScroll(page);
  await batch.getByTestId('batch-run').click();

  // 3. Review: the worker makes the shot; the page polls until it is ready.
  await expect(page).toHaveURL(/\/dashboard\/photoshoot\/batches\//);
  await expect(page.getByTestId('batch-status')).toContainText('آماده بازبینی', {
    timeout: 90_000,
  });
  await expect(page.getByTestId('shot-image').first()).toBeVisible();
  await expectNoHorizontalScroll(page);

  // A free regeneration with a fidelity reason (Q184): the credit stays 0, a new shot comes back.
  await page.getByTestId('shot-regenerate').first().click();
  await choose(page.getByTestId('action-reason'), 'COLOR_WRONG');
  await expect(page.getByText('رایگان (۲ بار دیگر)')).toBeVisible();
  await page.getByTestId('action-send').click();
  await expect(page.getByText('۲ بار ساخته شد')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('batch-status')).toContainText('آماده بازبینی', {
    timeout: 90_000,
  });
  await expect(page.getByTestId('credit-available')).toContainText('۰');

  await page.getByTestId('approve-all').click();
  // ZIP for the seller's other channels: a download link appears.
  await page.getByRole('button', { name: 'دریافت فایل ZIP' }).click();
  await expect(page.getByRole('link', { name: 'دانلود ZIP' })).toBeVisible();
  await page.getByTestId('publish-storefront').click();
  await expect(page.getByTestId('batch-status')).toContainText('منتشرشده');

  // 4. The product now starts with the AI photo (a new image, processed by the worker), and the
  // seller's own photo follows it.
  await expect
    .poll(
      async () => {
        const p = await call<{ media: { id: string; status: string }[] }>(
          request,
          s.token,
          'GET',
          `/v1/shops/${s.shopId}/products/${productId}`,
        );
        return p.media
          .map((m) => (m.id === front ? 'seller' : m.status === 'PENDING' ? 'pending' : 'ready'))
          .join(',');
      },
      { timeout: 60_000 },
    )
    .toBe('ready,seller');

  // 5. The storefront shows the AI photo first, without the badge (the seller's choice, off by
  // default, Decision Q10); with the badge turned on it shows «ساخته‌شده با هوش مصنوعی».
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  await page.goto(`/s/${s.slug}/p/${productId}`);
  await expect(page.getByTestId('gallery-main')).toBeVisible();
  await expect(page.getByTestId('ai-badge')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  if (test.info().project.name === 'desktop') {
    await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}`, {
      showAiBadgeOnProductPhotos: true,
    });
    // Storefront pages and their data are cached for 60 s (Decision Q81).
    await expect(async () => {
      await page.reload();
      await expect(page.getByTestId('ai-badge')).toHaveText('ساخته‌شده با هوش مصنوعی', {
        timeout: 2_000,
      });
    }).toPass({ timeout: 90_000, intervals: [5_000] });
  }
});
