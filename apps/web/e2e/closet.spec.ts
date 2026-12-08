import { expect } from '@playwright/test';
import { expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/* M4.2 (ADR 0037): the buyer adds a shirt and jeans to the closet by their storefront links,
   plans a cold 3-day trip (the closet lacks an outer layer) and asks the stylist for only what is
   missing; the stylist knows the owned slots. */

test('closet: add by link, plan a cold trip, complete only the missing with the stylist', async ({
  page,
  request,
}) => {
  const s = await seller(request);
  const shirt = await activeProduct(
    request,
    s,
    { title: 'پیراهن کتان سفید', categoryId: 'top.shirt' },
    [{ colorName: 'سفید', size: 'M', priceRial: '18900000' }],
  );
  const jeans = await activeProduct(
    request,
    s,
    { title: 'شلوار جین راسته', categoryId: 'bottom.jeans' },
    [{ colorName: 'آبی', size: 'M', priceRial: '24500000' }],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);

  await login(page);
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.goto('/account/closet');
  await expect(page.getByText('کمد شما هنوز خالی است.')).toBeVisible();
  for (const id of [shirt, jeans]) {
    await page.getByTestId('closet-link').fill(`http://localhost/s/${s.slug}/p/${id}`);
    await page.getByRole('button', { name: 'افزودن', exact: true }).click();
    await expect(page.getByText('به کمد اضافه شد.').first()).toBeVisible();
  }
  await expect(page.getByTestId('closet-item')).toHaveCount(2);
  await expectNoHorizontalScroll(page);

  await page.getByTestId('closet-climate').selectOption('COLD');
  await page.getByTestId('closet-plan').click();
  await expect(page.getByTestId('closet-trip')).toContainText('روز ۳');
  await expect(page.getByTestId('closet-missing')).toContainText('رویی');

  await page.getByTestId('closet-complete').click();
  await page.waitForURL(/\/stylist\?owned=TOP,BOTTOM/);
  await expect(page.getByTestId('stylist-from-closet')).toContainText('بالاتنه');
  await expectNoHorizontalScroll(page);
});
