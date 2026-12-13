import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AGENT_MAX_SHOPS,
  AGENT_PLAN_TTL_MINUTES,
  type AgentGroup,
  type AgentPlanView,
  type agentConfirmBody,
  type agentPlanBody,
} from '@stylist/contracts';
import type { z } from 'zod';
import { Prisma } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { AuditService } from '../audit';
import { OrdersService } from '../storefront';

export const AGENT_ENABLED_KEY = 'agent.enabled';
/** Fewer multi-shop plans than this in a month say nothing. */
export const AGENT_METRIC_MIN_PLANS = 30;
/** Continue when at least this share of multi-shop plans ends with two or more paid shops. */
export const AGENT_METRIC_TARGET = 0.25;

type Line = { shopSlug: string; productId: string; variantId: string; quantity: number };
type PlanRow = {
  id: string;
  userId: string;
  lines: unknown;
  expiresAt: Date;
  createdAt: Date;
  orders: { shopSlug: string; orderId: string | null }[];
};

/** The continue-or-stop metric of M4.4 (phase-4 rule: hypothesis and metric first). */
export interface AgentMetric {
  month: string;
  plans: number;
  multiShopPlans: number;
  /** Multi-shop plans with at least two paid shops. */
  completed: number;
  rate: number | null;
  verdict: 'CONTINUE' | 'STOP' | 'TOO_FEW';
}

/**
 * M4.4 (ADR 0039): the shopping agent. It turns a look into one priced quote per shop and places a
 * shop's order only when the buyer confirms that shop's exact total; it never pays. The order is
 * created PENDING_PAYMENT and the buyer pays on the facilitator's page they open themselves.
 */
@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async enabled(): Promise<boolean> {
    return (await this.settings.raw(AGENT_ENABLED_KEY)) !== false;
  }

  private async assertEnabled(): Promise<void> {
    if (!(await this.enabled())) throw new DomainError('AGENT_DISABLED');
  }

  private static linesOf(row: { lines: unknown }): Line[] {
    return Array.isArray(row.lines) ? (row.lines as Line[]) : [];
  }

  private static byShop(lines: readonly Line[]): Map<string, Line[]> {
    const shops = new Map<string, Line[]>();
    for (const l of lines) shops.set(l.shopSlug, [...(shops.get(l.shopSlug) ?? []), l]);
    return shops;
  }

  async plan(userId: string, body: z.output<typeof agentPlanBody>): Promise<AgentPlanView> {
    await this.assertEnabled();
    const lines = body.lines.map((l) => ({ ...l, shopSlug: l.shopSlug.toLowerCase() }));
    if (AgentService.byShop(lines).size > AGENT_MAX_SHOPS) {
      throw new DomainError('AGENT_TOO_MANY_SHOPS', { max: AGENT_MAX_SHOPS });
    }
    const row = await this.prisma.client.agentPlan.create({
      data: {
        userId,
        source: body.source,
        lines,
        expiresAt: new Date(Date.now() + AGENT_PLAN_TTL_MINUTES * 60_000),
      },
      include: { orders: { select: { shopSlug: true, orderId: true } } },
    });
    this.logger.log({ planId: row.id, shops: AgentService.byShop(lines).size }, 'agent plan');
    return this.view(userId, row);
  }

  /** Tracking stays open when the feature is stopped: only new plans and confirmations close. */
  async get(userId: string, planId: string): Promise<AgentPlanView> {
    return this.view(userId, await this.own(userId, planId));
  }

  async list(userId: string): Promise<{ items: AgentPlanView[] }> {
    const rows = await this.prisma.client.agentPlan.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { orders: { select: { shopSlug: true, orderId: true } } },
    });
    return { items: await Promise.all(rows.map((r) => this.view(userId, r))) };
  }

  /**
   * The buyer confirms ONE shop: the total must be exactly the one they saw, the shop must take
   * an online payment, and the plan must not have bought from it yet. The row reserves the shop
   * before the order is placed, so two concurrent confirmations never make two orders.
   */
  async confirm(
    userId: string,
    planId: string,
    body: z.output<typeof agentConfirmBody>,
  ): Promise<{ order: Awaited<ReturnType<OrdersService['getMine']>>; payUrl: string }> {
    await this.assertEnabled();
    const plan = await this.own(userId, planId);
    if (plan.expiresAt <= new Date()) throw new DomainError('AGENT_PLAN_EXPIRED');
    const slug = body.shopSlug.toLowerCase();
    const lines = AgentService.byShop(AgentService.linesOf(plan)).get(slug);
    if (!lines) throw new DomainError('AGENT_SHOP_NOT_IN_PLAN');
    if (plan.orders.some((o) => o.shopSlug === slug)) {
      throw new DomainError('AGENT_ALREADY_CONFIRMED');
    }
    const quote = await this.orders.quote(slug, lines);
    if (quote.blocked) throw new DomainError('AGENT_SHOP_BLOCKED', { reason: quote.blocked });
    if (quote.totalRial.toString() !== body.expectedTotalRial) {
      throw new DomainError('AGENT_TOTAL_CHANGED', { totalRial: quote.totalRial.toString() });
    }
    let reservation: { id: string };
    try {
      reservation = await this.prisma.client.agentPlanOrder.create({
        data: { planId, shopSlug: slug },
        select: { id: true },
      });
    } catch (err) {
      // The unique (planId, shopSlug): another confirmation of this shop won the race.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new DomainError('AGENT_ALREADY_CONFIRMED');
      }
      throw err;
    }
    let placed: Awaited<ReturnType<OrdersService['create']>>;
    try {
      placed = await this.orders.create(
        userId,
        slug,
        {
          recipientName: body.recipientName,
          phone: body.phone,
          province: body.province,
          city: body.city,
          address: body.address,
          postalCode: body.postalCode,
          items: lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            quantity: l.quantity,
          })),
          note: null,
          payment: 'ONLINE',
          adviceArm: null,
        },
        // Checked again inside the order's own transaction: a price that moved after the quote
        // places nothing.
        BigInt(body.expectedTotalRial),
      );
    } catch (err) {
      await this.prisma.client.agentPlanOrder.delete({ where: { id: reservation.id } });
      throw err;
    }
    try {
      if (!placed.payUrl) throw new DomainError('ORDER_PAYMENT_UNAVAILABLE');
      await this.prisma.client.agentPlanOrder.update({
        where: { id: reservation.id },
        data: { orderId: placed.order.id },
      });
    } catch (err) {
      // The order exists but cannot be tracked or paid: cancel it (still unpaid) and free the
      // shop, so a new confirmation never leaves a second, orphaned order.
      await this.orders.cancelMine(userId, placed.order.id).catch(() => undefined);
      await this.prisma.client.agentPlanOrder.delete({ where: { id: reservation.id } });
      throw err;
    }
    return { order: placed.order, payUrl: placed.payUrl };
  }

  async setEnabled(on: boolean, actorUserId: string, reason: string): Promise<void> {
    const before = await this.enabled();
    await this.settings.set(AGENT_ENABLED_KEY, on);
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'SETTINGS_CHANGED',
      targetType: 'Setting',
      targetId: AGENT_ENABLED_KEY,
      meta: { before, after: on, reason, via: 'cli' },
    });
  }

  /**
   * The M4.4 metric (PROGRESS «M4.4 — برنامه»): of the month's plans that span two or more shops,
   * the share in which the buyer paid at least two shops. CONTINUE from AGENT_METRIC_TARGET.
   */
  async metric(month: string): Promise<AgentMetric> {
    const m = /^(\d{4})-(\d{2})$/.exec(month);
    if (!m) throw new DomainError('VALIDATION_FAILED');
    const start = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
    const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
    const rows = await this.prisma.client.agentPlan.findMany({
      where: { createdAt: { gte: start, lt: end } },
      select: { lines: true, orders: { select: { orderId: true } } },
    });
    const multi = rows.filter((r) => AgentService.byShop(AgentService.linesOf(r)).size >= 2);
    const paid = await this.orders.paidIds(
      multi.flatMap((r) => r.orders.flatMap((o) => (o.orderId ? [o.orderId] : []))),
    );
    const completed = multi.filter(
      (r) => r.orders.filter((o) => o.orderId && paid.has(o.orderId)).length >= 2,
    ).length;
    const rate = multi.length > 0 ? completed / multi.length : null;
    const verdict =
      multi.length < AGENT_METRIC_MIN_PLANS
        ? 'TOO_FEW'
        : rate !== null && rate >= AGENT_METRIC_TARGET
          ? 'CONTINUE'
          : 'STOP';
    return { month, plans: rows.length, multiShopPlans: multi.length, completed, rate, verdict };
  }

  private async own(userId: string, planId: string): Promise<PlanRow> {
    const row = await this.prisma.client.agentPlan.findFirst({
      where: { id: planId, userId },
      include: { orders: { select: { shopSlug: true, orderId: true } } },
    });
    if (!row) throw new DomainError('AGENT_PLAN_NOT_FOUND');
    return row;
  }

  private async view(userId: string, row: PlanRow): Promise<AgentPlanView> {
    const expired = row.expiresAt <= new Date();
    const groups: AgentGroup[] = [];
    let openRial = 0n;
    for (const [slug, lines] of AgentService.byShop(AgentService.linesOf(row))) {
      const placed = row.orders.find((o) => o.shopSlug === slug && o.orderId);
      const quote = await this.orders.quote(slug, lines);
      let order: AgentGroup['order'] = null;
      if (placed?.orderId) {
        const o = await this.orders.getMine(userId, placed.orderId);
        order = { id: o.id, code: o.code, status: o.status, pay: o.actions.pay };
      }
      const blocked = order ? null : quote.blocked;
      if (!order && !blocked && !expired) openRial += quote.totalRial;
      groups.push({
        shop: quote.shop,
        lines: quote.lines.map((l) => ({
          productId: l.productId,
          variantId: l.variantId,
          title: l.title,
          colorName: l.colorName,
          size: l.size,
          unitPriceRial: l.unitPriceRial.toString(),
          quantity: l.quantity,
          available: l.orderable,
        })),
        totalRial: quote.totalRial.toString(),
        blocked,
        order,
      });
    }
    return {
      id: row.id,
      expiresAt: row.expiresAt.toISOString(),
      expired,
      groups,
      openRial: openRial.toString(),
      createdAt: row.createdAt.toISOString(),
    };
  }
}
