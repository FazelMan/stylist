import { chromium, expect } from '@playwright/test';
import lighthouse from 'lighthouse';
import { test } from './helpers';
import { activeProduct, call, seller } from './storefront-setup';

// phase-1 M1.4 acceptance: Lighthouse mobile Performance ≥ 85 and Accessibility ≥ 90 on the
// product page. Lighthouse's default config is mobile (emulated phone, simulated slow 4G and CPU
// throttling). Scores vary between runs, so the median of three runs is checked (Decision Q79).

const RUNS = 3;
const PORT = 9333;
const THRESHOLDS = { performance: 0.85, accessibility: 0.9 } as const;

const median = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

test('product page: Lighthouse mobile performance and accessibility', async ({
  request,
}, testInfo) => {
  // Lighthouse drives its own browser with its own phone emulation; one project is enough.
  test.skip(testInfo.project.name !== 'mobile-375', 'runs once, in the mobile project');
  test.setTimeout(300_000);

  const s = await seller(request);
  const productId = await activeProduct(
    request,
    s,
    { title: 'مانتو کتان', categoryId: 'outer.manteau', description: 'کتان خنک تابستانی.' },
    [
      { colorName: 'آبی', size: 'M', priceRial: '12500000' },
      { colorName: 'مشکی', size: 'L', priceRial: '13900000' },
    ],
  );
  await call(request, s.token, 'POST', `/v1/shops/${s.shopId}/publish`);
  const url = new URL(`/s/${s.slug}/p/${productId}`, testInfo.project.use.baseURL).toString();

  const browser = await chromium.launch({
    args: [`--remote-debugging-port=${String(PORT)}`],
    ...(process.env.PW_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PW_CHROMIUM_EXECUTABLE }
      : {}),
  });
  const scores: Record<keyof typeof THRESHOLDS, number[]> = { performance: [], accessibility: [] };
  try {
    // A first visit warms Next's ISR cache, as a real visitor after the first one would see it.
    const warm = await browser.newPage();
    await warm.goto(url);
    await expect(warm.getByRole('heading', { level: 1 })).toHaveText('مانتو کتان');
    await warm.close();
    for (let i = 0; i < RUNS; i++) {
      const result = await lighthouse(url, {
        port: PORT,
        output: 'json',
        logLevel: 'error',
        onlyCategories: Object.keys(THRESHOLDS),
      });
      if (!result) throw new Error('Lighthouse returned no result');
      expect(result.lhr.runtimeError).toBeUndefined();
      expect(result.lhr.finalDisplayedUrl).toBe(url);
      for (const key of Object.keys(THRESHOLDS) as (keyof typeof THRESHOLDS)[]) {
        scores[key].push(result.lhr.categories[key]?.score ?? 0);
      }
    }
  } finally {
    await browser.close();
  }

  const medians = {
    performance: median(scores.performance),
    accessibility: median(scores.accessibility),
  };
  testInfo.annotations.push({
    type: 'lighthouse',
    description: JSON.stringify({ scores, medians }),
  });
  expect(medians.performance).toBeGreaterThanOrEqual(THRESHOLDS.performance);
  expect(medians.accessibility).toBeGreaterThanOrEqual(THRESHOLDS.accessibility);
});
