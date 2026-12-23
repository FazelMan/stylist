import { readFileSync } from 'node:fs';
import path from 'node:path';
import { type APIRequestContext, expect } from '@playwright/test';
import { allowFeatures } from './console';
import { choose, expectNoHorizontalScroll, login, test } from './helpers';
import { type Seller, call, seller } from './storefront-setup';

/*
 * M1.7 ب acceptance (FakeAdapter in the worker): product → «پوشاندن لباس روی مدل» on a library
 * model → approve → the image is in the product gallery → seen on the storefront, without the AI
 * badge by default and with it when the seller turns it on. The welcome grant (30) pays 7.
 */
const BIG = readFileSync(path.join(import.meta.dirname, 'fixtures', 'garment-1200x1600.jpg'));

async function activeProduct(
  request: APIRequestContext,
  s: Seller,
): Promise<{ productId: string; front: string }> {
  const base = `/v1/shops/${s.shopId}/products`;
  const p = await call<{ id: string }>(request, s.token, 'POST', base, {
    title: 'تاپ قرمز استودیو',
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
  await call(request, s.token, 'PATCH', `${base}/${p.id}`, { status: 'ACTIVE' });
  return { productId: p.id, front: signed.mediaId };
}

test('studio: dress a product on a model, approve, see it on the storefront', async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const s = await seller(request);
  await allowFeatures(request, s, 'studio.dress');
  const { productId, front } = await activeProduct(request, s);

  await login(page, s.phone);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/dashboard/studio');
  await expect(page.getByRole('heading', { name: 'استودیو' })).toBeVisible();

  // The library has 38 public models (24 everyday, sport and loungewear, 14 catalogue ones).
  await page.getByTestId('studio-personas-link').click();
  await expect(page.getByTestId('persona')).toHaveCount(38);
  await expectNoHorizontalScroll(page);
  await page.goBack();

  // Precheck before any credit: cost 7, input ready.
  await page.getByTestId('studio-tool-DRESS').click();
  await choose(page.getByTestId('studio-product'), productId);

  // The model picker shows every model's photo and searches by name or height.
  await page.getByTestId('studio-persona').click();
  const picker = page.getByRole('dialog');
  await expect(picker.getByRole('option')).toHaveCount(38);
  await expect(picker.locator('img').first()).toBeVisible();
  await picker.getByRole('searchbox').fill('مرد ۴');
  await expect(picker.getByRole('option')).toHaveCount(1);
  await expectNoHorizontalScroll(page);
  await picker.getByTestId('persona-option-public-persona-m4').click();
  await expect(picker).toBeHidden();
  await expect(page.getByTestId('studio-persona')).toHaveAttribute(
    'data-value',
    'public-persona-m4',
  );
  // «پوشش سر»: a headband is offered; «فقط تصاویر با حجاب» keeps only the full covers.
  await choose(page.getByTestId('studio-headwear'), 'HEADBAND');
  await page.getByTestId('studio-hijab').check();
  await expect(page.getByTestId('studio-headwear')).toHaveValue('');
  await expect(page.getByTestId('studio-headwear').locator('option[value="HEADBAND"]')).toHaveCount(
    0,
  );
  await page.getByTestId('studio-hijab').uncheck();
  await choose(page.getByTestId('studio-headwear'), 'HAIRBAND');
  await page.getByTestId('studio-check').click();
  await expect(page.getByTestId('studio-precheck')).toContainText('۷');
  await expect(page.getByTestId('credit-available')).toContainText('۳۰');
  await expectNoHorizontalScroll(page);
  await expect(page.getByTestId('studio-create')).toBeEnabled();
  await page.getByTestId('studio-create').click();

  // The page polls until the worker made the image; then approve.
  const job = page.getByTestId('studio-job').first();
  await expect(job.getByTestId('studio-output')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('credit-available')).toContainText('۲۳');
  await expectNoHorizontalScroll(page);
  await job.getByTestId('studio-approve').click();
  await expect(job.getByTestId('studio-job-decision')).toContainText('تأیید و منتشر شد');

  // The AI image joined the gallery after the seller's photo (processed by the worker).
  let added = '';
  await expect
    .poll(
      async () => {
        const p = await call<{ media: { id: string; status: string }[] }>(
          request,
          s.token,
          'GET',
          `/v1/shops/${s.shopId}/products/${productId}`,
        );
        added = p.media.find((m) => m.id !== front)?.id ?? '';
        return p.media
          .map((m) => (m.id === front ? 'seller' : m.status === 'PENDING' ? 'pending' : 'ai'))
          .join(',');
      },
      { timeout: 60_000 },
    )
    .toBe('seller,ai');

  // The seller moves it first; the storefront shows it without the badge (default off) and,
  // when turned on, with «ساخته‌شده با هوش مصنوعی».
  await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}/media/${added}`, { position: 0 });
  await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}/media/${front}`, { position: 1 });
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

test('studio: a job without an image asks for no decision and shows no charge', async ({
  page,
  request,
}) => {
  const s = await seller(request);
  const job = {
    id: 'job-1',
    tool: 'DRESS',
    status: 'FAILED',
    errorCode: 'MODEL_SUBSTITUTED',
    errorMessage: 'هوش مصنوعی این بار تصویر قابل‌قبولی نساخت.',
    costCredits: 24,
    refundedCredits: 0,
    productId: null,
    productTitle: null,
    colorName: null,
    personaId: null,
    referenceUrl: null,
    output: null,
    qc: [],
    warnings: [],
    decision: 'PENDING',
    wornSize: null,
    modelSize: null,
    wooImageId: null,
    createdAt: '2026-12-22T19:05:44.033Z',
    finishedAt: '2026-12-22T19:07:14.093Z',
  };
  await page.route(new RegExp(`/v1/shops/${s.shopId}/studio/jobs(\\?|$)`), (route) =>
    route.fulfill({ json: [job] }),
  );
  await login(page, s.phone);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/dashboard/studio');
  const card = page.getByTestId('studio-job');
  await expect(card).toContainText(job.errorMessage);
  await expect(card.getByTestId('studio-job-decision')).toHaveText('');
  await expect(card.getByTestId('studio-job-cost')).toContainText('بدون کسر اعتبار');
  await expect(card.getByTestId('studio-job-cost')).not.toContainText('۲۴');
});
