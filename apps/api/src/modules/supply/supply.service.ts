import { Inject, Injectable } from '@nestjs/common';
import {
  FORECAST_HISTORY_WEEKS,
  FORECAST_HORIZON_WEEKS,
  type ForecastReport,
  type SizeCurveReport,
  type SizeTally,
  type SustainabilityReport,
  type WeeklySeries,
  allocateRun,
  confidenceOf,
  forecastRange,
  forecastUnits,
  naiveUnits,
  shopPrior,
  sizeCurve,
  wape,
} from '@stylist/contracts';
import { z } from 'zod';
import { PrismaService } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { AnalyticsService } from '../analytics';
import { ProductsService } from '../catalog';
import { ReturnsService } from '../returns';
import { SearchService } from '../search';
import { OrdersService } from '../storefront';

const WEEK_MS = 7 * 24 * 3600 * 1000;
/** Emission per return shipment in grams CO2e [تصمیم مالک]; unset = no CO2 figure at all. */
export const CO2_PER_SHIPMENT_KEY = 'supply.co2GramsPerShipment';
/** A category's size curve from fewer sold units than this is LOW confidence. */
const CURVE_MIN_UNITS = 30;

const add = (xs: number[], i: number, n: number) => {
  xs[i] = (xs[i] ?? 0) + n;
};
const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/**
 * M4.5 (ADR 0040): demand forecast, size curves and the sustainability report of one shop, from
 * its own sales, returns and storefront interest. Reads through the owning modules' public
 * services only (rule 2), in the shop's tenant transaction (rule 3). Nothing here is a promise:
 * forecasts carry a range and a confidence, and «fewer returns» comes only from the A/B test.
 */
@Injectable()
export class SupplyService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(ReturnsService) private readonly returns: ReturnsService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(SearchService) private readonly search: SearchService,
  ) {}

  /** Weekly series per product over the last `weeks` whole weeks ending at `now`. */
  private async series(
    shopId: string,
    weeks: number,
    now: Date,
  ): Promise<Map<string, WeeklySeries>> {
    const from = new Date(now.getTime() - weeks * WEEK_MS);
    const week = (d: Date) =>
      Math.min(weeks - 1, Math.max(0, Math.floor((d.getTime() - from.getTime()) / WEEK_MS)));
    const out = new Map<string, WeeklySeries>();
    const of = (productId: string): WeeklySeries => {
      let s = out.get(productId);
      if (!s) {
        const zeros = () => Array.from({ length: weeks }, () => 0);
        s = {
          units: zeros(),
          views: zeros(),
          tryons: zeros(),
          clicks: zeros(),
          searches: zeros(),
          returns: zeros(),
        };
        out.set(productId, s);
      }
      return s;
    };
    const [lines, events, signals] = await Promise.all([
      this.prisma.forShop(shopId, (tx) => this.orders.datedLines(tx, shopId, from)),
      this.prisma.forShop(shopId, (tx) => this.returns.datedEvents(tx, shopId, from)),
      this.analytics.productSignals(shopId, from, now),
    ]);
    for (const l of lines) add(of(l.productId).units, week(l.at), l.units);
    for (const e of events.sales) add(of(e.productId).units, week(e.at), e.units);
    for (const e of events.returns) add(of(e.productId).returns, week(e.at), e.units);
    for (const sgn of signals) {
      const s = of(sgn.productId);
      const i = week(sgn.at);
      if (sgn.kind === 'VIEW') add(s.views, i, sgn.count);
      else if (sgn.kind === 'TRYON') add(s.tryons, i, sgn.count);
      else add(s.clicks, i, sgn.count);
    }
    // Search clicks only for products this shop already has in the series (its own ids).
    for (const c of await this.search.productClicks([...out.keys()], from, now)) {
      const s = out.get(c.productId);
      if (s?.searches) add(s.searches, week(c.at), c.count);
    }
    return out;
  }

  /**
   * Units of the next FORECAST_HORIZON_WEEKS per product. The method is chosen by a backtest on
   * the shop's own data: the last horizon weeks are held out and forecast from the weeks before;
   * the model is used only when its error is below the naive «same as the last weeks».
   */
  async forecast(shopId: string, now: Date = new Date()): Promise<ForecastReport> {
    const h = FORECAST_HORIZON_WEEKS;
    const all = await this.series(shopId, FORECAST_HISTORY_WEEKS, now);
    const cut = (xs: number[]) => xs.slice(0, xs.length - h);
    const trains = new Map<string, WeeklySeries>();
    for (const [id, s] of all) {
      trains.set(id, {
        units: cut(s.units),
        views: cut(s.views),
        tryons: cut(s.tryons),
        clicks: cut(s.clicks),
        searches: cut(s.searches ?? []),
        returns: cut(s.returns),
      });
    }
    const trainPrior = shopPrior([...trains.values()]);
    const prior = shopPrior([...all.values()]);
    const tested = [...all.entries()].map(([id, s]) => {
      const train = trains.get(id) ?? s;
      const actual = s.units.slice(-h).reduce((a, b) => a + b, 0);
      return {
        model: { forecast: forecastUnits(train, h, trainPrior), actual },
        naive: { forecast: naiveUnits(train.units, h), actual },
      };
    });
    const modelWape = wape(tested.map((t) => t.model));
    const naiveWape = wape(tested.map((t) => t.naive));
    const method =
      modelWape !== null && (naiveWape === null || modelWape < naiveWape) ? 'MODEL' : 'NAIVE';
    const used = method === 'MODEL' ? modelWape : naiveWape;
    const briefs = await this.prisma.forShop(shopId, (tx) =>
      this.products.sizingBriefs(tx, shopId, [...all.keys()]),
    );
    const products: ForecastReport['products'] = [];
    for (const [productId, s] of all) {
      const brief = briefs.get(productId);
      if (!brief) continue;
      const units = method === 'MODEL' ? forecastUnits(s, h, prior) : naiveUnits(s.units, h);
      const sold = s.units.reduce((a, b) => a + b, 0);
      const weeksWithData = s.units.findIndex((u, i) => u > 0 || (s.views[i] ?? 0) > 0);
      const weeks = weeksWithData < 0 ? 0 : s.units.length - weeksWithData;
      products.push({
        productId,
        title: brief.title,
        categoryId: brief.categoryId,
        history: s.units,
        units: round(units, 1),
        range: forecastRange(units, used),
        confidence: confidenceOf(weeks, sold, used),
      });
    }
    products.sort((a, b) => b.units - a.units);
    return {
      generatedAt: now.toISOString(),
      historyWeeks: FORECAST_HISTORY_WEEKS,
      horizonWeeks: h,
      backtest: {
        wape: modelWape === null ? null : round(modelWape),
        naiveWape: naiveWape === null ? null : round(naiveWape),
        method,
      },
      products,
    };
  }

  /** Production share per size of each category the shop sells, for a run of `run` units. */
  async sizeCurves(shopId: string, run: number): Promise<SizeCurveReport> {
    const tallies = await this.prisma.forShop(shopId, async (tx) => {
      const sold = await this.orders.soldUnits(tx, shopId);
      const events = await this.returns.sizeTallies(tx, shopId);
      const ids = [
        ...new Set([...sold.lines.map((l) => l.productId), ...events.map((e) => e.productId)]),
      ];
      const briefs = await this.products.sizingBriefs(tx, shopId, ids);
      const byCat = new Map<string, Map<string, SizeTally>>();
      const tally = (productId: string, size: string) => {
        const cat = briefs.get(productId)?.categoryId;
        if (!cat || !size) return null;
        const m = byCat.get(cat) ?? new Map<string, SizeTally>();
        byCat.set(cat, m);
        const t = m.get(size) ?? { size, sold: 0, small: 0, large: 0 };
        m.set(size, t);
        return t;
      };
      for (const l of sold.lines) {
        const t = tally(l.productId, l.size);
        if (t) t.sold += l.units;
      }
      for (const e of events) {
        const t = tally(e.productId, e.size);
        if (!t) continue;
        if (e.kind === 'SALE') t.sold += e.units;
        else if (e.kind === 'SMALL') t.small += e.units;
        else t.large += e.units;
      }
      return byCat;
    });
    const categories: SizeCurveReport['categories'] = [];
    for (const [categoryId, m] of tallies) {
      const rows = [...m.values()];
      const soldUnits = rows.reduce((a, r) => a + r.sold, 0);
      const fitReturns = rows.reduce((a, r) => a + r.small + r.large, 0);
      const curve = sizeCurve(rows);
      const units = new Map(allocateRun(curve, run).map((a) => [a.size, a.units]));
      categories.push({
        categoryId,
        soldUnits,
        fitReturns,
        confidence:
          soldUnits >= CURVE_MIN_UNITS * 3
            ? 'HIGH'
            : soldUnits >= CURVE_MIN_UNITS
              ? 'MEDIUM'
              : 'LOW',
        sizes: curve.map((c) => ({
          size: c.size,
          soldShare: round(c.soldShare),
          share: round(c.share),
          units: units.get(c.size) ?? 0,
        })),
      });
    }
    categories.sort((a, b) => b.soldUnits - a.soldUnits);
    return { categories, run };
  }

  /**
   * Only the M3.3 A/B test of size advice can say «fewer returns»: shown when it says FEWER, with
   * the 95 % interval of the difference; avoided returns are counted on the orders that saw advice.
   */
  async sustainability(shopId: string): Promise<SustainabilityReport> {
    const { adviceAb } = await this.returns.report(shopId);
    const shown = adviceAb.arms.find((a) => a.arm === 'SHOWN');
    const hidden = adviceAb.arms.find((a) => a.arm === 'HIDDEN');
    let measured: SustainabilityReport['measured'] = null;
    if (adviceAb.verdict === 'FEWER' && shown && hidden && shown.orders > 0 && hidden.orders > 0) {
      const ps = shown.sizeReturns / shown.orders;
      const ph = hidden.sizeReturns / hidden.orders;
      const se = Math.sqrt((ps * (1 - ps)) / shown.orders + (ph * (1 - ph)) / hidden.orders);
      const diff = ph - ps;
      const avoidedReturns = Math.max(0, Math.round(diff * shown.orders));
      const avoidedShipments = avoidedReturns * 2;
      const factor = z
        .number()
        .positive()
        .max(100_000)
        .nullable()
        .catch(null)
        .parse((await this.settings.raw(CO2_PER_SHIPMENT_KEY)) ?? null);
      measured = {
        points: round(diff * 100, 2),
        interval: [round((diff - 1.96 * se) * 100, 2), round((diff + 1.96 * se) * 100, 2)],
        avoidedReturns,
        avoidedShipments,
        co2Kg: factor === null ? null : round((avoidedShipments * factor) / 1000, 1),
      };
    }
    return { verdict: adviceAb.verdict, arms: adviceAb.arms, measured };
  }
}
