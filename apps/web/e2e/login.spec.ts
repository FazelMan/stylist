import { expect } from '@playwright/test';
import { lastCode, randomPhone, test, toFa } from './helpers';

test('logs in with an OTP and shows the dashboard in RTL with Persian digits', async ({ page }) => {
  const phone = randomPhone();

  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fa');

  // Typed with Persian digits, as many users do.
  await page.getByLabel('شماره موبایل').fill(toFa(phone.local));
  await page.getByRole('button', { name: 'دریافت کد' }).click();
  await expect(page.getByText(toFa(phone.local))).toBeVisible();

  await page.getByLabel('کد تأیید').fill(await lastCode(page, phone.e164));
  await page.getByRole('button', { name: 'ورود', exact: true }).click();

  // A new seller has no shop yet, so the panel starts with onboarding (M1.2).
  await expect(page).toHaveURL(/\/dashboard\/onboarding$/);
  const me = page.getByTestId('me');
  await expect(me).toContainText(toFa(phone.local));
  expect(await me.innerText()).not.toMatch(/[0-9]/);

  // The session survives a reload through the HttpOnly refresh cookie.
  await page.reload();
  await expect(page.getByTestId('me')).toContainText(toFa(phone.local));
  const cookies = await page.context().cookies();
  expect(cookies.find((c) => c.name === 'stylist_refresh')?.httpOnly).toBe(true);

  // The page uses the self-hosted Vazirmatn font.
  const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(font.toLowerCase()).toContain('vazirmatn');

  // Logout ends the session.
  await page.getByRole('button', { name: 'خروج' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
});

test('shows a Persian error for a wrong code and an invalid phone', async ({ page }) => {
  const phone = randomPhone();
  await page.goto('/login');

  await page.getByLabel('شماره موبایل').fill('12345');
  await page.getByRole('button', { name: 'دریافت کد' }).click();
  await expect(page.locator('form').getByRole('alert')).toContainText('شماره موبایل معتبر نیست');

  await page.getByLabel('شماره موبایل').fill(phone.local);
  await page.getByRole('button', { name: 'دریافت کد' }).click();
  await expect(page.getByLabel('کد تأیید')).toBeVisible();
  const code = await lastCode(page, phone.e164);
  await page.getByLabel('کد تأیید').fill(code === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'ورود', exact: true }).click();
  await expect(page.locator('form').getByRole('alert')).toContainText('کد واردشده درست نیست');
});

test('fits a 375px screen without horizontal scrolling', async ({ page }) => {
  await page.goto('/login');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
