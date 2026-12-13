import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ANALYTICS_EVENTS,
  type AnalyticsEventName,
  type AnalyticsProps,
  type ClientEventsBody,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import { PrismaService } from '../../infra/prisma.service';

export interface EventContext {
  shopId?: string | null;
  /** Internal user id only (docs/06 §4). */
  userId?: string | null;
  sessionId?: string | null;
}

/** Months of partitions kept ready ahead of time (docs/06 §1: monthly partitions). */
const PARTITION_MONTHS_AHEAD = 3;

/**
 * The only writer of `analytics_events` (ADR 0017). Names come from the allow-list of docs/06 §6
 * and props are validated per name (ids, codes and counts only; never a phone, an email or an
 * IP). Recording an event never fails the request that caused it.
 */
@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger('Analytics');

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async track<N extends AnalyticsEventName>(
    name: N,
    ctx: EventContext,
    props: AnalyticsProps<N>,
  ): Promise<void> {
    await this.write([{ name, ctx, props }]);
  }

  /**
   * Browser events of one storefront (POST /v1/public/events). The caller resolved the shop and
   * applied the rate limit; invalid props drop that event only.
   */
  async trackClient(shopId: string, body: ClientEventsBody): Promise<number> {
    return this.write(
      body.events.map((e) => ({
        name: e.name,
        ctx: { shopId, sessionId: body.sessionId },
        props: e.props,
      })),
    );
  }

  /**
   * M2.8 insights: a shop's storefront views in [from, to): shop and product views, product views
   * per photo group, and views per Tehran day. Counts only.
   */
  async shopViews(
    shopId: string,
    from: Date,
    to: Date,
  ): Promise<{
    shop: number;
    product: number;
    byArm: Record<string, number>;
    daily: Map<string, number>;
  }> {
    return this.prisma.forShop(shopId, async (tx) => {
      const rows = await tx.$queryRaw<
        { name: string; arm: string | null; day: string; n: bigint }[]
      >`
        SELECT name, props->>'arm' AS arm,
               to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD') AS day,
               count(*) AS n
        FROM analytics_events
        WHERE "shopId" = ${shopId}
          AND name IN ('storefront.shop_view', 'storefront.product_view')
          AND "createdAt" >= ${from} AND "createdAt" < ${to}
        GROUP BY 1, 2, 3`;
      const out = {
        shop: 0,
        product: 0,
        byArm: {} as Record<string, number>,
        daily: new Map<string, number>(),
      };
      for (const r of rows) {
        const n = Number(r.n);
        if (r.name === 'storefront.shop_view') out.shop += n;
        else {
          out.product += n;
          if (r.arm) out.byArm[r.arm] = (out.byArm[r.arm] ?? 0) + n;
        }
        out.daily.set(r.day, (out.daily.get(r.day) ?? 0) + n);
      }
      return out;
    });
  }

  /**
   * M4.5: interest per product and day in [from, to): product views, try-on opens and order
   * clicks of the shop's storefront. Counts only.
   */
  async productSignals(
    shopId: string,
    from: Date,
    to: Date,
  ): Promise<{ productId: string; kind: 'VIEW' | 'TRYON' | 'CLICK'; at: Date; count: number }[]> {
    return this.prisma.forShop(shopId, async (tx) => {
      const rows = await tx.$queryRaw<{ name: string; product: string; day: Date; n: bigint }[]>`
        SELECT name, props->>'productId' AS product, date_trunc('day', "createdAt") AS day,
               count(*) AS n
        FROM analytics_events
        WHERE "shopId" = ${shopId}
          AND name IN ('storefront.product_view', 'tryon.opened', 'order_intent.clicked')
          AND props->>'productId' IS NOT NULL
          AND "createdAt" >= ${from} AND "createdAt" < ${to}
        GROUP BY 1, 2, 3`;
      return rows.map((r) => ({
        productId: r.product,
        kind:
          r.name === 'storefront.product_view'
            ? ('VIEW' as const)
            : r.name === 'tryon.opened'
              ? ('TRYON' as const)
              : ('CLICK' as const),
        at: r.day,
        count: Number(r.n),
      }));
    });
  }

  /** Creates the monthly partitions of the coming months (idempotent; daily by the scheduler). */
  async ensurePartitions(): Promise<number> {
    const rows = await this.prisma.unscoped('analytics partition maintenance').$queryRaw<
      { made: number }[]
    >`SELECT analytics_ensure_partitions(${PARTITION_MONTHS_AHEAD}::int) AS made`;
    return rows[0]?.made ?? 0;
  }

  private async write(
    events: { name: AnalyticsEventName; ctx: EventContext; props: unknown }[],
  ): Promise<number> {
    const rows: Prisma.AnalyticsEventCreateManyInput[] = [];
    for (const e of events) {
      const parsed = ANALYTICS_EVENTS[e.name].safeParse(e.props);
      if (!parsed.success) {
        this.logger.warn({ event: e.name }, 'analytics event dropped: invalid props');
        continue;
      }
      rows.push({
        name: e.name,
        shopId: e.ctx.shopId ?? null,
        userId: e.ctx.userId ?? null,
        sessionId: e.ctx.sessionId ?? null,
        props: parsed.data,
      });
    }
    if (rows.length === 0) return 0;
    try {
      // Grouped by shop: each group is one tenant transaction (RLS), the rest platform-level.
      const byShop = new Map<string | null, Prisma.AnalyticsEventCreateManyInput[]>();
      for (const r of rows) {
        const key = r.shopId ?? null;
        byShop.set(key, [...(byShop.get(key) ?? []), r]);
      }
      for (const [shopId, group] of byShop) {
        if (shopId) {
          await this.prisma.forShop(shopId, (tx) =>
            tx.analyticsEvent.createMany({ data: group.map((g) => ({ ...g, shopId })) }),
          );
        } else {
          await this.prisma
            .unscoped('analytics event without a shop')
            .analyticsEvent.createMany({ data: group });
        }
      }
      return rows.length;
    } catch (err) {
      this.logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'analytics write failed',
      );
      return 0;
    }
  }
}
