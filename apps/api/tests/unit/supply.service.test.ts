// M4.5 (ADR 0040): supply rules with fakes — the reduction claim comes only from a FEWER A/B
// verdict (with its interval), CO2 only with the operator's factor, and the forecast falls back to
// the naive method when the model does not beat it on the shop's own backtest.
import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../../src/infra/prisma.service';
import type { SettingsService } from '../../src/infra/settings.service';
import type { AnalyticsService } from '../../src/modules/analytics';
import type { ProductsService } from '../../src/modules/catalog';
import type { ReturnsService } from '../../src/modules/returns';
import type { SearchService } from '../../src/modules/search';
import type { OrdersService } from '../../src/modules/storefront';
import { SupplyService } from '../../src/modules/supply';

type Arm = { arm: 'SHOWN' | 'HIDDEN'; orders: number; sizeReturns: number; rate: number | null };

function make(opts: {
  verdict?: string;
  arms?: Arm[];
  co2?: unknown;
  lines?: { productId: string; size: string; units: number; at: Date }[];
  signals?: { productId: string; kind: 'VIEW' | 'TRYON' | 'CLICK'; at: Date; count: number }[];
  searchClicks?: { productId: string; at: Date; count: number }[];
}) {
  const tx = {};
  return new SupplyService(
    { forShop: (_s: string, fn: (t: unknown) => unknown) => fn(tx) } as unknown as PrismaService,
    { raw: () => Promise.resolve(opts.co2) } as unknown as SettingsService,
    { productSignals: () => Promise.resolve(opts.signals ?? []) } as unknown as AnalyticsService,
    {
      datedLines: () => Promise.resolve(opts.lines ?? []),
      soldUnits: () => Promise.resolve({ lines: [], ordersByArm: {} }),
    } as unknown as OrdersService,
    {
      report: () =>
        Promise.resolve({
          adviceAb: {
            enabled: true,
            arms: opts.arms ?? [],
            verdict: opts.verdict ?? 'NO_TEST',
            claim: null,
          },
        }),
      datedEvents: () => Promise.resolve({ sales: [], returns: [] }),
      sizeTallies: () => Promise.resolve([]),
    } as unknown as ReturnsService,
    {
      sizingBriefs: (_tx: unknown, _s: string, ids: string[]) =>
        Promise.resolve(
          new Map(
            ids.map((id) => [id, { title: 'مانتو', categoryId: 'outer.manteau', sizes: ['M'] }]),
          ),
        ),
    } as unknown as ProductsService,
    {
      productClicks: () => Promise.resolve(opts.searchClicks ?? []),
    } as unknown as SearchService,
  );
}

const DAY = 24 * 3600 * 1000;

const arms: Arm[] = [
  { arm: 'SHOWN', orders: 400, sizeReturns: 40, rate: 0.1 },
  { arm: 'HIDDEN', orders: 400, sizeReturns: 72, rate: 0.18 },
];

describe('SupplyService (M4.5)', () => {
  it('measures avoided returns only from a FEWER verdict, with its interval', async () => {
    const s = await make({ verdict: 'FEWER', arms }).sustainability('s');
    expect(s.measured).toMatchObject({
      points: 8,
      avoidedReturns: 32,
      avoidedShipments: 64,
      co2Kg: null,
    });
    const [low, high] = s.measured?.interval ?? [0, 0];
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(8);
    for (const verdict of ['NO_TEST', 'NOT_ENOUGH_DATA', 'NO_DIFFERENCE', 'MORE']) {
      expect((await make({ verdict, arms }).sustainability('s')).measured).toBeNull();
    }
  });

  it('shows CO2 only with a valid operator factor', async () => {
    expect(
      (await make({ verdict: 'FEWER', arms, co2: 450 }).sustainability('s')).measured?.co2Kg,
    ).toBe(28.8);
    expect(
      (await make({ verdict: 'FEWER', arms, co2: 'lots' }).sustainability('s')).measured?.co2Kg,
    ).toBeNull();
  });

  it('falls back to the naive method when the model does not beat it', async () => {
    const now = new Date('2026-12-13T12:00:00Z');
    // A flat series: the model cannot beat «same as the last weeks» (both exact).
    const lines = Array.from({ length: 12 }, (_, w) => ({
      productId: 'p1',
      size: 'M',
      units: 5,
      at: new Date(now.getTime() - (7 * w + 3) * 24 * 3600 * 1000),
    }));
    const f = await make({ lines }).forecast('s', now);
    expect(f.backtest.method).toBe('NAIVE');
    expect(f.products[0]).toMatchObject({ productId: 'p1', units: 20 });
    expect(f.products[0]?.range[0]).toBeLessThanOrEqual(20);
    expect(f.products[0]?.range[1]).toBeGreaterThanOrEqual(20);
  });

  it('uses the model when interest leads sales and the model wins the backtest', async () => {
    const now = new Date('2026-12-13T12:00:00Z');
    // Views (and search clicks) rise a week before sales do: 1 unit per 100 views. The naive
    // «same as the last 4 weeks» lags behind the rise; the interest-driven model follows it.
    const weeks = 12;
    const at = (w: number) => new Date(now.getTime() - ((weeks - 1 - w) * 7 + 3) * DAY);
    const views = (w: number) => 1000 + 300 * w;
    const lines = Array.from({ length: weeks }, (_, w) => ({
      productId: 'p1',
      size: 'M',
      units: Math.round(views(w) / 100),
      at: at(w),
    }));
    const signals = Array.from({ length: weeks }, (_, w) => ({
      productId: 'p1',
      kind: 'VIEW' as const,
      at: at(w),
      count: views(w),
    }));
    const searchClicks = [{ productId: 'p1', at: at(weeks - 1), count: 10 }];
    const f = await make({ lines, signals, searchClicks }).forecast('s', now);
    expect(f.backtest.method).toBe('MODEL');
    expect(f.backtest.wape ?? 1).toBeLessThan(f.backtest.naiveWape ?? 0);
    // The last 4 weeks sold 34+37+40+43 = 154 (the naive answer); if the rise goes on the next
    // 4 sell 46+49+52+55 = 202. The model expects more than the naive, and 202 is in its range.
    expect(f.products[0]?.units ?? 0).toBeGreaterThan(154);
    expect(f.products[0]?.range[1] ?? 0).toBeGreaterThanOrEqual(202);
  });

  it('is LOW confidence with little history, and the WAPE is unknown with no sales', async () => {
    const now = new Date('2026-12-13T12:00:00Z');
    const lines = [{ productId: 'p1', size: 'M', units: 2, at: new Date(now.getTime() - 3 * DAY) }];
    const f = await make({ lines }).forecast('s', now);
    expect(f.products[0]?.confidence).toBe('LOW');
    const none = await make({
      signals: [
        { productId: 'p1', kind: 'VIEW', at: new Date(now.getTime() - 3 * DAY), count: 40 },
      ],
    }).forecast('s', now);
    expect(none.backtest.wape).toBeNull();
    expect(none.products[0]?.confidence).toBe('LOW');
  });
});
