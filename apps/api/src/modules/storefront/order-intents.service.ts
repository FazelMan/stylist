import { Inject, Injectable } from '@nestjs/common';
import type { MessengerType } from '@stylist/contracts';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';

/** Order intents (clicks on a messenger order button, M1.4). */
@Injectable()
export class OrderIntentsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * M3.6 (ADR 0034): order clicks per product category, variant color name and shop in
   * [from, to). Counts only: the trends module maps the color, counts distinct shops and drops ids.
   */
  async trendSignals(
    from: Date,
    to: Date,
  ): Promise<{ categoryId: string; colorName: string | null; shopId: string; n: number }[]> {
    const rows = await this.prisma
      .unscoped('trend counts across shops; only category, color, shop and count leave (M3.6)')
      .$queryRaw<{ categoryId: string; colorName: string | null; shopId: string; n: bigint }[]>`
        SELECT p."categoryId", v."colorName", oi."shopId", count(*) AS n
        FROM order_intents oi
        JOIN products p ON p.id = oi."productId" AND p."shopId" = oi."shopId"
        LEFT JOIN variants v ON v.id = oi."variantId" AND v."shopId" = oi."shopId"
        WHERE oi."createdAt" >= ${from} AND oi."createdAt" < ${to}
        GROUP BY 1, 2, 3`;
    return rows.map((r) => ({ ...r, n: Number(r.n) }));
  }

  /**
   * Stores one click. Only the columns below are written: no phone, name, IP or cookie
   * (task 2: "بدون داده شخصی"; Decision Q78: sessionId stays null until M1.9).
   */
  async create(
    tx: TenantTx,
    shopId: string,
    input: {
      productId: string;
      variantId: string | null;
      channel: MessengerType;
      afterTryOn: boolean;
      /** M1.9 task 8: the «سایز مناسب بود؟» link token (random, from the browser). */
      fitToken?: string | null;
      /** M1.9 (Q78): the try-on session, when the order follows a try-on. */
      sessionId?: string | null;
      /** M2.3: the advisor's suggestion (size and confidence), never body measurements. */
      sizeAdvice?: { size: string; confidence: string } | null;
      /** M2.8: the photo-order group of the page (ADR 0027). */
      imageArm?: string | null;
      /** M2.9: the public search the click came from, already checked (ADR 0028). */
      searchLogId?: bigint | null;
    },
  ): Promise<{ id: string }> {
    // A second click with the same link token (double tap) keeps the first intent's token.
    let fitToken = input.fitToken ?? null;
    if (fitToken !== null) {
      // The token is unique across shops (the link names no shop), so the check is too.
      const used = await this.prisma
        .unscoped('a «سایز مناسب بود؟» link token is unique across shops (Q220)')
        .orderIntent.findFirst({ where: { fitToken }, select: { id: true } });
      if (used) fitToken = null;
    }
    return tx.orderIntent.create({
      data: {
        shopId,
        productId: input.productId,
        variantId: input.variantId,
        channel: input.channel,
        afterTryOn: input.afterTryOn,
        fitToken,
        sessionId: input.sessionId ?? null,
        adviceSize: input.sizeAdvice?.size ?? null,
        adviceConfidence: input.sizeAdvice?.confidence ?? null,
        imageArm: input.imageArm ?? null,
        searchLogId: input.searchLogId ?? null,
      },
      select: { id: true },
    });
  }

  /**
   * «سایز مناسب بود؟» (M1.9 task 8): the intent of a link token, answered once. Returns what the
   * feedback needs, or null for an unknown or already answered token.
   */
  async answerFit(token: string): Promise<{
    shopId: string;
    productId: string;
    variantId: string | null;
    adviceSize: string | null;
    adviceConfidence: string | null;
    size: string | null;
  } | null> {
    // The shop is not known before the token is read; the token is a random UUID (Q220).
    const db = this.prisma.unscoped('a «سایز مناسب بود؟» link token (random, M1.9)');
    const intent = await db.orderIntent.findFirst({
      where: { fitToken: token, fitAnsweredAt: null },
      select: {
        id: true,
        shopId: true,
        productId: true,
        variantId: true,
        adviceSize: true,
        adviceConfidence: true,
        variant: { select: { size: true } },
      },
    });
    if (!intent) return null;
    const { count } = await db.orderIntent.updateMany({
      where: { id: intent.id, fitAnsweredAt: null },
      data: { fitAnsweredAt: new Date() },
    });
    if (count !== 1) return null;
    const { variant, ...rest } = intent;
    return { ...rest, size: variant?.size ?? null };
  }

  /** Variants that an order intent or an order line refers to: they are deactivated, never deleted (Decision Q68). */
  async referencedVariantIds(
    tx: TenantTx,
    shopId: string,
    variantIds: string[],
  ): Promise<Set<string>> {
    if (variantIds.length === 0) return new Set();
    const rows = await tx.orderIntent.findMany({
      where: { shopId, variantId: { in: variantIds } },
      select: { variantId: true },
      distinct: ['variantId'],
    });
    // M2.6: a variant on an order line is kept too (the line keeps its foreign key).
    const ordered = await tx.orderItem.findMany({
      where: { shopId, variantId: { in: variantIds } },
      select: { variantId: true },
      distinct: ['variantId'],
    });
    return new Set([
      ...rows.flatMap((r) => (r.variantId ? [r.variantId] : [])),
      ...ordered.map((r) => r.variantId),
    ]);
  }

  /**
   * M2.8 insights: order clicks of a shop in [from, to): per channel, after a try-on, per photo
   * group and per Tehran day. Counts only.
   */
  async stats(
    shopId: string,
    from: Date,
    to: Date,
  ): Promise<{
    byChannel: { channel: MessengerType; count: number }[];
    afterTryOn: number;
    /** M2.9: clicks that came from public search. */
    fromSearch: number;
    byArm: Record<string, number>;
    daily: Map<string, number>;
  }> {
    return this.prisma.forShop(shopId, async (tx) => {
      const where = { shopId, createdAt: { gte: from, lt: to } };
      const [channels, afterTryOn, fromSearch, arms, days] = await Promise.all([
        tx.orderIntent.groupBy({ by: ['channel'], where, _count: { _all: true } }),
        tx.orderIntent.count({ where: { ...where, afterTryOn: true } }),
        tx.orderIntent.count({ where: { ...where, searchLogId: { not: null } } }),
        tx.orderIntent.groupBy({
          by: ['imageArm'],
          where: { ...where, imageArm: { not: null } },
          _count: { _all: true },
        }),
        tx.$queryRaw<{ day: string; n: bigint }[]>`
          SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD') AS day,
                 count(*) AS n
          FROM order_intents
          WHERE "shopId" = ${shopId} AND "createdAt" >= ${from} AND "createdAt" < ${to}
          GROUP BY 1`,
      ]);
      return {
        byChannel: channels
          .map((c) => ({ channel: c.channel, count: c._count._all }))
          .sort((a, b) => b.count - a.count),
        afterTryOn,
        fromSearch,
        byArm: Object.fromEntries(arms.map((a) => [a.imageArm ?? '', a._count._all])),
        daily: new Map(days.map((d) => [d.day, Number(d.n)])),
      };
    });
  }
}
