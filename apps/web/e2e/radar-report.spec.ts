import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { expect } from '@playwright/test';
import { createPrismaClient } from '@stylist/db';
import { consoleAdmin } from './console';
import { test } from './helpers';

/* ADR 0053, ADR 0055: the brand report of a radar shop in the console, and its printed form (the
   PDF the owner sends): a cover with the owner's note, the numbers, no console menu or controls. */

test('radar brand report: numbers on screen, a clean A4 print with the owner note', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one print check is enough');
  test.setTimeout(180_000);
  const db = createPrismaClient(process.env.DATABASE_URL ?? '');
  const tag = randomUUID().slice(0, 8);
  const source = await db.radarSource.create({
    data: {
      name: `برند آزمایشی ${tag}`,
      domain: `brand-${tag}.ir`,
      baseUrl: `https://brand-${tag}.ir`,
      method: 'SITEMAP_JSONLD',
    },
  });
  const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  try {
    await db.radarItemDay.create({
      data: {
        day: today,
        itemId: `rdr_e2e_${tag}`,
        sourceId: source.id,
        title: 'مانتو کتان بلند',
        impressions: 40,
        positionSum: 120,
        clicks: 5,
      },
    });
    await db.radarClick.create({ data: { sourceId: source.id, day: today, clicks: 5 } });
    await db.radarQueryDay.create({
      data: { day: today, sourceId: source.id, query: 'مانتو کتان', impressions: 12, clicks: 3 },
    });

    await consoleAdmin(page, 'SUPPORT');
    await page.goto(`/admin/radar/${source.id}`);
    const report = page.getByTestId('radar-report');
    await expect(report.getByTestId('radar-report-totals')).toContainText('۴۰');
    await expect(report.getByTestId('radar-report-items')).toContainText('مانتو کتان بلند');
    await expect(report.getByTestId('radar-report-queries')).toContainText('مانتو کتان');
    const note = page.getByTestId('radar-report-note');
    await expect(note).toHaveValue(new RegExp(`برند آزمایشی ${tag}`));
    await note.fill('سلام، گزارش ماه شما آماده است.');
    // ADR 0056: the daily chart is an ECharts SVG (sharp in print), with both series.
    await expect(page.getByTestId('radar-report-chart').locator('svg')).toBeVisible();
    // Bars of both counts are drawn (light: impressions, dark: clicks), and the HTML legend names them.
    await expect(
      page.getByTestId('radar-report-chart').locator('path[fill="#c4b5fd"]'),
    ).not.toHaveCount(0);
    await expect(
      page.getByTestId('radar-report-chart').locator('path[fill="#4c1d95"]'),
    ).not.toHaveCount(0);
    await expect(page.getByText('دیده شدن', { exact: true }).first()).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(`گزارش برند آزمایشی ${tag}`));

    // The printed page: cover and note in, console menu, controls and the note box out.
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByTestId('radar-report-note-print')).toHaveText(
      'سلام، گزارش ماه شما آماده است.',
    );
    await expect(page.getByRole('heading', { level: 1 })).toContainText('گزارش عملکرد');
    await expect(page.getByTestId('radar-report-send')).toBeHidden();
    await expect(page.getByTestId('admin-role')).toBeHidden();
    await expect(page.getByRole('link', { name: 'رادار بازار' }).first()).toBeHidden();
    // The chart redraws for the narrower print width (ResizeObserver, then a 400 ms animation).
    await page.waitForTimeout(800);
    await page.pdf({
      path: path.join(info.outputDir, 'radar-report.pdf'),
      format: 'A4',
      printBackground: true,
    });
  } finally {
    await db.radarSource.delete({ where: { id: source.id } });
    await db.$disconnect();
  }
});
