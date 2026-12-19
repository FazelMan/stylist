import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { type AdminPlan, type PlanView, creditPackageSchema } from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { AnalyticsService } from '../analytics';
import { CreditsService, type WalletOwnerRef } from '../credits';
import { PAYMENT_GATEWAY, type PaymentGateway } from './payment-gateway';

const packagesSchema = z.array(creditPackageSchema);
/** A plan payment gives a 30-day subscription (Decision Q123). */
const PLAN_DAYS = 30;

export type PaymentRequest = { packageId: string } | { planCode: string };

interface LockedPayment {
  id: string;
  accountId: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';
  amountRial: bigint;
  credits: number;
  planCode: string | null;
  returnTo: 'SHOP' | 'USER';
  authority: string | null;
}

/**
 * Plans, credit packages and payments (docs/02 Plan, Subscription, Payment; phase-1 M1.6 task
 * 3–4). Credits are added only by CreditsService, only after the gateway verifies the stored
 * amount, and only once per payment: the payment row is locked and must still be PENDING, and a
 * lot per payment is unique (docs/05 §2.6).
 */
@Injectable()
export class BillingService implements OnModuleInit {
  private readonly logger = new Logger('Billing');

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    @Inject(ENV) private readonly env: Env,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
  ) {}

  onModuleInit(): void {
    this.credits.useSimulatedCredits(this.gateway.name === 'fake');
    this.credits.provideDiscount((tx, accountId, at) => this.discountOf(tx, accountId, at));
  }

  /** Largest discount of the wallet's ACTIVE subscriptions at `at` (Q27, Q123). */
  async discountOf(tx: TenantTx, accountId: string, at: Date): Promise<number> {
    const plan = await this.activePlan(accountId, at, tx);
    return plan?.discountPct ?? 0;
  }

  /** Marks subscriptions past their end as EXPIRED (hourly scheduler). Returns the count. */
  async expireSubscriptions(now: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.client.subscription.updateMany({
      where: { status: 'ACTIVE', endsAt: { lte: now } },
      data: { status: 'EXPIRED' },
    });
    return count;
  }

  async activePlan(
    accountId: string,
    at: Date = new Date(),
    tx?: TenantTx,
  ): Promise<{ code: string; nameFa: string; discountPct: number; endsAt: string } | null> {
    const db = tx ?? this.prisma.client;
    const subs = await db.subscription.findMany({
      where: { accountId, status: 'ACTIVE', startsAt: { lte: at }, endsAt: { gt: at } },
      select: { planCode: true, startsAt: true, endsAt: true },
    });
    if (subs.length === 0) return null;
    const plans = await db.plan.findMany({
      where: { code: { in: subs.map((s) => s.planCode) } },
      select: { code: true, nameFa: true, discountPct: true },
    });
    let best: { code: string; nameFa: string; discountPct: number; endsAt: string } | null = null;
    for (const s of subs) {
      // Subscriptions predate payment links. Match the payment that started this term.
      if (
        this.gateway.name !== 'fake' &&
        (await db.payment.findFirst({
          where: {
            accountId,
            planCode: s.planCode,
            gateway: 'fake',
            status: 'PAID',
            paidAt: { gte: s.startsAt, lte: new Date(s.startsAt.getTime() + 15000) },
          },
          select: { id: true },
        }))
      )
        continue;
      const plan = plans.find((p) => p.code === s.planCode);
      if (plan && (!best || plan.discountPct > best.discountPct)) {
        best = { ...plan, endsAt: s.endsAt.toISOString() };
      }
    }
    return best;
  }

  /** Wallets with an active subscription to this plan now (console batch filter). */
  async accountIdsOnPlan(planCode: string, at: Date = new Date()): Promise<string[]> {
    const rows = await this.prisma.client.subscription.findMany({
      where: { planCode, status: 'ACTIVE', startsAt: { lte: at }, endsAt: { gt: at } },
      select: { accountId: true },
      distinct: ['accountId'],
    });
    return rows.map((r) => r.accountId);
  }

  async packages() {
    return this.settings.get('credits.packages', packagesSchema, []);
  }

  async plans(): Promise<PlanView[]> {
    const rows = await this.prisma.client.plan.findMany({
      where: { active: true },
      orderBy: { priceRialMonthly: 'asc' },
    });
    return rows.map((p) => ({
      code: p.code,
      nameFa: p.nameFa,
      priceRialMonthly: p.priceRialMonthly.toString(),
      monthlyCredits: p.monthlyCredits,
      discountPct: p.discountPct,
      placeholder: (p.features as { placeholder?: unknown } | null)?.placeholder === true,
    }));
  }

  /** Every plan, active or not (console settings, M1.11). */
  async adminPlans(): Promise<AdminPlan[]> {
    const rows = await this.prisma.client.plan.findMany({ orderBy: { priceRialMonthly: 'asc' } });
    return rows.map((p) => ({
      code: p.code,
      nameFa: p.nameFa,
      priceRial: p.priceRialMonthly.toString(),
      monthlyCredits: p.monthlyCredits,
      discountPct: p.discountPct,
      placeholder: (p.features as { placeholder?: unknown } | null)?.placeholder === true,
      active: p.active,
    }));
  }

  /**
   * Updates or adds plans (SUPER_ADMIN console). Other keys of `features` are kept; a plan is
   * never deleted (subscriptions point to it), only deactivated. Returns the before and after
   * lists for the caller's audit entry (PLAN_CHANGED).
   */
  async setPlans(plans: AdminPlan[]): Promise<{ before: AdminPlan[]; after: AdminPlan[] }> {
    const before = await this.adminPlans();
    await this.prisma.client.$transaction(async (tx) => {
      for (const p of plans) {
        const current = await tx.plan.findUnique({
          where: { code: p.code },
          select: { features: true },
        });
        const features = {
          ...((current?.features as Record<string, unknown> | null) ?? {}),
          placeholder: p.placeholder,
        } as Prisma.InputJsonValue;
        const data = {
          nameFa: p.nameFa,
          priceRialMonthly: BigInt(p.priceRial),
          monthlyCredits: p.monthlyCredits,
          discountPct: p.discountPct,
          active: p.active,
          features,
        };
        await tx.plan.upsert({
          where: { code: p.code },
          create: { code: p.code, ...data },
          update: data,
        });
      }
    });
    return { before, after: await this.adminPlans() };
  }

  /** Creates a PENDING payment and opens it at the gateway. */
  async start(
    owner: WalletOwnerRef,
    req: PaymentRequest,
  ): Promise<{ paymentId: string; redirectUrl: string }> {
    let amountRial: bigint;
    let credits: number;
    let packageId: string | null = null;
    let planCode: string | null = null;
    if ('packageId' in req) {
      const pkg = (await this.packages()).find((p) => p.id === req.packageId);
      if (!pkg) throw new DomainError('PACKAGE_NOT_FOUND');
      if (this.gateway.name === 'zarinpal' && pkg.placeholder)
        throw new DomainError('PACKAGE_NOT_FOUND');
      amountRial = BigInt(pkg.priceRial);
      credits = pkg.credits;
      packageId = pkg.id;
    } else {
      if (!('shopId' in owner)) throw new DomainError('PLAN_NOT_FOUND');
      const plan = await this.prisma.client.plan.findUnique({ where: { code: req.planCode } });
      if (!plan?.active || plan.priceRialMonthly <= 0n) throw new DomainError('PLAN_NOT_FOUND');
      if (
        this.gateway.name === 'zarinpal' &&
        (plan.features as { placeholder?: boolean } | null)?.placeholder
      )
        throw new DomainError('PLAN_NOT_FOUND');
      amountRial = plan.priceRialMonthly;
      credits = plan.monthlyCredits;
      planCode = plan.code;
    }
    const accountId = await this.credits.accountFor(owner);
    const payment = await this.prisma.client.payment.create({
      data: {
        accountId,
        amountRial,
        credits,
        packageId,
        planCode,
        gateway: this.gateway.name,
        returnTo: 'shopId' in owner ? 'SHOP' : 'USER',
      },
      select: { id: true },
    });
    try {
      const opened = await this.gateway.create({
        paymentId: payment.id,
        amountRial,
        callbackUrl: `${this.env.PUBLIC_SITE_URL}/v1/payments/callback/${this.gateway.name}`,
      });
      await this.prisma.client.payment.update({
        where: { id: payment.id },
        data: { authority: opened.authority },
      });
      await this.analytics.track(
        'payment.started',
        'shopId' in owner ? { shopId: owner.shopId } : { userId: owner.userId },
        { paymentId: payment.id, gateway: this.gateway.name.toUpperCase() },
      );
      return { paymentId: payment.id, redirectUrl: opened.redirectUrl };
    } catch (err) {
      await this.prisma.client.payment.update({
        where: { id: payment.id },
        data: { status: 'FAILED', failureReason: 'GATEWAY_CREATE_FAILED' },
      });
      throw err;
    }
  }

  /**
   * The gateway's return (browser redirect). Never trusts `Status`: only `verify` with the
   * stored amount pays. Returns the web page to send the browser to.
   */
  async callback(gateway: string, authority: string | undefined, status: string | undefined) {
    const payment =
      gateway === this.gateway.name && authority
        ? await this.prisma.client.payment.findUnique({
            where: { authority, gateway },
            select: { id: true },
          })
        : null;
    if (!payment) {
      this.logger.warn({ gateway }, 'payment callback for an unknown authority');
      return this.returnUrl('SHOP', 'unknown', 'failed');
    }
    const result = await this.prisma.client.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<LockedPayment[]>`
        SELECT id, "accountId", status, "amountRial", credits, "planCode", "returnTo", authority
        FROM payments WHERE id = ${payment.id} FOR UPDATE`;
        const p = rows[0];
        if (!p) return null;
        if (p.status !== 'PENDING') return { ...p, settledNow: false, previousPlan: null };
        const fail = async (reason: string) => {
          await tx.payment.update({
            where: { id: p.id },
            data: { status: 'FAILED', failureReason: reason },
          });
          return { ...p, status: 'FAILED' as const, settledNow: true, previousPlan: null, reason };
        };
        if (status !== 'OK' && gateway !== 'zarinpal') return fail('CANCELED_BY_USER');
        const verified = await this.gateway.verify({
          authority: p.authority ?? '',
          amountRial: p.amountRial,
        });
        if (!verified.ok) return fail(verified.reason);
        await this.credits.creditPayment(tx, {
          accountId: p.accountId,
          paymentId: p.id,
          credits: p.credits,
          source: p.planCode ? 'PLAN_MONTHLY' : 'PURCHASE',
        });
        let previousPlan: string | null = null;
        if (p.planCode) {
          // Upgrade: the previous subscription ends now, without pro-rating (Q123).
          const now = new Date();
          previousPlan =
            (
              await tx.subscription.findFirst({
                where: { accountId: p.accountId, status: 'ACTIVE' },
                select: { planCode: true },
              })
            )?.planCode ?? null;
          await tx.subscription.updateMany({
            where: { accountId: p.accountId, status: 'ACTIVE' },
            data: { status: 'CANCELED', endsAt: now },
          });
          await tx.subscription.create({
            data: {
              accountId: p.accountId,
              planCode: p.planCode,
              startsAt: now,
              endsAt: new Date(now.getTime() + PLAN_DAYS * 86_400_000),
              status: 'ACTIVE',
            },
          });
        }
        await tx.payment.update({
          where: { id: p.id },
          data: { status: 'PAID', refId: verified.refId, paidAt: new Date() },
        });
        return { ...p, status: 'PAID' as const, settledNow: true, previousPlan };
      },
      { timeout: 15000 },
    );
    if (!result) return this.returnUrl('SHOP', 'unknown', 'failed');
    if (result.settledNow) await this.trackSettled(result);
    return this.returnUrl(result.returnTo, result.id, result.status === 'PAID' ? 'paid' : 'failed');
  }

  /** payment.succeeded or payment.failed, then credits.purchased or plan.changed (docs/06 §6). */
  private async trackSettled(p: {
    id: string;
    accountId: string;
    status: string;
    credits: number;
    planCode: string | null;
    previousPlan: string | null;
    reason?: string;
  }): Promise<void> {
    const owner = await this.prisma
      .unscoped('analytics: owner of a settled payment')
      .creditAccount.findUnique({
        where: { id: p.accountId },
        select: { shopId: true, userId: true },
      });
    const ctx = { shopId: owner?.shopId ?? null, userId: owner?.userId ?? null };
    if (p.status !== 'PAID') {
      const reason = p.reason
        ?.toUpperCase()
        .replace(/[^A-Z0-9_]/g, '_')
        .slice(0, 40);
      await this.analytics.track('payment.failed', ctx, {
        paymentId: p.id,
        ...(reason ? { reason } : {}),
      });
      return;
    }
    await this.analytics.track('payment.succeeded', ctx, { paymentId: p.id });
    if (p.planCode) {
      await this.analytics.track('plan.changed', ctx, { from: p.previousPlan, to: p.planCode });
    } else {
      await this.analytics.track('credits.purchased', ctx, { credits: p.credits, paymentId: p.id });
    }
  }

  private returnUrl(returnTo: 'SHOP' | 'USER', paymentId: string, status: 'paid' | 'failed') {
    const page = returnTo === 'SHOP' ? '/dashboard/credits' : '/account/credits';
    const url = new URL(page, this.env.PUBLIC_SITE_URL);
    url.searchParams.set('payment', paymentId);
    url.searchParams.set('status', status);
    return url.toString();
  }
}
