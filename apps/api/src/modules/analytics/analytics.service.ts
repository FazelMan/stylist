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
