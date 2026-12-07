import { expect } from '@playwright/test';
import { SIZE_PROFILE_STORAGE_KEY } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { expectNoHorizontalScroll, test, toFa } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

// phase-2 M2.3: «سایزم چیه؟» on a storefront product. The advice runs in the browser; body
// measurements stay in localStorage and never reach the network (ADR 0022).

const CHEST = '88.7'; // an unusual value, easy to look for in every request

test('size advice: body measurements, garment reference, order with the advice', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const s = await seller(request);
  const productId = await activeProduct(
    request,
    s,
    { title: 'بلوز نخی', categoryId: 'top.blouse' },
    [
      { colorName: 'سفید', size: 'S', priceRial: '9000000' },
      { colorName: 'سفید', size: 'M', priceRial: '9000000' },
      { colorName: 'سفید', size: 'L', priceRial: '9000000' },
    ],
    [
      { size: 'S', key: 'chest_flat', valueCm: 49.5 },
      { size: 'M', key: 'chest_flat', valueCm: 52 },
      { size: 'L', key: 'chest_flat', valueCm: 55 },
      { size: 'S', key: 'length', valueCm: 62 },
      { size: 'M', key: 'length', valueCm: 64 },
      { size: 'L', key: 'length', valueCm: 66 },
    ],
  );
  await call(request, s.token, 'PUT', `/v1/shops/${s.shopId}/products/${productId}/attributes`, {
    attributes: { fit: 'REGULAR' },
  });
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);

  const sent: string[] = [];
  page.on('request', (r) => {
    sent.push(`${r.url()} ${r.postData() ?? ''}`);
  });

  await page.goto(`/s/${s.slug}/p/${productId}`);
  await page.getByTestId('size-advice-open').click();
  const sheet = page.getByTestId('size-advice');
  await expect(sheet.getByText(t('sizing.privacy'))).toBeVisible();
  await sheet.getByTestId('size-input-chestCm').fill(CHEST);
  await sheet.getByTestId('size-input-heightCm').fill('۱۶۸'); // Persian digits are accepted
  await sheet.getByTestId('size-advice-submit').click();

  await expect(sheet.getByTestId('size-advice-size')).toHaveText(
    t('sizing.suggested', { size: 'M' }),
  );
  await expect(sheet.getByTestId('size-advice-second')).toBeVisible();
  await expect(sheet.getByTestId('size-advice-confidence')).toHaveText(
    t('sizing.confidence', { level: t('sizing.confidenceLevels.HIGH') }),
  );
  await expect(sheet.getByTestId('size-advice-because')).toContainText(t('sizing.bodyKeys.chest'));
  await expect(sheet.getByTestId('size-advice-row-S')).toContainText(t('sizing.labels.TIGHT'));
  // Never a percentage or a guarantee (M2.3 item 4).
  await expect(sheet).not.toContainText('%');
  await expect(sheet).not.toContainText('٪');
  await expect(sheet).not.toContainText('تضمین');
  await expectNoHorizontalScroll(page);

  await sheet.getByTestId('size-advice-choose').click();
  await expect(page.getByRole('button', { name: toFa('M'), exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // The order carries the advice (size and confidence only).
  const [intent] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith('/v1/public/order-intents')),
    page.getByTestId('order-WHATSAPP').click(),
  ]);
  expect(intent.postDataJSON()).toMatchObject({ sizeAdvice: { size: 'M', confidence: 'HIGH' } });

  // The profile is on the device: back on the page, the form is filled again.
  await page.goto(`/s/${s.slug}/p/${productId}`);
  const stored = await page.evaluate((k) => localStorage.getItem(k), SIZE_PROFILE_STORAGE_KEY);
  expect(JSON.parse(stored ?? '{}')).toMatchObject({ chestCm: 88.7, heightCm: 168 });
  await page.getByTestId('size-advice-open').click();
  await expect(sheet.getByTestId('size-input-chestCm')).toHaveValue(toFa(CHEST));

  // Garment reference: a blouse of my own, 55 cm flat → L, medium confidence.
  await sheet.getByTestId('size-tab-GARMENT').click();
  await sheet.getByTestId('size-input-g-chest_flat').fill('55');
  await sheet.getByTestId('size-advice-submit').click();
  await expect(sheet.getByTestId('size-advice-size')).toHaveText(
    t('sizing.suggested', { size: 'L' }),
  );
  await expect(sheet.getByTestId('size-advice-confidence')).toHaveText(
    t('sizing.confidence', { level: t('sizing.confidenceLevels.MEDIUM') }),
  );
  await expect(sheet.getByText(t('sizing.reasons.GARMENT_REFERENCE'))).toBeVisible();

  // Clearing removes the profile from the device.
  await sheet.getByTestId('size-advice-clear').click();
  await expect(sheet.getByText(t('sizing.cleared'))).toBeVisible();
  expect(
    await page.evaluate((k) => localStorage.getItem(k), SIZE_PROFILE_STORAGE_KEY),
  ).toBeNull();

  // ADR 0022: no request ever carried a body measurement.
  expect(sent.filter((r) => r.includes(CHEST) || r.includes('chestCm'))).toEqual([]);
});
