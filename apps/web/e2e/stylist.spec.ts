import { expect } from '@playwright/test';
import { API, expectNoHorizontalScroll, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/* M3.1 (ADR 0029): a shopper asks the multi-shop stylist in Persian; only the text is required
   (owner, 1405/09/22), the rest comes from it. It shows outfits from two shops with totals in toman and Persian digits; «عوضش کن»
   asks again without that piece. Mobile (375px) and desktop. */

const tag = () => `zs${Date.now().toString(36)}${String(Math.floor(Math.random() * 1e4))}`;

test('the stylist needs only the text and answers with outfits from several shops', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const word = tag();
  const a = await seller(request);
  const b = await seller(request);
  for (const s of [a, b]) await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  await activeProduct(
    request,
    a,
    { title: `پیراهن مردانه آکسفورد ${word}`, categoryId: 'top.shirt', gender: 'MALE' },
    [{ colorName: 'سفید', size: 'L', priceRial: '14500000' }],
  );
  await activeProduct(
    request,
    b,
    { title: `شلوار پارچه‌ای مردانه ${word}`, categoryId: 'bottom.trousers', gender: 'MALE' },
    [{ colorName: 'طوسی', size: '42', priceRial: '16500000' }],
  );
  await expect
    .poll(
      async () => {
        const res = await request.get(`${API}/v1/public/search`, { params: { q: word } });
        return res.ok() ? ((await res.json()) as { total: number }).total : -1;
      },
      { timeout: 30_000 },
    )
    .toBe(2);

  await page.goto('/');
  await page.getByTestId('stylist-link').click();
  await expect(page).toHaveURL(/\/stylist$/);
  // Only the text is required (owner, 1405/09/22): an empty text is refused in the page.
  await page.getByTestId('stylist-text').fill('   ');
  await page.getByTestId('stylist-submit').click();
  await expect(page.getByTestId('stylist-outfit')).toHaveCount(0);

  // Budget, occasion and gender come from the text; no other field is filled.
  await page.getByTestId('stylist-text').fill('یه ست مردانه برای اداره تا ۹ میلیون می‌خوام');
  await page.getByTestId('stylist-submit').click();
  const outfits = page.getByTestId('stylist-outfit');
  await expect(outfits.first()).toBeVisible();
  await expect(page.getByTestId('stylist-question')).toHaveCount(0);
  // What was understood is shown on its own line, not pressed in the form (48dfeae, ADR 0046).
  await expect(page.getByTestId('stylist-understood')).toContainText('اداری');
  await expect(page.getByTestId('stylist-occasion-OFFICE')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByTestId('stylist-total').first()).toContainText('تومان');
  await expect(page.getByTestId('stylist-total').first()).not.toContainText(/[0-9]/);
  await expectNoHorizontalScroll(page);
  // ADR 0061 «درست فهمیدیم؟»: no → coded reasons → sent, thanked (rule 11).
  await page.getByTestId('stylist-feedback-no').click();
  await expect(page.getByTestId('stylist-feedback-send')).toBeDisabled();
  await page.getByTestId('stylist-feedback-reason').first().click();
  const sent = page.waitForResponse(
    (r) => r.url().endsWith('/v1/public/stylist/feedback') && r.request().method() === 'POST',
  );
  await page.getByTestId('stylist-feedback-send').click();
  expect((await sent).status()).toBe(200);
  await expect(page.getByTestId('stylist-feedback-thanks')).toBeVisible();

  const call1 = page.waitForRequest((r) => r.url().endsWith('/v1/public/stylist'));
  await page.getByTestId('stylist-swap').first().click();
  const body = (await call1).postDataJSON() as { need: { exclude: string[] } };
  expect(body.need.exclude.length).toBe(1);
});

/* Owner, 1405/09/23: the shopper may write any story, so the page gives ideas: a few simple
   samples under «چه می‌خواهید؟» that fill the field, and a random (sometimes odd) idea as the
   placeholder of the stylist field and of the search box, changing while the field is empty. */
test('the stylist and the search box give ideas; a sample fills the field', async ({ page }) => {
  await page.goto('/stylist');
  const text = page.getByTestId('stylist-text');
  await expect(text).toHaveAttribute('placeholder', /^مثلاً: .+/);
  const search = page.getByTestId('discovery-q');
  await expect(search).toHaveAttribute('placeholder', /^مثلاً: .+/);
  // The idea changes while the field stays empty.
  const first = await text.getAttribute('placeholder');
  await expect.poll(() => text.getAttribute('placeholder'), { timeout: 15_000 }).not.toBe(first);
  const sample = page.getByTestId('stylist-sample').first();
  const sampleText = (await sample.textContent()) ?? '';
  await sample.click();
  await expect(text).toHaveValue(sampleText);
  // A sample only fills the field; nothing is asked yet.
  await expect(page.getByTestId('stylist-outfit')).toHaveCount(0);
});

test('clearing a budget removes the previous limit from the next request', async ({ page }) => {
  await page.goto('/stylist');
  await page.getByTestId('stylist-text').fill('ست مردانه برای اداره');
  await page.locator('.look-settings summary').click();
  const budget = page.getByTestId('stylist-budget');
  for (const amount of ['۹۰۰۰۰۰۰', '']) {
    await budget.fill(amount);
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/v1/public/stylist') && r.request().method() === 'POST',
    );
    await page.getByTestId('stylist-submit').click();
    const res = await response;
    expect(res.ok()).toBe(true);
    const need = (res.request().postDataJSON() as { need: { budgetRial?: string } }).need;
    if (amount) expect(need.budgetRial).toBe('90000000');
    else expect(need).not.toHaveProperty('budgetRial');
  }
});
