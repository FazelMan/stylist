import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { createPrismaClient } from '@stylist/db';
import { expectNoHorizontalScroll, login, test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

/* M4.5 (ADR 0040): a producer opens «production and supply»: a forecast shown as a range with its
   confidence, the size split of a 200-piece run (M's «too small» returns moved to L), and a
   sustainability section that claims nothing without the A/B test. */

test('supply: forecast range, size split of a run, no claim without the A/B test', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const s = await seller(request);
  const id = await activeProduct(
    request,
    s,
    { title: 'مانتو کتان بلند', categoryId: 'outer.manteau' },
    ['S', 'M', 'L'].map((size) => ({ colorName: 'مشکی', size, priceRial: '18900000' })),
  );
  const product = await call<{ variants: { id: string; size: string }[] }>(
    request,
    s.token,
    'GET',
    `/v1/shops/${s.shopId}/products/${id}`,
  );
  const db = createPrismaClient(process.env.DATABASE_URL ?? '');
  const owner = await db.shopMember.findFirstOrThrow({
    where: { shopId: s.shopId },
    select: { userId: true },
  });
  const day = 24 * 3600 * 1000;
  // Unique per run and project (mobile and desktop run at the same time).
  const run = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  let n = 0;
  for (let w = 0; w < 10; w++) {
    for (const [size, units] of [
      ['S', 1],
      ['M', 3],
      ['L', 2],
    ] as const) {
      const v = product.variants.find((x) => x.size === size);
      const order = await db.order.create({
        data: {
          shopId: s.shopId,
          userId: owner.userId,
          code: `E${run}${String(++n).padStart(3, '0')}`,
          status: 'DELIVERED',
          paymentMethod: 'ARRANGE',
          itemsRial: 18_900_000n * BigInt(units),
          totalRial: 18_900_000n * BigInt(units),
          recipientName: 'مریم احمدی',
          phone: '+989121112233',
          province: 'اصفهان',
          city: 'اصفهان',
          address: 'خیابان چهارباغ، کوچه ششم، پلاک ۸',
          postalCode: '8134567890',
          createdAt: new Date(Date.now() - (7 * w + 2) * day),
        },
      });
      const item = await db.orderItem.create({
        data: {
          orderId: order.id,
          shopId: s.shopId,
          productId: id,
          variantId: v?.id ?? '',
          title: 'مانتو کتان بلند',
          colorName: 'مشکی',
          size,
          unitPriceRial: 18_900_000n,
          quantity: units,
        },
      });
      if (size === 'M') {
        await db.returnEvent.create({
          data: {
            shopId: s.shopId,
            productId: id,
            size: 'M',
            reason: 'SMALL',
            quantity: 1,
            source: 'PANEL',
            orderItemId: item.id,
          },
        });
      }
    }
  }
  await db.$disconnect();

  await login(page, s.phone);
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.goto('/dashboard/supply');
  await expect(page.getByTestId('supply-forecast').first()).toContainText('مانتو کتان بلند');
  await expect(page.getByTestId('supply-forecast').first()).toContainText('بین');
  await expect(page.getByTestId('supply-forecast').first()).toContainText('اطمینان');
  await expect(page.getByTestId('supply-backtest')).toContainText('روش');

  await page.getByTestId('supply-run').fill('۲۰۰');
  const curve = page.getByTestId('supply-curve').first();
  await expect(curve).toContainText('مانتو');
  const readUnits = () =>
    Promise.all(
      ['S', 'M', 'L'].map(async (size) =>
        Number(
          (await page.getByTestId(`supply-units-${size}`).innerText()).replace(/[۰-۹]/g, (d) =>
            String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)),
          ),
        ),
      ),
    );
  // The split reloads after the run changes: wait for the 200-piece answer.
  await expect.poll(async () => (await readUnits()).reduce((a, b) => a + b, 0)).toBe(200);
  const units = await readUnits();
  expect(units[2]).toBeGreaterThan(units[1] ?? 0);

  await expect(page.getByTestId('supply-green')).toContainText('بدون گروه کنترل');
  await expectNoHorizontalScroll(page);
});
