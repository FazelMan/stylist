import { expect } from '@playwright/test';
import { t } from '@stylist/i18n';
import { expectNoHorizontalScroll, login, randomPhone, test } from './helpers';
import { activeProduct, apiLogin, call, seller } from './storefront-setup';

/* M4.4 (ADR 0039): a look from two shops goes to the shopping agent; the buyer confirms and pays
   the first shop on the facilitator's page, and one page then tracks both shops: the paid order
   and the shop still waiting for its own confirmation. Nothing is paid without the buyer. */

test('agent: one confirmation per shop, the buyer pays, one page tracks every shop', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const rose = await seller(request);
  const parsa = await seller(request);
  const manteau = await activeProduct(
    request,
    rose,
    { title: 'مانتو کتان بلند', categoryId: 'outer.manteau' },
    [{ colorName: 'مشکی', size: 'M', priceRial: '28900000' }],
  );
  const shoes = await activeProduct(
    request,
    parsa,
    { title: 'کفش چرم تخت', categoryId: 'acc.shoes' },
    [{ colorName: 'مشکی', size: '38', priceRial: '21000000' }],
  );
  for (const s of [rose, parsa]) {
    await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
    await call(request, s.token, 'PATCH', `/v1/shops/${s.shopId}`, { checkoutEnabled: true });
  }
  const variant = async (s: typeof rose, id: string) =>
    (
      await call<{ variants: { id: string }[] }>(
        request,
        s.token,
        'GET',
        `/v1/shops/${s.shopId}/products/${id}`,
      )
    ).variants[0]?.id ?? '';

  const buyer = randomPhone();
  const token = await apiLogin(request, buyer);
  const plan = await call<{ id: string }>(request, token, 'POST', '/v1/me/agent/plans', {
    lines: [
      { shopSlug: rose.slug, productId: manteau, variantId: await variant(rose, manteau) },
      { shopSlug: parsa.slug, productId: shoes, variantId: await variant(parsa, shoes) },
    ],
  });

  await login(page, buyer);
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.goto(`/account/agent/${plan.id}`);
  await expect(page.getByTestId('agent-group')).toHaveCount(2);
  await expect(page.getByTestId('agent-confirm').first()).toBeDisabled();
  await page.getByTestId('agent-recipientName').fill('سارا رضایی');
  await page.getByTestId('agent-phone').fill('۰۹۱۲۱۱۱۲۲۳۳');
  await page.getByTestId('agent-province').fill('تهران');
  await page.getByTestId('agent-city').fill('تهران');
  await page.getByTestId('agent-address').fill('خیابان آزادی، کوچه یکم، پلاک ۱۲');
  await page.getByTestId('agent-postalCode').fill('۱۲۳۴۵۶۷۸۹۰');
  await expectNoHorizontalScroll(page);
  await expect(page.getByTestId('agent-confirm').first()).toContainText('۲٬۸۹۰٬۰۰۰');
  await page.getByTestId('agent-confirm').first().click();

  // The buyer pays on the facilitator's page; the agent never does.
  await expect(page).toHaveURL(/\/pay\/fake\//);
  await page.getByRole('button', { name: t('pay.pay') }).click();
  await expect(page).toHaveURL(/\/account\/orders\/[^/?]+\?payment=ok/);

  await page.goto('/account/agent');
  await page.getByTestId('agent-plan-link').first().click();
  await expect(page.getByTestId('agent-order')).toHaveCount(1);
  await expect(page.getByTestId('agent-order')).toContainText(t('orders.statuses.PLACED'));
  await expect(page.getByTestId('agent-confirm')).toHaveCount(1);
  await expectNoHorizontalScroll(page);
});
