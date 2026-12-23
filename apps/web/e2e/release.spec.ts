import { expect } from '@playwright/test';
import { createPrismaClient } from '@stylist/db';
import { t } from '@stylist/i18n';
import { allowFeatures, runCli, setRole } from './console';
import { expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

// M1.12 tasks 5, 6 and 7: the «AI در دسترس نیست» banner, the legal pages and the panel guide.

test('legal pages are public drafts marked for legal review, linked from login', async ({
  page,
}) => {
  await page.goto('/login');
  await expect(page.getByTestId('login-legal')).toBeVisible();
  await page.getByRole('link', { name: 'حریم خصوصی' }).click();
  await expect(page).toHaveURL(/\/legal\/privacy$/);
  await expect(page.getByRole('heading', { level: 1, name: 'حریم خصوصی' })).toBeVisible();
  await expect(page.getByTestId('legal-draft')).toContainText('[تأیید شود با مشاور]');
  await expect(page.getByText('هرگز برای آموزش مدل')).toBeVisible();
  for (const doc of ['terms', 'seller'] as const) {
    await page.goto(`/legal/${doc}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t(`legal.${doc}.title`));
    await expect(page.getByTestId('legal-draft')).toBeVisible();
  }
  await expectNoHorizontalScroll(page);
  expect((await page.request.get('/legal/other')).status()).toBe(404);
});

test('panel guide and the AI-unavailable banner in the studio', async ({ page, request }) => {
  const s = await seller(request);
  await allowFeatures(request, s, 'studio.dress');
  await login(page, s.phone);
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole('link', { name: 'راهنما' }).first().click();
  await expect(page).toHaveURL(/\/dashboard\/help$/);
  await expect(page.getByTestId('help-measure')).toHaveCount(10);
  await expect(page.getByTestId('help-photo-tip')).toHaveCount(6);
  await expectNoHorizontalScroll(page);

  // The providers are down: the studio says so and the create button stays disabled.
  await page.route('**/v1/public/ai-status?*', (route) =>
    route.fulfill({ json: { available: false, reason: 'PROVIDERS_DOWN' } }),
  );
  await page.goto('/dashboard/studio');
  await expect(page.getByTestId('ai-unavailable')).toHaveText(t('common.aiUnavailable'));
  await expect(page.getByTestId('studio-create')).toBeDisabled();
});

test('the AI switch of the operator CLI: SUPER_ADMIN only, audited', async ({ request }) => {
  const s = await seller(request);
  // Not a SUPER_ADMIN: refused, nothing stored.
  expect(() => runCli(['ai:switch', '--on', '--phone', s.phone.local])).toThrow(/SUPER_ADMIN/);
  setRole(s.phone.local, 'SUPER_ADMIN');
  // «--on» keeps AI on for the other tests running in parallel.
  expect(runCli(['ai:switch', '--on', '--phone', s.phone.local])).toContain('AI is now ON');
  const db = createPrismaClient(process.env.DATABASE_URL ?? '');
  try {
    const entry = await db.auditLog.findFirst({
      where: { action: 'SETTINGS_CHANGED', targetId: 'ai.disabled' },
      orderBy: { createdAt: 'desc' },
      select: { meta: true, actorUserId: true },
    });
    expect(entry?.meta).toMatchObject({ after: false, via: 'cli' });
    expect(entry?.actorUserId).toBeTruthy();
  } finally {
    await db.$disconnect();
  }
});

test('with AI down the try-on button stays, disabled, with a clear message', async ({
  page,
  request,
}) => {
  const s = await seller(request);
  const productId = await activeProduct(
    request,
    s,
    { title: 'تیشرت قطعی', categoryId: 'top.tshirt' },
    [{ colorName: 'آبی', size: 'M', priceRial: '9000000' }],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  await page.route('**/v1/public/tryon/availability/**', (route) =>
    route.fulfill({ json: { available: false, count: null, aiDown: true } }),
  );
  await page.goto(`/s/${s.slug}/p/${productId}`);
  await expect(page.getByTestId('tryon-open')).toBeDisabled();
  await expect(page.getByTestId('tryon-ai-down')).toHaveText(t('tryon.aiDown'));
  // Ordering is untouched.
  await expect(page.getByRole('region', { name: t('storefront.orderTitle') })).toBeVisible();
});
