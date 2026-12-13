import { expect } from '@playwright/test';
import { createPrismaClient } from '@stylist/db';
import { API, expectNoHorizontalScroll, login, randomPhone, test, toFa } from './helpers';
import { apiLogin } from './storefront-setup';

/* M4.6 (ADR 0041): a buyer invites their partner by phone; nothing is shared until the partner
   accepts in their own account; then «هماهنگ کن» dresses both from their closets with one colour
   story. The installable app then opens the closet with no network, marked as the last copy. */

test('family styling with consent, and the closet offline', async ({ page, request, context }) => {
  test.setTimeout(240_000);
  const db = createPrismaClient(process.env.DATABASE_URL ?? '');
  const sara = await login(page);
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  const reza = randomPhone();
  const rezaToken = await apiLogin(request, reza);
  const userId = async (e164: string) =>
    (await db.user.findUniqueOrThrow({ where: { phone: e164 }, select: { id: true } })).id;
  const add = async (phone: string, items: [string, string, string, string][]) => {
    const id = await userId(phone);
    for (const [title, categoryId, slot, colorName] of items) {
      await db.closetItem.create({
        data: { userId: id, source: 'LINK', categoryId, slot, colorName, title },
      });
    }
  };
  await add(sara.e164, [
    ['شومیز حریر سفید', 'top.shirt', 'TOP', 'سفید'],
    ['شلوار پارچه‌ای سرمه‌ای', 'bottom.trousers', 'BOTTOM', 'سرمه‌ای'],
  ]);
  await add(reza.e164, [
    ['پیراهن مردانه سرمه‌ای', 'top.shirt', 'TOP', 'سرمه‌ای'],
    ['شلوار کتان کرم', 'bottom.trousers', 'BOTTOM', 'کرم'],
  ]);
  await db.$disconnect();

  await page.goto('/account/closet');
  await page.getByTestId('closet-family').click();
  await page.waitForURL('**/account/closet/family');
  await page.getByTestId('family-phone').fill(toFa(reza.local));
  await page.getByTestId('family-invite').click();
  const link = page.getByTestId('family-link').first();
  await expect(link).toContainText(toFa(reza.local.slice(-4)));
  // Pending: no «هماهنگ کن» yet.
  await expect(page.getByTestId('family-coordinate')).toHaveCount(0);

  // Reza accepts in his own account.
  const list = await request.get(`${API}/v1/me/family`, {
    headers: { Authorization: `Bearer ${rezaToken}` },
  });
  const { links } = (await list.json()) as { links: { id: string; direction: string }[] };
  const incoming = links.find((l) => l.direction === 'INCOMING');
  expect(incoming).toBeTruthy();
  const accepted = await request.post(`${API}/v1/me/family/${incoming?.id ?? ''}/accept`, {
    headers: { Authorization: `Bearer ${rezaToken}` },
  });
  expect(accepted.ok()).toBe(true);

  await page.reload();
  await page.getByTestId('family-occasion').selectOption('PARTY');
  await page.getByTestId('family-coordinate').click();
  await expect(page.getByTestId('family-look-ME')).toContainText('شومیز حریر سفید');
  await expect(page.getByTestId('family-look-THEM')).toContainText('پیراهن مردانه سرمه‌ای');
  await expect(page.getByTestId('family-palette')).toContainText('سرمه‌ای');
  await expectNoHorizontalScroll(page);

  // The installable app: the closet once online (the service worker takes it), then offline.
  await page.goto('/account/closet');
  await expect(page.getByText('شومیز حریر سفید')).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByText('شومیز حریر سفید')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByTestId('closet-offline')).toBeVisible();
    await expect(page.getByText('شومیز حریر سفید')).toBeVisible();
  } finally {
    await context.setOffline(false);
  }

  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBe(true);
  expect(await manifest.json()).toMatchObject({ dir: 'rtl', lang: 'fa', display: 'standalone' });
});
