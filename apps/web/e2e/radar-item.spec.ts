import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { createPrismaClient } from '@stylist/db';
import { expectNoHorizontalScroll, test } from './helpers';

/* ADR 0057: an item of a brand that is not on the platform has a page like a shop's product
   (photo place, price and discount, colours, sizes, category), and the only way to buy is the
   brand's own site through our counting link, in a new tab. An expired price has no page. */

test('radar item page: same details, buy only on the brand site, never with an old price', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const db = createPrismaClient(process.env.DATABASE_URL ?? '');
  const tag = randomUUID().slice(0, 8);
  const source = await db.radarSource.create({
    data: {
      name: `برند نمونه ${tag}`,
      domain: `brand-item-${tag}.ir`,
      baseUrl: `https://brand-item-${tag}.ir`,
      method: 'SITEMAP_JSONLD',
    },
  });
  const id = `rdr_e2e_item_${tag}`;
  const now = Date.now();
  try {
    await db.radarItem.create({
      data: {
        id,
        sourceId: source.id,
        url: `https://brand-item-${tag}.ir/product/shirt-1/`,
        title: 'شومیز کتان آستین بلند',
        titleNorm: 'شومیز کتان آستین بلند',
        category: 'top.shirt',
        gender: 'FEMALE',
        colors: ['سفید', 'آبی'],
        sizes: ['s', 'm', 'l'],
        priceRial: 18_000_000n,
        regularRial: 24_000_000n,
        inStock: true,
        fetchedAt: new Date(now - 2 * 3_600_000),
        expiresAt: new Date(now + 4 * 3_600_000),
      },
    });

    await page.goto(`/r/${id}?l=123&p=2`);
    const item = page.getByTestId('radar-item');
    await expect(item.getByRole('heading', { level: 1 })).toHaveText('شومیز کتان آستین بلند');
    await expect(item).toContainText(`برند نمونه ${tag}`);
    await expect(page.getByTestId('radar-item-badge')).toHaveText('خرید از سایت برند');
    await expect(page.getByTestId('radar-item-price')).toContainText('۱٬۸۰۰٬۰۰۰');
    await expect(item).toContainText('۲۵٪ تخفیف');
    await expect(page.getByTestId('radar-item-price-at')).toContainText('۲ ساعت پیش');
    await expect(page.getByTestId('radar-item-colors')).toContainText('آبی');
    await expect(page.getByTestId('radar-item-sizes')).toContainText('M');
    const buy = page.getByTestId('radar-item-buy');
    await expect(buy).toContainText(`خرید از سایت برند نمونه ${tag}`);
    await expect(buy).toHaveAttribute('href', `/v1/public/go/${id}?l=123&p=2`);
    await expect(buy).toHaveAttribute('target', '_blank');
    // No buying, cart or try-on here, and the page is not offered to search engines.
    await expect(page.getByRole('button', { name: /سبد|سفارش|پرو/ })).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expectNoHorizontalScroll(page);

    // A price older than the TTL is never shown as current.
    const old = `${id}_old`;
    await db.radarItem.create({
      data: {
        id: old,
        sourceId: source.id,
        url: `https://brand-item-${tag}.ir/product/shirt-2/`,
        title: 'شومیز قدیمی',
        titleNorm: 'شومیز قدیمی',
        priceRial: 9_000_000n,
        inStock: true,
        fetchedAt: new Date(now - 7 * 3_600_000),
        expiresAt: new Date(now - 3_600_000),
      },
    });
    expect((await page.goto(`/r/${old}`))?.status()).toBe(404);
  } finally {
    await db.radarSource.delete({ where: { id: source.id } });
    await db.$disconnect();
  }
});
