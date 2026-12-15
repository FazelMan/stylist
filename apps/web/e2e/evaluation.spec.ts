import { type Page, expect } from '@playwright/test';
import { createPrismaClient } from '@stylist/db';
import { consoleAdmin } from './console';
import { choose, expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/* M1.13: quality console (failure → full trace in under 3 clicks), monthly NPS, view events. */

const uniqueSlug = () => `ev-${Date.now().toString(36)}-${String(Math.floor(Math.random() * 1e4))}`;

async function sellerDashboard(page: Page): Promise<string> {
  await login(page);
  await expect(page).toHaveURL(/\/dashboard\/onboarding$/);
  const slug = uniqueSlug();
  await page.getByLabel('نام فروشگاه').fill('فروشگاه ارزیابی');
  await page.getByLabel('آدرس فروشگاه').fill(slug);
  await expect(page.getByText('این آدرس آزاد است.')).toBeVisible();
  await page.getByRole('button', { name: 'ساخت فروشگاه' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await page.getByRole('button', { name: 'فعلاً رد شو' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return slug;
}

/** A failed studio job with one rejected attempt and a seller rejection (synthetic, no AI call). */
async function failedStudioJob(shopId: string): Promise<string> {
  const db = createPrismaClient(process.env.DATABASE_URL ?? '');
  try {
    const job = await db.job.create({
      data: {
        shopId,
        type: 'STUDIO_DRESS',
        status: 'FAILED',
        errorCode: 'QC_FAILED',
        input: { refs: [] },
        costCredits: 0,
        finishedAt: new Date(),
      },
    });
    await db.generationTrace.create({
      data: {
        shopId,
        jobId: job.id,
        attempt: 1,
        adapter: 'fake_images',
        providerModel: 'fake',
        routerConfigVersion: 'e2e',
        promptVersion: 'garment_on_model@e2e',
        qcConfigVersion: 'e2e',
        workerVersion: 'e2e',
        inputHashes: [],
        structuredInput: { structured: { category: 'outer.manteau' } },
        qcResults: [{ check: 'garment_similarity', score: 0.4, threshold: 0.8, verdict: 'FAIL' }],
        finalVerdict: 'FAIL',
        queueMs: 10,
        runMs: 100,
      },
    });
    await db.feedback.create({
      data: {
        shopId,
        jobId: job.id,
        actor: 'MERCHANT',
        target: 'STUDIO_RESULT',
        rating: 1,
        reasons: ['SHAPE_CHANGED'],
      },
    });
    return job.id;
  } finally {
    await db.$disconnect();
  }
}

test('a failed attempt reaches its full trace in under 3 clicks and joins the evaluation set', async ({
  page,
  request,
}) => {
  const s = await seller(request);
  const jobId = await failedStudioJob(s.shopId);
  await consoleAdmin(page, 'SUPER_ADMIN');

  // Click 1: the console menu. Click 2: the row.
  await page.getByRole('link', { name: 'کیفیت AI' }).click();
  await expect(page.getByTestId('quality-page')).toBeVisible();
  const row = page.locator(`a[href="/admin/jobs/${jobId}"]`);
  await expect(row).toContainText('فرم لباس تغییر کرده');
  await expectNoHorizontalScroll(page);
  await row.click();

  await expect(page.getByTestId('job-trace')).toContainText('garment_similarity: FAIL');
  await expect(page.getByTestId('job-feedback')).toContainText('فرم لباس تغییر کرده');
  await page.getByTestId('job-add-eval').click();
  await expect(page.getByTestId('job-eval-added')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('job-eval-added')).toBeVisible();
  await expectNoHorizontalScroll(page);

  // The reason filter keeps the row.
  await page.goto('/admin/quality');
  await choose(page.getByTestId('quality-reason'), 'SHAPE_CHANGED');
  await expect(page.locator(`a[href="/admin/jobs/${jobId}"]`)).toBeVisible();
});

test('the monthly NPS card: an answer hides it for the month, "later" hides it too', async ({
  page,
  browser,
}) => {
  await sellerDashboard(page);
  await page.getByTestId('nps-expand').click();
  const card = page.getByTestId('nps-card');
  await expect(card).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByTestId('nps-score-9').click();
  await page.getByTestId('nps-comment').fill('عالی است، با ۰۹۱۲۳۴۵۶۷۸۹ تماس بگیرید');
  await page.getByTestId('nps-submit').click();
  await expect(page.getByTestId('nps-thanks')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('shop-card')).toBeVisible();
  await expect(page.getByTestId('nps-card')).toHaveCount(0);

  const other = await browser.newContext();
  try {
    const p2 = await other.newPage();
    await sellerDashboard(p2);
    await p2.getByTestId('nps-expand').click();
    await expect(p2.getByTestId('nps-card')).toBeVisible();
    await p2.getByTestId('nps-later').click();
    await expect(p2.getByTestId('nps-card')).toHaveCount(0);
    await p2.reload();
    await expect(p2.getByTestId('shop-card')).toBeVisible();
    await expect(p2.getByTestId('nps-card')).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test('storefront pages send view events in a batch with a tab session id and ids only', async ({
  page,
  request,
}) => {
  const s = await seller(request);
  const productId = await activeProduct(
    request,
    s,
    { title: 'مانتو کتان', categoryId: 'outer.manteau' },
    [{ colorName: 'سبز', size: 'M', priceRial: '3000000' }],
    [{ size: 'M', key: 'chest_flat', valueCm: 50 }],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);

  const sent = page.waitForRequest((r) => r.url().endsWith('/v1/public/events'));
  await page.goto(`/s/${s.slug}/p/${productId}`);
  await page.getByRole('heading', { name: /جدول سایز/ }).scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    dispatchEvent(new Event('pagehide'));
  });
  await sent;

  const db = createPrismaClient(process.env.DATABASE_URL ?? '');
  try {
    // A beacon body is not visible to Playwright; the stored rows show what was sent.
    await expect
      .poll(async () =>
        (
          await db.analyticsEvent.findMany({
            where: { shopId: s.shopId, name: { startsWith: 'storefront.' } },
            select: { name: true },
          })
        )
          .map((e) => e.name)
          .sort(),
      )
      .toEqual(['storefront.product_view', 'storefront.size_table_opened']);
    const rows = await db.analyticsEvent.findMany({
      where: { shopId: s.shopId, name: { startsWith: 'storefront.' } },
      select: { sessionId: true, userId: true, props: true },
    });
    for (const row of rows) {
      expect(row.sessionId).toMatch(/^[a-f0-9]{32}$/);
      expect(row.userId).toBeNull();
      expect(row.props).toEqual({ productId });
    }
  } finally {
    await db.$disconnect();
  }
});
