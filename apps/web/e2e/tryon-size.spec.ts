import path from 'node:path';
import { expect } from '@playwright/test';
import { SIZE_PROFILE_STORAGE_KEY } from '@stylist/contracts';
import { allowFeatures } from './console';
import { expectNoHorizontalScroll, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/*
 * M3.2 (ADR 0030): a size-aware try-on. The height is prefilled from the profile on this device,
 * the shopper picks a size, the measured length of that size gives «طول بر اساس اندازه واقعی»,
 * and the ease of that size is shown as numbers beside the image (never drawn into it).
 */
const PERSON = path.join(import.meta.dirname, 'fixtures', 'garment-1200x1600.jpg');

test('size-aware try-on: height and size, the measured-length label and numeric ease', async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const s = await seller(request);
  await allowFeatures(request, s, 'tryon');
  const productId = await activeProduct(
    request,
    s,
    { title: 'تیشرت نخی اندازه‌دار', categoryId: 'top.tshirt' },
    [
      { colorName: 'آبی', size: 'M', priceRial: '9000000' },
      { colorName: 'آبی', size: 'L', priceRial: '9000000' },
    ],
    [
      { size: 'M', key: 'length', valueCm: 70 },
      { size: 'L', key: 'length', valueCm: 73 },
      { size: 'M', key: 'chest_flat', valueCm: 50 },
      { size: 'L', key: 'chest_flat', valueCm: 53 },
    ],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}`, { tryOnEnabled: true });

  await page.addInitScript(
    ([key, value]) => {
      window.localStorage.setItem(key, value);
    },
    [
      SIZE_PROFILE_STORAGE_KEY,
      JSON.stringify({ gender: 'FEMALE', heightCm: 168, chestCm: 92, waistCm: 74, hipCm: 100 }),
    ] as const,
  );
  await page.goto(`/s/${s.slug}/p/${productId}`);
  await page.getByTestId('tryon-open').click();
  const sheet = page.getByTestId('tryon-sheet');
  await sheet.getByTestId('tryon-consent-own').check();
  await sheet.getByTestId('tryon-consent-agree').check();
  await sheet.getByTestId('tryon-consent-continue').click();

  const fit = sheet.getByTestId('tryon-fit');
  await expect(fit.getByTestId('tryon-fit-height')).toHaveValue('۱۶۸');
  // Out of range: said at once, never silently dropped.
  await fit.getByTestId('tryon-fit-height').fill('۹۰');
  await expect(fit.getByTestId('tryon-height-error')).toBeVisible();
  await fit.getByTestId('tryon-fit-height').fill('۱۶۸');
  await expect(fit.getByTestId('tryon-height-error')).toBeHidden();
  await fit.getByTestId('tryon-size').selectOption('L');
  await expectNoHorizontalScroll(page);
  const created = page.waitForRequest(
    (r) => r.url().endsWith('/v1/public/tryon/jobs') && r.method() === 'POST',
  );
  await sheet.getByTestId('tryon-file').setInputFiles(PERSON);
  await expect(sheet.getByTestId('tryon-preview')).toBeVisible();
  await sheet.getByTestId('tryon-confirm-photo').click();
  const body = (await created).postDataJSON() as { heightCm: number; size: string };
  expect(body).toMatchObject({ heightCm: 168, size: 'L' });

  const result = sheet.getByTestId('tryon-result');
  await expect(result).toBeVisible({ timeout: 120_000 });
  const labels = result.getByTestId('tryon-labels');
  await expect(labels).toContainText('طول بر اساس اندازه واقعی');
  await expect(labels).not.toContainText('طول واقعی نامشخص');
  const ease = result.getByTestId('tryon-ease');
  await expect(ease).toContainText('سایز L');
  await expect(ease.getByTestId('tryon-ease-row').first()).toContainText('دور سینه');
  await expectNoHorizontalScroll(page);
});
