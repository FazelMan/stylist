import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  type AdviceArm,
  type FitCounts,
  type FitEvidence,
  type FitOutcome,
  RETURN_REASONS,
  type RecordReturnBody,
  type ReturnReason,
  type ReturnsReport,
  SIZE_MODEL,
  type WooSalesEventsBody,
  ZERO_COUNTS,
  fitPosterior,
  isFitReason,
  pooledPrior,
  returnsAbVerdict,
  sumCounts,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { ExternalProductsService, ProductsService, PublicCatalogService } from '../catalog';
import { FeedbackService } from '../feedback';
import { ShopsService } from '../shops';
import { OrdersService } from '../storefront';

/** Fit counts by product, then by size ('' = size unknown). */
type CountMap = Map<string, Map<string, FitCounts>>;

const FIT_ANSWERS: Record<string, FitOutcome> = {
  SMALL: 'SMALL',
  OK: 'OK',
  LARGE: 'LARGE',
  SHORT: 'SHORT',
  LONG: 'LONG',
};

function bump(map: CountMap, productId: string, size: string | null, k: FitOutcome, n: number) {
  const bySize = map.get(productId) ?? new Map<string, FitCounts>();
  const c = bySize.get(size ?? '') ?? { ...ZERO_COUNTS };
  c[k] += n;
  bySize.set(size ?? '', c);
  map.set(productId, bySize);
}
const productCounts = (map: CountMap, productId: string): FitCounts =>
  sumCounts([...(map.get(productId)?.values() ?? [])]);

/**
 * M3.3 (ADR 0031): order and return events, the Bayesian size model and the seller report.
 * Reads orders, feedback, catalog and shops only through their services (CLAUDE.md rule 2).
 */
@Injectable()
export class ReturnsService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(ExternalProductsService) private readonly external: ExternalProductsService,
    @Inject(PublicCatalogService) private readonly publicCatalog: PublicCatalogService,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
    @Inject(OrdersService) private readonly orders: OrdersService,
  ) {}

  onModuleInit(): void {
    this.publicCatalog.provideFitEvidence((tx, shopId, productId, categoryId) =>
      this.evidence(tx, shopId, productId, categoryId),
    );
  }

  private async consented(shopId: string): Promise<boolean> {
    return (await this.shops.byId(shopId)).returnsConsent;
  }

  // ---------- events ----------

  /** A return recorded in the panel (OWNER or EDITOR), only with the shop's consent. */
  async record(shopId: string, body: RecordReturnBody): Promise<{ id: string }> {
    if (!(await this.consented(shopId))) throw new DomainError('RETURNS_CONSENT_REQUIRED');
    return this.prisma.forShop(shopId, async (tx) => {
      let data: Prisma.ReturnEventUncheckedCreateInput;
      if ('orderItemId' in body) {
        const line = await this.orders.lineForReturn(tx, shopId, body.orderItemId);
        if (!line) throw new DomainError('RETURN_LINE_NOT_FOUND');
        data = {
          shopId,
          productId: line.productId,
          size: line.size,
          reason: body.reason,
          quantity: Math.min(body.quantity, line.quantity),
          source: 'PANEL',
          orderItemId: body.orderItemId,
          adviceArm: line.adviceArm,
        };
      } else {
        const brief = (await this.products.sizingBriefs(tx, shopId, [body.productId])).get(
          body.productId,
        );
        if (!brief) throw new DomainError('PRODUCT_NOT_FOUND');
        if (!brief.sizes.includes(body.size)) throw new DomainError('RETURN_SIZE_UNKNOWN');
        data = {
          shopId,
          productId: body.productId,
          size: body.size,
          reason: body.reason,
          quantity: body.quantity,
          source: 'PANEL',
        };
      }
      try {
        return await tx.returnEvent.create({ data, select: { id: true } });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new DomainError('RETURN_ALREADY_RECORDED');
        }
        throw err;
      }
    });
  }

  /**
   * Signed events of the WooCommerce plugin. Without consent, or for a product the platform does
   * not know, an event is skipped (never an error: the plugin would only retry it). A resent line
   * is applied once.
   */
  async wooEvents(
    shopId: string,
    body: WooSalesEventsBody,
  ): Promise<{ accepted: number; skipped: number }> {
    if (!(await this.consented(shopId))) return { accepted: 0, skipped: body.events.length };
    let accepted = 0;
    for (const e of body.events) {
      const product = await this.external.find(shopId, e.wooProductId);
      if (!product) continue;
      await this.prisma.forShop(shopId, async (tx) => {
        if (e.kind === 'SALE') {
          await tx.saleEvent.upsert({
            where: { shopId_externalLineId: { shopId, externalLineId: e.lineId } },
            create: {
              shopId,
              productId: product.id,
              size: e.size,
              quantity: e.quantity,
              externalLineId: e.lineId,
            },
            update: {},
          });
        } else {
          await tx.returnEvent.upsert({
            where: {
              shopId_source_externalLineId: {
                shopId,
                source: 'WOOCOMMERCE',
                externalLineId: e.lineId,
              },
            },
            create: {
              shopId,
              productId: product.id,
              size: e.size,
              reason: e.reason ?? 'OTHER',
              quantity: e.quantity,
              source: 'WOOCOMMERCE',
              externalLineId: e.lineId,
            },
            update: {},
          });
        }
      });
      accepted += 1;
    }
    return { accepted, skipped: body.events.length - accepted };
  }

  // ---------- size model ----------

  /** Fit outcomes: «سایز مناسب بود؟» answers and the size reasons of returns. */
  private async counts(tx: TenantTx, shopId: string, productIds?: string[]): Promise<CountMap> {
    const map: CountMap = new Map();
    for (const r of await this.feedback.sizeFitCounts(shopId, productIds)) {
      const k = FIT_ANSWERS[r.fit];
      if (k) bump(map, r.productId, r.size, k, r.count);
    }
    const returns = await tx.returnEvent.groupBy({
      by: ['productId', 'size', 'reason'],
      where: { shopId, ...(productIds ? { productId: { in: productIds } } : {}) },
      _sum: { quantity: true },
    });
    for (const r of returns) {
      if (isFitReason(r.reason)) bump(map, r.productId, r.size, r.reason, r._sum.quantity ?? 0);
    }
    return map;
  }

  /** M4.5: dated WooCommerce sales and returns (any reason) of this shop since `from`. */
  async datedEvents(
    tx: TenantTx,
    shopId: string,
    from: Date,
  ): Promise<{
    sales: { productId: string; units: number; at: Date }[];
    returns: { productId: string; units: number; at: Date }[];
  }> {
    const [sales, returns] = await Promise.all([
      tx.saleEvent.findMany({
        where: { shopId, createdAt: { gte: from } },
        select: { productId: true, quantity: true, createdAt: true },
      }),
      tx.returnEvent.findMany({
        where: { shopId, createdAt: { gte: from } },
        select: { productId: true, quantity: true, createdAt: true },
      }),
    ]);
    const dated = (r: { productId: string; quantity: number; createdAt: Date }) => ({
      productId: r.productId,
      units: r.quantity,
      at: r.createdAt,
    });
    return { sales: sales.map(dated), returns: returns.map(dated) };
  }

  /**
   * M4.5: per product and size, the WooCommerce sales and the «too small» or «too large» returns
   * (platform order lines are counted by OrdersService.soldUnits).
   */
  async sizeTallies(
    tx: TenantTx,
    shopId: string,
  ): Promise<
    { productId: string; size: string; kind: 'SALE' | 'SMALL' | 'LARGE'; units: number }[]
  > {
    const [sales, returns] = await Promise.all([
      tx.saleEvent.groupBy({
        by: ['productId', 'size'],
        where: { shopId, size: { not: null } },
        _sum: { quantity: true },
      }),
      tx.returnEvent.groupBy({
        by: ['productId', 'size', 'reason'],
        where: { shopId, size: { not: null }, reason: { in: ['SMALL', 'LARGE'] } },
        _sum: { quantity: true },
      }),
    ]);
    return [
      ...sales.map((s) => ({
        productId: s.productId,
        size: s.size ?? '',
        kind: 'SALE' as const,
        units: s._sum.quantity ?? 0,
      })),
      ...returns.map((r) => ({
        productId: r.productId,
        size: r.size ?? '',
        kind: r.reason === 'SMALL' ? ('SMALL' as const) : ('LARGE' as const),
        units: r._sum.quantity ?? 0,
      })),
    ];
  }

  /** Product page evidence: sizes (with enough data) that the model is sure run off. */
  async evidence(
    tx: TenantTx,
    shopId: string,
    productId: string,
    categoryId: string,
  ): Promise<FitEvidence[]> {
    // Without the shop's consent nothing of its returns reaches the public product.
    if (!(await this.consented(shopId))) return [];
    const pool = await this.products.idsInCategory(tx, shopId, categoryId);
    const map = await this.counts(tx, shopId, pool);
    const own = map.get(productId);
    if (!own) return [];
    const group = sumCounts([...map.values()].flatMap((m) => [...m.values()]));
    const prior = pooledPrior(group);
    const out: FitEvidence[] = [];
    for (const [size, c] of own) {
      if (!size) continue;
      const p = fitPosterior(c, prior);
      if (p.runs) out.push({ size, runs: p.runs, probability: round(p.problem[p.runs]), n: p.n });
    }
    return out.sort((a, b) => a.size.localeCompare(b.size));
  }

  // ---------- report ----------

  async report(shopId: string): Promise<ReturnsReport> {
    const shop = await this.shops.byId(shopId);
    return this.prisma.forShop(shopId, async (tx) => {
      const map = await this.counts(tx, shopId);
      const returns = await tx.returnEvent.groupBy({
        by: ['productId', 'reason'],
        where: { shopId },
        _sum: { quantity: true },
      });
      const sold = await this.orders.soldUnits(tx, shopId);
      const sales = await tx.saleEvent.aggregate({ where: { shopId }, _sum: { quantity: true } });
      const soldUnits = sold.lines.reduce((s, l) => s + l.units, 0) + (sales._sum.quantity ?? 0);
      const byReason = new Map<ReturnReason, number>();
      const returnsOf = new Map<string, Map<string, number>>();
      for (const r of returns) {
        const n = r._sum.quantity ?? 0;
        const reason = r.reason as ReturnReason;
        byReason.set(reason, (byReason.get(reason) ?? 0) + n);
        const m = returnsOf.get(r.productId) ?? new Map<string, number>();
        m.set(r.reason, (m.get(r.reason) ?? 0) + n);
        returnsOf.set(r.productId, m);
      }
      const returnedUnits = [...byReason.values()].reduce((a, b) => a + b, 0);

      const ids = [...new Set([...map.keys(), ...returnsOf.keys()])];
      const briefs = await this.products.sizingBriefs(tx, shopId, ids);
      const byCategory = new Map<string, FitCounts[]>();
      for (const id of map.keys()) {
        const cat = briefs.get(id)?.categoryId ?? '';
        byCategory.set(cat, [...(byCategory.get(cat) ?? []), productCounts(map, id)]);
      }
      const fitFeedback = await this.feedback.sizeFitCounts(shopId);
      const feedbackOf = new Map<string, number>();
      for (const f of fitFeedback)
        feedbackOf.set(f.productId, (feedbackOf.get(f.productId) ?? 0) + f.count);

      const problems: ReturnsReport['problems'] = [];
      for (const id of map.keys()) {
        const brief = briefs.get(id);
        if (!brief) continue;
        const prior = pooledPrior(sumCounts(byCategory.get(brief.categoryId) ?? []));
        const post = fitPosterior(productCounts(map, id), prior);
        if (!post.runs) continue;
        const r = returnsOf.get(id) ?? new Map<string, number>();
        const nReturns = [...r.values()].reduce((a, b) => a + b, 0);
        const sizes = [...(map.get(id)?.entries() ?? [])]
          .filter(([size]) => size !== '')
          .map(([size, c]) => {
            const p = fitPosterior(c, prior);
            return { size, runs: p.runs, n: p.n };
          });
        problems.push({
          productId: id,
          title: brief.title,
          runs: post.runs,
          returnShare: nReturns > 0 ? round((r.get(post.runs) ?? 0) / nReturns) : null,
          returns: nReturns,
          feedback: feedbackOf.get(id) ?? 0,
          probability: round(post.problem[post.runs]),
          sizes,
        });
      }
      problems.sort((a, b) => b.probability - a.probability);

      return {
        modelVersion: SIZE_MODEL.version,
        consent: shop.returnsConsent,
        totals: {
          soldUnits,
          returnedUnits,
          rate: soldUnits > 0 ? round(returnedUnits / soldUnits) : null,
          byReason: RETURN_REASONS.filter((k) => byReason.has(k)).map((reason) => ({
            reason,
            count: byReason.get(reason) ?? 0,
          })),
        },
        problems,
        adviceAb: await this.adviceAb(tx, shopId, shop.adviceExperiment, sold.ordersByArm),
      };
    });
  }

  /** Step 4: «کاهش مرجوعی» only from the A/B test (SHOWN against the HIDDEN control group). */
  private async adviceAb(
    tx: TenantTx,
    shopId: string,
    enabled: boolean,
    ordersByArm: Record<string, number>,
  ): Promise<ReturnsReport['adviceAb']> {
    // The unit is «orders with at least one size return»: several lines or events of one order
    // count once, so the rate is per order on both sides.
    const events = await tx.returnEvent.findMany({
      where: {
        shopId,
        adviceArm: { not: null },
        orderItemId: { not: null },
        reason: { in: ['SMALL', 'LARGE', 'SHORT', 'LONG'] },
      },
      select: { adviceArm: true, orderItemId: true },
    });
    const orderOf = new Map(
      (
        await this.orders.ordersOfLines(
          tx,
          shopId,
          events.flatMap((e) => (e.orderItemId ? [e.orderItemId] : [])),
        )
      ).map((r) => [r.lineId, r.orderId]),
    );
    const returned: Record<AdviceArm, Set<string>> = { SHOWN: new Set(), HIDDEN: new Set() };
    for (const e of events) {
      const order = e.orderItemId ? orderOf.get(e.orderItemId) : undefined;
      if (order && (e.adviceArm === 'SHOWN' || e.adviceArm === 'HIDDEN')) {
        returned[e.adviceArm].add(order);
      }
    }
    const ret = (arm: AdviceArm) => returned[arm].size;
    const arms = (['SHOWN', 'HIDDEN'] as const).map((arm) => {
      const orders = ordersByArm[arm] ?? 0;
      return {
        arm,
        orders,
        sizeReturns: ret(arm),
        rate: orders > 0 ? round(ret(arm) / orders) : null,
      };
    });
    const [shown, hidden] = arms;
    const anyData = arms.some((a) => a.orders > 0);
    if (!shown || !hidden || (!enabled && !anyData)) {
      return { enabled, arms, verdict: 'NO_TEST', claim: null };
    }
    const verdict = returnsAbVerdict(shown, hidden);
    const claim =
      (verdict === 'FEWER' || verdict === 'MORE') && shown.rate !== null && hidden.rate !== null
        ? { points: round((shown.rate - hidden.rate) * 100) }
        : null;
    return { enabled, arms, verdict, claim };
  }
}

const round = (x: number) => Math.round(x * 1000) / 1000;
