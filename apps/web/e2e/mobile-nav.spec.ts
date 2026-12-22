import { expect } from '@playwright/test';
import { expectNoHorizontalScroll, test } from './helpers';

test('mobile navigation has named touch targets and follows the active page', async ({ page }) => {
  await page.setViewportSize({ width: 365, height: 736 });
  await page.goto('/');
  const dock = page.locator('nav.mobile-tabs');
  const links = dock.getByRole('link');
  await expect(links).toHaveCount(5);
  for (const link of await links.all()) {
    await expect(link).toHaveAccessibleName(/\S/);
    // The name is written under the icon, whole.
    await expect(link.locator('span')).toBeVisible();
    expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const bounds = await link.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
  }
  for (const href of ['/', '/search', '/stylist', '/']) {
    await dock.locator(`a[href="${href}"]`).click();
    await expect(dock.locator('[aria-current="page"]')).toHaveAttribute('href', href);
    await expectNoHorizontalScroll(page);
  }
  await page.setViewportSize({ width: 1280, height: 840 });
  await expect(dock).toBeHidden();
});
