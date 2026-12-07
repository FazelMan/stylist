import { expect } from '@playwright/test';
import { t } from '@stylist/i18n';
import { expectNoHorizontalScroll, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

// phase-2 M2.4: «با چی ست کنم؟» on a storefront product page.
test('outfits: shown under the product, explained, linked, with feedback', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const s = await seller(request);
  const tee = await activeProduct(request, s, { title: 'تی‌شرت نخی', categoryId: 'top.tshirt' }, [
    { colorName: 'سفید', size: 'M', priceRial: '5000000' },
  ]);
  const jeans = await activeProduct(
    request,
    s,
    { title: 'جین راسته', categoryId: 'bottom.jeans' },
    [{ colorName: 'آبی جین', size: '38', priceRial: '9000000' }],
  );
  await activeProduct(request, s, { title: 'دامن پلیسه', categoryId: 'bottom.skirt' }, [
    { colorName: 'مشکی', size: 'S', priceRial: '7000000' },
  ]);
  await activeProduct(request, s, { title: 'کت کتان', categoryId: 'outer.jacket' }, [
    { colorName: 'کرم', size: 'M', priceRial: '15000000' },
  ]);
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);

  await page.goto(`/s/${s.slug}/p/${tee}`);
  const section = page.getByTestId('outfits');
  await expect(section.getByRole('heading', { name: t('outfits.title') })).toBeVisible();
  const outfits = section.getByTestId('outfit');
  await expect(outfits.first()).toBeVisible();
  expect(await outfits.count()).toBeGreaterThanOrEqual(2);
  await expect(outfits.first().getByTestId('outfit-why')).toContainText(
    t('outfits.facts.NEUTRAL_BASE'),
  );
  await expect(outfits.first().getByTestId('outfit-total')).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Feedback with a coded reason.
  const [fb] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith('/v1/public/outfit-feedback')),
    (async () => {
      await outfits.first().getByTestId('outfit-no').click();
      await outfits
        .first()
        .getByRole('button', { name: t('outfits.reasons.COLORS_CLASH') })
        .click();
      await outfits.first().getByTestId('outfit-feedback-send').click();
    })(),
  ]);
  expect(fb.postDataJSON()).toMatchObject({ helpful: false, reasons: ['COLORS_CLASH'] });
  await expect(outfits.first().getByText(t('outfits.thanks'))).toBeVisible();

  // An item links to its own page.
  await section.getByRole('link', { name: 'جین راسته' }).first().click();
  await expect(page).toHaveURL(new RegExp(`/p/${jeans}$`));
  await expect(page.getByTestId('product-title')).toHaveText('جین راسته');
});
