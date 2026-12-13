import { randomInt } from 'node:crypto';
import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import {
  BUYER_CANCELABLE,
  type AgentBlock,
  CART_MAX_QUANTITY,
  type CreateOrderBody,
  type OrderStatus,
  type OrderSummary,
  type OrderView,
  RATING_MIN_COUNT,
  SELLER_TRANSITIONS,
  type ShopRatingSummary,
  type createOrderBody,
  canSellerMove,
  orderTotals,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import { t } from '@stylist/i18n';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { ORDER_FACILITATOR, type PaymentGateway } from '../billing';
import { PublicCatalogService } from '../catalog';
import { NotificationsService } from '../notifications';
import { ShopsService } from '../shops';

type PublicCatalog = InstanceType<typeof PublicCatalogService>;
type Reader = 'BUYER' | 'SELLER';

/** M4.4: one shop's quote for the shopping agent (`blocked` null: the buyer may confirm it). */
export interface AgentQuote {
  shop: { slug: string; name: string };
  lines: Awaited<ReturnType<PublicCatalog['orderLines']>>;
  totalRial: bigint;
  blocked: AgentBlock | null;
}

/**
 * Cancels an order still in one of `from`. A paid order is marked REFUND_DUE: the facilitator owes
 * the buyer the money back (refund execution is outside M2.6, ADR 0025). Returns rows changed.
 */
async function cancelOrder(
  tx: TenantTx,
  shopId: string,
  orderId: string,
  from: readonly OrderStatus[],
): Promise<number> {
  const where = { id: orderId, shopId, status: { in: [...from] } };
  const unpaid = await tx.order.updateMany({
    where: { ...where, paidAt: null },
    data: { status: 'CANCELED' },
  });
  const paid = await tx.order.updateMany({
    where: { ...where, paidAt: { not: null } },
    data: { status: 'CANCELED', settlement: 'REFUND_DUE' },
  });
  return unpaid.count + paid.count;
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PAGE = 20;

const ORDER_SELECT = {
  id: true,
  shopId: true,
  userId: true,
  code: true,
  status: true,
  paymentMethod: true,
  itemsRial: true,
  totalRial: true,
  recipientName: true,
  phone: true,
  province: true,
  city: true,
  address: true,
  postalCode: true,
  note: true,
  paymentAuthority: true,
  createdAt: true,
  paidAt: true,
  shop: { select: { slug: true, name: true } },
  items: {
    select: {
      productId: true,
      variantId: true,
      title: true,
      colorName: true,
      size: true,
      unitPriceRial: true,
      quantity: true,
    },
    orderBy: { id: 'asc' },
  },
  rating: { select: { stars: true } },
} satisfies Prisma.OrderSelect;
type OrderRow = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;

const SUMMARY_SELECT = {
  id: true,
  code: true,
  status: true,
  paymentMethod: true,
  totalRial: true,
  createdAt: true,
  shop: { select: { slug: true, name: true } },
} satisfies Prisma.OrderSelect;

function newCode(): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)] ?? 'X';
  return s;
}

/**
 * Storefront orders (phase-2 M2.6, ADR 0025). The cart lives in the browser; prices and
 * availability are read again here. Online payment goes through the licensed facilitator (T16);
 * with ORDER_PAYMENTS=off only «paid as arranged with the seller» exists. Recipient and address
 * are personal data: never logged and never put in a notice.
 */
@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(forwardRef(() => PublicCatalogService)) private readonly catalog: PublicCatalog,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(ORDER_FACILITATOR) private readonly facilitator: PaymentGateway,
  ) {}

  /** Online payment is a platform switch (ORDER_PAYMENTS); off means no facilitator. */
  get onlinePayment(): boolean {
    return this.facilitator.name !== 'none';
  }

  private view(o: OrderRow, reader: Reader): OrderView {
    const status = o.status;
    const buyer = reader === 'BUYER';
    return {
      id: o.id,
      code: o.code,
      status,
      paymentMethod: o.paymentMethod,
      shop: o.shop,
      items: o.items.map((i) => ({ ...i, unitPriceRial: i.unitPriceRial.toString() })),
      itemsRial: o.itemsRial.toString(),
      totalRial: o.totalRial.toString(),
      recipient: {
        recipientName: o.recipientName,
        phone: o.phone,
        province: o.province,
        city: o.city,
        address: o.address,
        postalCode: o.postalCode,
      },
      note: o.note,
      createdAt: o.createdAt.toISOString(),
      paidAt: o.paidAt?.toISOString() ?? null,
      actions: {
        pay: buyer && status === 'PENDING_PAYMENT' && this.onlinePayment,
        cancel: buyer && BUYER_CANCELABLE.includes(status),
        rate: buyer && status === 'DELIVERED' && o.rating === null,
        next: buyer ? [] : [...SELLER_TRANSITIONS[status]],
      },
      rating: o.rating?.stars ?? null,
    };
  }

  private summary(o: Prisma.OrderGetPayload<{ select: typeof SUMMARY_SELECT }>): OrderSummary {
    return {
      id: o.id,
      code: o.code,
      status: o.status,
      paymentMethod: o.paymentMethod,
      shop: o.shop,
      totalRial: o.totalRial.toString(),
      createdAt: o.createdAt.toISOString(),
    };
  }

  // ---------- buyer ----------

  async create(
    userId: string,
    slug: string,
    body: z.output<typeof createOrderBody>,
    /** M4.4: the total the buyer confirmed; any other server total places nothing. */
    expectTotalRial?: bigint,
  ): Promise<{ order: OrderView; payUrl: string | null }> {
    const shop = await this.shops.findBySlug(slug.toLowerCase());
    if (!shop || shop.status !== 'ACTIVE') throw new DomainError('SHOP_NOT_FOUND');
    if (!shop.checkoutEnabled) throw new DomainError('ORDER_CHECKOUT_DISABLED');
    const online = body.payment === 'ONLINE';
    if (online && !this.onlinePayment) throw new DomainError('ORDER_PAYMENT_UNAVAILABLE');

    // The same variant twice is one line.
    const merged = new Map<string, CreateOrderBody['items'][number]>();
    for (const l of body.items) {
      const prev = merged.get(l.variantId);
      merged.set(l.variantId, prev ? { ...l, quantity: prev.quantity + l.quantity } : l);
    }
    if ([...merged.values()].some((l) => l.quantity > CART_MAX_QUANTITY)) {
      throw new DomainError('VALIDATION_FAILED', { maxQuantity: CART_MAX_QUANTITY });
    }

    const order = await this.prisma.forShop(shop.id, async (tx) => {
      const lines = await this.catalog.orderLines(tx, shop.id, [...merged.values()]);
      const missing = lines.filter((l) => !l.orderable).map((l) => l.variantId);
      if (missing.length > 0)
        throw new DomainError('ORDER_ITEM_UNAVAILABLE', { variantIds: missing });
      const totals = orderTotals(lines, online, this.env.ORDER_FEE_BPS);
      if (expectTotalRial !== undefined && totals.totalRial !== expectTotalRial) {
        throw new DomainError('AGENT_TOTAL_CHANGED', { totalRial: totals.totalRial.toString() });
      }
      // 31^8 codes: a collision fails the insert (unique), and the buyer simply retries.
      const { id } = await tx.order.create({
        data: {
          shopId: shop.id,
          userId,
          code: newCode(),
          status: online ? 'PENDING_PAYMENT' : 'PLACED',
          paymentMethod: body.payment,
          ...totals,
          settlement: 'NONE',
          recipientName: body.recipientName,
          phone: body.phone,
          province: body.province,
          city: body.city,
          address: body.address,
          postalCode: body.postalCode,
          note: body.note,
          // M3.3: the A/B group counts only while the shop runs the test.
          adviceArm: shop.adviceExperiment ? body.adviceArm : null,
        },
        select: { id: true },
      });
      await tx.orderItem.createMany({
        data: lines.map((l) => ({
          orderId: id,
          shopId: shop.id,
          productId: l.productId,
          variantId: l.variantId,
          title: l.title,
          colorName: l.colorName,
          size: l.size,
          unitPriceRial: l.unitPriceRial,
          quantity: l.quantity,
        })),
      });
      return this.shopOrder(tx, shop.id, id, true);
    });
    this.logger.log({ shopId: shop.id, orderId: order.id, online }, 'order created');
    if (!online) {
      await this.notifySeller(order, 'orderPlaced');
      return { order: this.view(order, 'BUYER'), payUrl: null };
    }
    const payUrl = await this.openPayment(order);
    return { order: this.view({ ...order }, 'BUYER'), payUrl };
  }

  /**
   * M4.4 (ADR 0039): a priced quote of some lines of one shop, placing nothing: what the shopping
   * agent shows before the buyer confirms. The same checks as `create`, as a reason instead of an
   * error. Totals are those of an online payment (the agent buys online only).
   */
  async quote(
    slug: string,
    items: readonly { productId: string; variantId: string; quantity: number }[],
  ): Promise<AgentQuote> {
    const shop = await this.shops.findBySlug(slug.toLowerCase());
    if (!shop || shop.status !== 'ACTIVE') {
      return { shop: { slug, name: slug }, lines: [], totalRial: 0n, blocked: 'SHOP_UNAVAILABLE' };
    }
    const merged = new Map<string, { productId: string; variantId: string; quantity: number }>();
    for (const l of items) {
      const prev = merged.get(l.variantId);
      merged.set(l.variantId, prev ? { ...l, quantity: prev.quantity + l.quantity } : { ...l });
    }
    let lines: Awaited<ReturnType<PublicCatalog['orderLines']>>;
    try {
      lines = await this.prisma.forShop(shop.id, (tx) =>
        this.catalog.orderLines(tx, shop.id, [...merged.values()]),
      );
    } catch (err) {
      if (err instanceof DomainError && err.code === 'PRODUCT_NOT_FOUND') {
        return {
          shop: { slug: shop.slug, name: shop.name },
          lines: [],
          totalRial: 0n,
          blocked: 'ITEM_UNAVAILABLE',
        };
      }
      throw err;
    }
    const { totalRial } = orderTotals(lines, true, this.env.ORDER_FEE_BPS);
    const blocked = !shop.checkoutEnabled
      ? 'CHECKOUT_DISABLED'
      : !this.onlinePayment
        ? 'ONLINE_PAYMENT_UNAVAILABLE'
        : lines.some((l) => !l.orderable) || lines.some((l) => l.quantity > CART_MAX_QUANTITY)
          ? 'ITEM_UNAVAILABLE'
          : null;
    return { shop: { slug: shop.slug, name: shop.name }, lines, totalRial, blocked };
  }

  /** M4.4: which of these orders are paid (the agent metric). */
  async paidIds(ids: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await this.prisma
      .unscoped('agent metric: paid flags of plan orders across shops, no buyer data')
      .order.findMany({
        where: { id: { in: [...ids] }, paidAt: { not: null } },
        select: { id: true },
      });
    return new Set(rows.map((r) => r.id));
  }

  private async openPayment(o: { id: string; shopId: string; totalRial: bigint }): Promise<string> {
    const opened = await this.facilitator.create({
      paymentId: o.id,
      amountRial: o.totalRial,
      callbackUrl: `${this.env.PUBLIC_SITE_URL}/v1/public/orders/payments/callback`,
    });
    await this.prisma.forShop(o.shopId, (tx) =>
      tx.order.update({
        where: { id: o.id, shopId: o.shopId },
        data: { paymentAuthority: opened.authority },
      }),
    );
    return opened.redirectUrl;
  }

  /** The buyer's own order (any shop); someone else's is ORDER_NOT_FOUND. */
  private async ownOrder(userId: string, orderId: string): Promise<OrderRow> {
    const o = await this.prisma
      .unscoped('a buyer reads their own order; the shop is not known before the read')
      .order.findFirst({ where: { id: orderId, userId }, select: ORDER_SELECT });
    if (!o) throw new DomainError('ORDER_NOT_FOUND');
    return o;
  }

  async getMine(userId: string, orderId: string): Promise<OrderView> {
    return this.view(await this.ownOrder(userId, orderId), 'BUYER');
  }

  async mine(
    userId: string,
    cursor: string | undefined,
  ): Promise<{ items: OrderSummary[]; nextCursor: string | null }> {
    const rows = await this.prisma
      .unscoped("a buyer's orders across shops, by their own user id")
      .order.findMany({
        where: { userId },
        select: SUMMARY_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: PAGE + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
    const page = rows.slice(0, PAGE);
    return {
      items: page.map((o) => this.summary(o)),
      nextCursor: rows.length > PAGE ? (page.at(-1)?.id ?? null) : null,
    };
  }

  /**
   * M4.2 (ADR 0037): the lines of the buyer's delivered orders, for their closet. Only the
   * caller's own orders (user id from the token).
   */
  async deliveredLines(userId: string): Promise<
    {
      orderItemId: string;
      shopId: string;
      shopSlug: string;
      productId: string;
      title: string;
      colorName: string;
    }[]
  > {
    const orders = await this.prisma
      .unscoped("closet: a buyer's delivered orders across shops, by their own user id")
      .order.findMany({
        where: { userId, status: 'DELIVERED' },
        select: {
          shopId: true,
          shop: { select: { slug: true } },
          items: { select: { id: true, productId: true, title: true, colorName: true } },
        },
        orderBy: { createdAt: 'desc' }, // the newest first: a long history never hides new purchases
        take: 200,
      });
    return orders.flatMap((o) =>
      o.items.map((i) => ({
        orderItemId: i.id,
        shopId: o.shopId,
        shopSlug: o.shop.slug,
        productId: i.productId,
        title: i.title,
        colorName: i.colorName,
      })),
    );
  }

  /** A new payment attempt for an unpaid online order. */
  async pay(userId: string, orderId: string): Promise<{ payUrl: string }> {
    const o = await this.ownOrder(userId, orderId);
    if (o.status !== 'PENDING_PAYMENT') throw new DomainError('ORDER_STATUS_INVALID');
    if (!this.onlinePayment) throw new DomainError('ORDER_PAYMENT_UNAVAILABLE');
    return { payUrl: await this.openPayment(o) };
  }

  async cancelMine(userId: string, orderId: string): Promise<OrderView> {
    const o = await this.ownOrder(userId, orderId);
    const count = await this.prisma.forShop(o.shopId, (tx) =>
      cancelOrder(tx, o.shopId, o.id, BUYER_CANCELABLE),
    );
    if (count !== 1) throw new DomainError('ORDER_STATUS_INVALID');
    // An unpaid order was never announced to the seller.
    if (o.status === 'PLACED') await this.notifySeller(o, 'orderCanceled');
    return this.getMine(userId, orderId);
  }

  async rate(userId: string, orderId: string, stars: number): Promise<OrderView> {
    const o = await this.ownOrder(userId, orderId);
    if (o.status !== 'DELIVERED' || o.rating) throw new DomainError('ORDER_RATING_NOT_ALLOWED');
    try {
      await this.prisma.forShop(o.shopId, (tx) =>
        tx.shopRating.create({ data: { shopId: o.shopId, orderId: o.id, userId, stars } }),
      );
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new DomainError('ORDER_RATING_NOT_ALLOWED');
      }
      throw err;
    }
    return this.getMine(userId, orderId);
  }

  /**
   * The facilitator's return (browser redirect). Never trusts `Status`: only `verify` with the
   * stored total marks the order paid. Returns the page to send the browser to.
   */
  async callback(authority: string | undefined, status: string | undefined): Promise<string> {
    const found = authority
      ? await this.prisma
          .unscoped('payment callback: the authority names the order, not the shop')
          .order.findUnique({
            where: { paymentAuthority: authority },
            select: { id: true, shopId: true },
          })
      : null;
    if (!found || !authority) return `${this.env.PUBLIC_SITE_URL}/account/orders`;
    const page = (r: 'ok' | 'failed') =>
      `${this.env.PUBLIC_SITE_URL}/account/orders/${found.id}?payment=${r}`;
    if (status !== 'OK') return page('failed');
    const paid = await this.prisma.forShop(found.shopId, async (tx) => {
      const rows = await tx.$queryRaw<{ status: string; totalRial: bigint }[]>`
        SELECT status, "totalRial" FROM orders
        WHERE id = ${found.id} AND "shopId" = ${found.shopId} AND "paymentAuthority" = ${authority}
        FOR UPDATE`;
      const row = rows[0];
      if (!row) return null;
      if (row.status !== 'PENDING_PAYMENT') return { now: false, ok: row.status !== 'CANCELED' };
      const verified = await this.facilitator.verify({ authority, amountRial: row.totalRial });
      if (!verified.ok) return { now: false, ok: false };
      await tx.order.update({
        where: { id: found.id, shopId: found.shopId },
        data: {
          status: 'PLACED',
          paidAt: new Date(),
          paymentRefId: verified.refId,
          settlement: 'PENDING',
        },
      });
      return { now: true, ok: true };
    });
    if (!paid?.ok) return page('failed');
    if (paid.now) {
      const o = await this.prisma.forShop(found.shopId, (tx) =>
        tx.order.findUniqueOrThrow({
          where: { id: found.id, shopId: found.shopId },
          select: { id: true, shopId: true, code: true },
        }),
      );
      await this.notifySeller(o, 'orderPlaced');
    }
    return page('ok');
  }

  // ---------- seller ----------

  async shopList(
    shopId: string,
    query: { cursor?: string | undefined; status?: OrderStatus | undefined },
  ): Promise<{ items: OrderSummary[]; nextCursor: string | null }> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.order.findMany({
        // An unpaid online order is the buyer's business until it is paid.
        where: {
          shopId,
          AND: [
            { status: { not: 'PENDING_PAYMENT' } },
            ...(query.status ? [{ status: query.status }] : []),
          ],
        },
        select: SUMMARY_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: PAGE + 1,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      }),
    );
    const page = rows.slice(0, PAGE);
    return {
      items: page.map((o) => this.summary(o)),
      nextCursor: rows.length > PAGE ? (page.at(-1)?.id ?? null) : null,
    };
  }

  private async shopOrder(
    tx: TenantTx,
    shopId: string,
    orderId: string,
    includeUnpaid = false,
  ): Promise<OrderRow> {
    // An unpaid online order is the buyer's business until it is paid (ADR 0025).
    const o = await tx.order.findFirst({
      where: {
        id: orderId,
        shopId,
        ...(includeUnpaid ? {} : { status: { not: 'PENDING_PAYMENT' as const } }),
      },
      select: ORDER_SELECT,
    });
    if (!o) throw new DomainError('ORDER_NOT_FOUND');
    return o;
  }

  async shopGet(shopId: string, orderId: string): Promise<OrderView> {
    const o = await this.prisma.forShop(shopId, (tx) => this.shopOrder(tx, shopId, orderId));
    return this.view(o, 'SELLER');
  }

  async shopStatus(shopId: string, orderId: string, to: OrderStatus): Promise<OrderView> {
    const o = await this.prisma.forShop(shopId, async (tx) => {
      const cur = await this.shopOrder(tx, shopId, orderId);
      if (!canSellerMove(cur.status, to)) throw new DomainError('ORDER_STATUS_INVALID');
      const count =
        to === 'CANCELED'
          ? await cancelOrder(tx, shopId, orderId, [cur.status])
          : (
              await tx.order.updateMany({
                where: { id: orderId, shopId, status: cur.status },
                data: { status: to },
              })
            ).count;
      if (count !== 1) throw new DomainError('ORDER_STATUS_INVALID');
      return this.shopOrder(tx, shopId, orderId);
    });
    await this.notifications.notify([o.userId], {
      kind: 'ORDER_STATUS',
      titleFa: t('notifications.orderStatus', {
        code: o.code,
        status: t(`orders.statuses.${to}`),
      }),
      bodyFa: t('notifications.orderStatusBody', { shop: o.shop.name }),
      link: `/account/orders/${o.id}`,
    });
    return this.view(o, 'SELLER');
  }

  /** Owners get an in-app notice and an SMS notice: code and shop only, no buyer data. */
  private async notifySeller(
    o: { id: string; shopId: string; code: string },
    kind: 'orderPlaced' | 'orderCanceled',
  ): Promise<void> {
    await this.notifications.notifyShop(
      o.shopId,
      {
        kind: kind === 'orderPlaced' ? 'ORDER_PLACED' : 'ORDER_CANCELED',
        titleFa: t(`notifications.${kind}`, { code: o.code }),
        bodyFa: t(`notifications.${kind}Body`),
        link: `/dashboard/orders/${o.id}`,
      },
      { sms: true },
    );
  }

  // ---------- ratings ----------

  /** M3.3: one line of an order of this shop, for recording its return. */
  async lineForReturn(
    tx: TenantTx,
    shopId: string,
    orderItemId: string,
  ): Promise<{
    productId: string;
    size: string;
    quantity: number;
    adviceArm: string | null;
  } | null> {
    const row = await tx.orderItem.findFirst({
      where: {
        id: orderItemId,
        shopId,
        order: { status: { notIn: ['CANCELED', 'PENDING_PAYMENT'] } },
      },
      select: {
        productId: true,
        size: true,
        quantity: true,
        order: { select: { adviceArm: true } },
      },
    });
    return row
      ? {
          productId: row.productId,
          size: row.size,
          quantity: row.quantity,
          adviceArm: row.order.adviceArm,
        }
      : null;
  }

  /**
   * M3.3: units sold on the storefront (placed orders, not canceled), by product and size, and
   * orders by size-advice test group.
   */
  async soldUnits(
    tx: TenantTx,
    shopId: string,
  ): Promise<{
    lines: { productId: string; size: string; units: number }[];
    ordersByArm: Record<string, number>;
  }> {
    const live = { status: { notIn: ['CANCELED', 'PENDING_PAYMENT'] as OrderStatus[] } };
    const lines = await tx.orderItem.groupBy({
      by: ['productId', 'size'],
      where: { shopId, order: live },
      _sum: { quantity: true },
    });
    const arms = await tx.order.groupBy({
      by: ['adviceArm'],
      where: { shopId, ...live, adviceArm: { not: null } },
      _count: { _all: true },
    });
    return {
      lines: lines.map((l) => ({
        productId: l.productId,
        size: l.size,
        units: l._sum.quantity ?? 0,
      })),
      ordersByArm: Object.fromEntries(arms.map((a) => [a.adviceArm ?? '', a._count._all])),
    };
  }

  /** M4.5: units of this shop's live order lines since `from`, with the order's time. */
  async datedLines(
    tx: TenantTx,
    shopId: string,
    from: Date,
  ): Promise<{ productId: string; size: string; units: number; at: Date }[]> {
    const rows = await tx.orderItem.findMany({
      where: {
        shopId,
        order: { status: { notIn: ['CANCELED', 'PENDING_PAYMENT'] }, createdAt: { gte: from } },
      },
      select: {
        productId: true,
        size: true,
        quantity: true,
        order: { select: { createdAt: true } },
      },
    });
    return rows.map((r) => ({
      productId: r.productId,
      size: r.size,
      units: r.quantity,
      at: r.order.createdAt,
    }));
  }

  /** M3.3: the order of each given line of this shop (the A/B counts orders, not lines). */
  async ordersOfLines(
    tx: TenantTx,
    shopId: string,
    lineIds: string[],
  ): Promise<{ lineId: string; orderId: string }[]> {
    if (lineIds.length === 0) return [];
    const rows = await tx.orderItem.findMany({
      where: { shopId, id: { in: lineIds } },
      select: { id: true, orderId: true },
    });
    return rows.map((r) => ({ lineId: r.id, orderId: r.orderId }));
  }

  /** Count and average of a shop's ratings; no average below RATING_MIN_COUNT (ADR 0025). */
  async ratingOf(tx: TenantTx, shopId: string): Promise<ShopRatingSummary> {
    const agg = await tx.shopRating.aggregate({
      where: { shopId },
      _count: { _all: true },
      _avg: { stars: true },
    });
    const count = agg._count._all;
    const avg = agg._avg.stars;
    return {
      count,
      average: count >= RATING_MIN_COUNT && avg !== null ? Math.round(avg * 10) / 10 : null,
    };
  }
}
