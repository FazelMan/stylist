import path from 'node:path';
import { expect } from '@playwright/test';
import { expectNoHorizontalScroll, login, test } from './helpers';
import { allowFeatures, runCli, setRole } from './console';
import { activeProduct, call, seller } from './storefront-setup';

/*
 * M3.4 (ADR 0032): a layered try-on, research until proven. For a research shop the result offers
 * other pieces of the shop; trying them together sends them as `extra`, and changing a piece and
 * trying again sends the last layered job so the pieces under the changed one stay as they were.
 */
const PERSON = path.join(import.meta.dirname, 'fixtures', 'garment-1200x1600.jpg');

test('layered try-on: pick pieces, try together, swap one keeping the rest', async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(400_000);
  const s = await seller(request);
  await allowFeatures(request, s, 'tryon');
  const tee = await activeProduct(request, s, { title: 'تی‌شرت نخی', categoryId: 'top.tshirt' }, [
    { colorName: 'سفید', size: 'M', priceRial: '5000000' },
  ]);
  await activeProduct(request, s, { title: 'جین راسته', categoryId: 'bottom.jeans' }, [
    { colorName: 'آبی جین', size: '38', priceRial: '9000000' },
  ]);
  await activeProduct(request, s, { title: 'کت کتان', categoryId: 'outer.jacket' }, [
    { colorName: 'کرم', size: 'M', priceRial: '15000000' },
  ]);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}`, { tryOnEnabled: true });

  // An operator (SUPER_ADMIN) puts this shop on the research list.
  const ctx = await browser.newContext();
  const adminPage = await ctx.newPage();
  const admin = await login(adminPage);
  await expect(adminPage).toHaveURL(/\/dashboard/);
  setRole(admin.local, 'SUPER_ADMIN');
  // --add: the other viewport's run (in parallel) keeps its own shop on the list.
  runCli([
    'tryon:multi',
    '--mode',
    'RESEARCH',
    '--add',
    '--shop',
    s.shopId,
    '--phone',
    admin.local,
  ]);
  await ctx.close();
  {
    // The API reads settings through a short cache: wait until it offers the layered try-on.
    await expect
      .poll(
        async () =>
          (
            await call<{ multi: boolean }>(
              request,
              s.token,
              'GET',
              `/v1/public/tryon/availability/${s.slug}/${tee}`,
            )
          ).multi,
        { timeout: 70_000, intervals: [2_000] },
      )
      .toBe(true);
    await page.goto(`/s/${s.slug}/p/${tee}`);
    await page.getByTestId('tryon-open').click();
    const sheet = page.getByTestId('tryon-sheet');
    await sheet.getByTestId('tryon-consent-own').check();
    await sheet.getByTestId('tryon-consent-agree').check();
    await sheet.getByTestId('tryon-consent-continue').click();
    await sheet.getByTestId('tryon-file').setInputFiles(PERSON);
    await expect(sheet.getByTestId('tryon-preview')).toBeVisible();
    await sheet.getByTestId('tryon-confirm-photo').click();
    const result = sheet.getByTestId('tryon-result');
    await expect(result).toBeVisible({ timeout: 120_000 });

    const layers = result.getByTestId('tryon-layers');
    await expect(layers).toBeVisible({ timeout: 30_000 });
    const picks = layers.getByTestId('tryon-layer-pick');
    await expect(picks.first()).toBeVisible();
    await expectNoHorizontalScroll(page);
    await picks.first().click();
    const created = page.waitForRequest(
      (r) => r.url().endsWith('/v1/public/tryon/jobs') && r.method() === 'POST',
    );
    const firstJob = page.waitForResponse(
      (r) => r.url().endsWith('/v1/public/tryon/jobs') && r.request().method() === 'POST',
    );
    await layers.getByTestId('tryon-layers-run').click();
    const first = (await created).postDataJSON() as {
      extra: { productId: string }[];
      startFromJobId: string | null;
    };
    expect(first.extra).toHaveLength(1);
    expect(first.startFromJobId).toBeNull();
    const layeredId = ((await (await firstJob).json()) as { id: string; pieces: string[] }).id;
    // The layered result arrives only when every piece passed its check.
    await page.waitForResponse(
      async (r) =>
        r.url().endsWith(`/v1/public/tryon/jobs/${layeredId}`) &&
        ((await r.json()) as { status: string }).status === 'SUCCEEDED',
      { timeout: 180_000 },
    );
    await expect(sheet.getByTestId('tryon-result')).toBeVisible();

    // Swap: another piece instead of the first; the last layered job goes along.
    const again = sheet.getByTestId('tryon-layers');
    await expect(again).toBeVisible({ timeout: 30_000 });
    const second = page.waitForRequest(
      (r) => r.url().endsWith('/v1/public/tryon/jobs') && r.method() === 'POST',
    );
    const count = await again.getByTestId('tryon-layer-pick').count();
    if (count > 1) await again.getByTestId('tryon-layer-pick').nth(1).click();
    await again.getByTestId('tryon-layers-run').click();
    const swap = (await second).postDataJSON() as { startFromJobId: string | null };
    expect(swap.startFromJobId).toBe(layeredId);
  }
});
