import { expect } from '@playwright/test';
import { expectNoHorizontalScroll, test } from './helpers';

test('style preferences persist only by choice and can be cleared on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 736 });
  await page.goto('/stylist');
  const settings = page.locator('.look-settings summary');
  const size = page.getByTestId('stylist-size-TOP');
  await settings.click();
  await size.fill('S');
  await page.reload();
  await settings.click();
  await expect(size).toHaveValue('');
  await size.fill('L');
  await page.locator('.preference-fields input').first().fill('۱۷۳');
  await expectNoHorizontalScroll(page);
  await page.getByText('ذخیره در این مرورگر', { exact: true }).click();
  await page.reload();
  await settings.click();
  await expect(size).toHaveValue('L');
  await page.getByText('پاک کردن', { exact: true }).click();
  await page.reload();
  await settings.click();
  await expect(size).toHaveValue('');
  await settings.click();
  await page.locator('.daily summary').click();
  await expectNoHorizontalScroll(page);
});
