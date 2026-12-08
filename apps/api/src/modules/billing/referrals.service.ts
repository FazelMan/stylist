import { Inject, Injectable } from '@nestjs/common';
import {
  REFERRAL_PRICING_DEFAULT,
  type ReferralPricing,
  referralFee,
  referralPricingSchema,
} from '@stylist/contracts';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { AuditService } from '../audit';
import { type AdminRequestMeta, auditRequest } from '../credits';

export const REFERRAL_PRICING_KEY = 'referral.pricing';

/** Iran has no daylight saving since 2022: Tehran is UTC+03:30 all year. */
const TEHRAN_OFFSET_MS = 3.5 * 3_600_000;

function startOfTehranDay(at: Date): Date {
  const day = new Date(at.getTime() + TEHRAN_OFFSET_MS).toISOString().slice(0, 10);
  return new Date(Date.parse(`${day}T00:00:00Z`) - TEHRAN_OFFSET_MS);
}

/** Checks that a search log id names a real public search within the window (search module). */
export type SearchRefCheck = (searchLogId: bigint, windowHours: number) => Promise<boolean>;

export interface ReferralClick {
  shopId: string;
  orderIntentId: string;
  productId: string;
  searchLogId: bigint;
  /** Price of the clicked item in rial (the variant, else the lowest available); null if none. */
  priceRial: bigint | null;
}

/**
 * Revenue from order clicks that came from public search (M2.9, ADR 0028). The price model (OFF,
 * CPC or COMMISSION) is a platform setting changed only by SUPER_ADMIN, with an audit record.
 *
 * Neutrality (terms of use, critical test): this service only records fees. Nothing here is read
 * by search ranking, the search index or «با چی ست کنم؟», and no ranking code imports it.
 */
@Injectable()
export class ReferralsService {
  private refCheck: SearchRefCheck | null = null;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** The search module registers how a search log id is checked (it owns search_logs). */
  provideSearchRefCheck(fn: SearchRefCheck): void {
    this.refCheck = fn;
  }

  pricing(tx?: TenantTx): Promise<ReferralPricing> {
    return this.settings.get(
      REFERRAL_PRICING_KEY,
      referralPricingSchema,
      REFERRAL_PRICING_DEFAULT,
      tx,
    );
  }

  async setPricing(
    next: ReferralPricing,
    actorUserId: string,
    request: AdminRequestMeta,
  ): Promise<ReferralPricing> {
    const before = await this.pricing();
    if (JSON.stringify(before) === JSON.stringify(next)) return before;
    await this.settings.set(REFERRAL_PRICING_KEY, next);
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'REFERRAL_PRICING_CHANGED',
      targetType: 'Setting',
      targetId: REFERRAL_PRICING_KEY,
      meta: { before, after: next, request: auditRequest(request) },
    });
    return next;
  }

  /**
   * The search log id of a click when it names a real public search with results, made within
   * the window; null otherwise (a wrong or old id never fails the click, it only is not counted).
   */
  async checkRef(raw: string | null): Promise<bigint | null> {
    if (!raw || !this.refCheck) return null;
    const id = BigInt(raw);
    const { windowHours } = await this.pricing();
    return (await this.refCheck(id, windowHours)) ? id : null;
  }

  /**
   * Records the fee of an order click from search, in the shop's transaction. One fee per search
   * and product (a repeated click is free); the shop's daily cap trims the last fee of the day.
   * Returns the fee, or null when nothing is charged.
   */
  async accrue(tx: TenantTx, click: ReferralClick): Promise<bigint | null> {
    const pricing = await this.pricing(tx);
    let fee = referralFee(pricing, click.priceRial);
    if (fee === null || pricing.model === 'OFF') return null;
    // One accrual per shop at a time (until this transaction ends): two clicks at once can neither
    // both pass the «already charged» check (the second would hit the unique index and fail the
    // click) nor both fit under the daily cap.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`referral:${click.shopId}`}))`;
    const seen = await tx.searchReferralCharge.findFirst({
      where: { shopId: click.shopId, searchLogId: click.searchLogId, productId: click.productId },
      select: { id: true },
    });
    if (seen) return null;
    const cap = BigInt(pricing.dailyCapRial);
    if (cap > 0n) {
      const today = await tx.searchReferralCharge.aggregate({
        where: { shopId: click.shopId, createdAt: { gte: startOfTehranDay(new Date()) } },
        _sum: { amountRial: true },
      });
      const left = cap - (today._sum.amountRial ?? 0n);
      if (left <= 0n) return null;
      if (fee > left) fee = left;
    }
    await tx.searchReferralCharge.create({
      data: {
        shopId: click.shopId,
        orderIntentId: click.orderIntentId,
        productId: click.productId,
        searchLogId: click.searchLogId,
        model: pricing.model,
        amountRial: fee,
      },
    });
    return fee;
  }

  /** A shop's fees in a period, for its dashboard. */
  async summary(
    shopId: string,
    from: Date,
    to: Date,
  ): Promise<{ model: ReferralPricing['model']; charges: number; totalRial: string }> {
    const [pricing, agg] = await Promise.all([
      this.pricing(),
      this.prisma.forShop(shopId, (tx) =>
        tx.searchReferralCharge.aggregate({
          where: { shopId, createdAt: { gte: from, lt: to } },
          _count: { _all: true },
          _sum: { amountRial: true },
        }),
      ),
    ]);
    return {
      model: pricing.model,
      charges: agg._count._all,
      totalRial: (agg._sum.amountRial ?? 0n).toString(),
    };
  }
}
