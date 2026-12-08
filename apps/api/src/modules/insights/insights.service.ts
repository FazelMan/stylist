import { Inject, Injectable } from '@nestjs/common';
import {
  type ImageArm,
  type InsightPeriod,
  type Insights,
  ZERO_RESULT_MIN_COUNT,
  abVerdict,
} from '@stylist/contracts';
import { AnalyticsService } from '../analytics';
import { ReferralsService } from '../billing';
import { CategoriesService, ProductsService } from '../catalog';
import { JobsService } from '../jobs';
import { SearchService } from '../search';
import { ShopsService } from '../shops';
import { OrderIntentsService } from '../storefront';
import { periodOf, rate } from './insights-math';

/**
 * The seller's dashboard (M2.8, ADR 0027). Reads only through the public services of the
 * modules that own the data (rule 2), each in a tenant transaction of the shop (rule 3).
 */
@Injectable()
export class InsightsService {
  constructor(
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Inject(OrderIntentsService) private readonly orders: OrderIntentsService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(SearchService) private readonly search: SearchService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(ReferralsService) private readonly referrals: ReferralsService,
  ) {}

  async get(shopId: string, days: InsightPeriod, now: Date = new Date()): Promise<Insights> {
    const { from, to, keys } = periodOf(days, now);
    const shop = await this.shops.byId(shopId);
    const [views, orders, tryons, missing, eligible, categoryIds, referrals] = await Promise.all([
      this.analytics.shopViews(shopId, from, to),
      this.orders.stats(shopId, from, to),
      this.jobs.tryonStats(shopId, from, to),
      this.products.missingMeasurements(shopId),
      this.products.imageAbEligible(shopId),
      this.products.activeCategoryIds(shopId),
      this.referrals.summary(shopId, from, to),
    ]);
    const terms: string[] = [];
    for (const id of categoryIds) {
      const c = await this.categories.find(id).catch(() => null);
      if (c && c.nameFa.trim().length >= 3) terms.push(c.nameFa.trim());
    }
    const zero = await this.search.zeroResultsFor(
      { categoryIds, terms },
      from,
      to,
      ZERO_RESULT_MIN_COUNT,
    );
    const total = orders.byChannel.reduce((a, c) => a + c.count, 0);
    const arm = (a: ImageArm) => ({
      arm: a,
      views: views.byArm[a] ?? 0,
      orderClicks: orders.byArm[a] ?? 0,
      rate: rate(orders.byArm[a] ?? 0, views.byArm[a] ?? 0),
    });
    const original = arm('ORIGINAL_FIRST');
    const ai = arm('AI_FIRST');
    const v = abVerdict(
      { views: original.views, clicks: original.orderClicks },
      { views: ai.views, clicks: ai.orderClicks },
    );
    return {
      days,
      from: from.toISOString(),
      to: to.toISOString(),
      views: { shop: views.shop, product: views.product },
      tryons: { started: tryons.started, delivered: tryons.delivered },
      orderClicks: { total, fromSearch: orders.fromSearch, byChannel: orders.byChannel },
      tryonToOrder: {
        tryons: tryons.delivered,
        orders: orders.afterTryOn,
        rate: rate(orders.afterTryOn, tryons.delivered),
      },
      daily: keys.map((day) => ({
        day,
        views: views.daily.get(day) ?? 0,
        orderClicks: orders.daily.get(day) ?? 0,
        tryons: tryons.daily.get(day) ?? 0,
      })),
      missingMeasurements: missing,
      zeroResultSearches: zero,
      searchReferrals: referrals,
      imageAb: {
        enabled: shop.imageAbTest,
        eligibleProducts: eligible,
        arms: [original, ai],
        verdict: v === 'A' ? 'ORIGINAL_FIRST' : v === 'B' ? 'AI_FIRST' : v,
      },
    };
  }
}
