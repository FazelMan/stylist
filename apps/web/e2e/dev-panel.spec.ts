import { expect } from '@playwright/test';
import { t } from '@stylist/i18n';
import { test } from './helpers';

// Dev panel (ADR 0023): quick login for the allow-listed E2E phone (playwright.config.ts), then
// role switches through the UI.
test('dev panel: quick login, shop and platform roles, console TOTP code', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await page.goto('/dev');
  await expect(page.getByText(t('devPanel.warning'))).toBeVisible();
  // Projects run in parallel: each logs in with its own allow-listed phone.
  await page
    .getByTestId('dev-login')
    .nth(info.project.name === 'desktop' ? 0 : 1)
    .click();
  await expect(page.getByTestId('dev-phone')).toBeVisible();

  await page.getByTestId('dev-shop-OWNER').click();
  await expect(page.getByTestId('dev-shop-OWNER')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('dev-shop-VIEWER').click();
  await expect(page.getByTestId('dev-shop-VIEWER')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('dev-platform-SUPER_ADMIN').click();
  await expect(page.getByTestId('dev-platform-SUPER_ADMIN')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByTestId('dev-totp').click();
  await expect(page.getByTestId('dev-totp-code')).toContainText(/\d{6}/);

  // Back to a regular user so other specs see a plain account.
  await page.getByTestId('dev-platform-USER').click();
  await expect(page.getByTestId('dev-platform-USER')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('dev-totp')).toHaveCount(0);
});
