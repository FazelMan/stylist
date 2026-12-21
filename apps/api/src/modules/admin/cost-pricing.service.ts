import { Inject, Injectable } from '@nestjs/common';
import type { AdminCostReport, AdminPricing, CostGroup, UsdRateView } from '@stylist/contracts';
import { PrismaService } from '../../infra/prisma.service';
import { AuditService } from '../audit';
import { CreditsService } from '../credits';
import { JobsConsoleService } from '../jobs';
import { ShopsService } from '../shops';
import {
  type PricePoint,
  buildCostReport,
  fromMicros,
  modelOf,
  priceKey,
  toMicros,
  valueAt,
} from './cost-report';

const DAY_MS = 86_400_000;
const SEEN_DAYS = 92;

/**
 * ADR 0080: the price history of the platform's own cost (dollar rate, credit value, model
 * prices) and the SUPER_ADMIN cost report. Platform tables, append-only; read and written only
 * from the console. Shops and users never see any rial or dollar figure of this.
 */
@Injectable()
export class CostPricingService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JobsConsoleService) private readonly jobs: JobsConsoleService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(ShopsService) private readonly shops: ShopsService,
  ) {}

  private get db() {
    return this.prisma.unscoped('console: platform cost pricing (ADR 0080)');
  }

  private async usdRates(): Promise<{ points: PricePoint[]; latest: UsdRateView | null }> {
    const rows = await this.db.usdRate.findMany({ orderBy: { fetchedAt: 'asc' } });
    const last = rows.at(-1);
    return {
      points: rows.map((r) => ({ at: r.fetchedAt, value: r.rialPerUsd })),
      latest: last
        ? {
            rialPerUsd: last.rialPerUsd.toString(),
            source: last.source,
            fetchedAt: last.fetchedAt.toISOString(),
          }
        : null,
    };
  }

  private async creditPrices(): Promise<PricePoint[]> {
    const rows = await this.db.creditPrice.findMany({ orderBy: { effectiveFrom: 'asc' } });
    return rows.map((r) => ({ at: r.effectiveFrom, value: r.rialPerCredit }));
  }

  private async modelPrices(): Promise<Map<string, PricePoint[]>> {
    const rows = await this.db.modelPrice.findMany({ orderBy: { effectiveFrom: 'asc' } });
    const out = new Map<string, PricePoint[]>();
    for (const r of rows) {
      const k = priceKey(r.adapter, r.providerModel);
      out.set(k, [...(out.get(k) ?? []), { at: r.effectiveFrom, value: r.usdMicrosPerImage }]);
    }
    return out;
  }

  async report(
    from: Date,
    to: Date,
    shopId: string | null,
    groupBy: CostGroup,
  ): Promise<AdminCostReport> {
    const traces = await this.jobs.traceCosts(from, to, shopId);
    const charges = await this.credits.chargesOfJobs([...new Set(traces.map((t) => t.jobId))]);
    const [rates, creditPrices, modelPrices] = await Promise.all([
      this.usdRates(),
      this.creditPrices(),
      this.modelPrices(),
    ]);
    const names =
      groupBy === 'SHOP'
        ? await this.shops.namesOf([...new Set(traces.map((t) => t.shopId))])
        : new Map<string, { name: string }>();
    const built = buildCostReport({
      traces,
      charges,
      usdRates: rates.points,
      creditPrices,
      modelPrices,
      groupBy,
      label: (k) => names.get(k)?.name ?? k,
    });
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      groupBy,
      shopId,
      ...built,
      rate: rates.latest,
      rialPerCredit: (valueAt(creditPrices, new Date()) ?? 0n).toString(),
    };
  }

  async view(): Promise<AdminPricing> {
    const [rates, credit, prices, seen] = await Promise.all([
      this.db.usdRate.findMany({ orderBy: { fetchedAt: 'desc' }, take: 20 }),
      this.db.creditPrice.findMany({ orderBy: { effectiveFrom: 'desc' }, take: 20 }),
      this.modelPrices(),
      this.jobs.traceCosts(new Date(Date.now() - SEEN_DAYS * DAY_MS), new Date(), null),
    ]);
    const models = new Map<
      string,
      { adapter: string; providerModel: string; unit: string | null; attempts: number }
    >();
    for (const t of seen) {
      const providerModel = modelOf(t.providerModel);
      const k = priceKey(t.adapter, providerModel);
      const m = models.get(k) ?? { adapter: t.adapter, providerModel, unit: t.unit, attempts: 0 };
      m.attempts += 1;
      m.unit = m.unit ?? t.unit;
      models.set(k, m);
    }
    // A priced model shows even when it was not used lately (the adapter defaults too).
    for (const k of prices.keys()) {
      if (models.has(k)) continue;
      const [adapter = '', providerModel = ''] = k.split('|');
      models.set(k, { adapter, providerModel, unit: 'images', attempts: 0 });
    }
    const now = new Date();
    return {
      rates: rates.map((r) => ({
        rialPerUsd: r.rialPerUsd.toString(),
        source: r.source,
        fetchedAt: r.fetchedAt.toISOString(),
      })),
      creditPrices: credit.map((c) => ({
        rialPerCredit: c.rialPerCredit.toString(),
        effectiveFrom: c.effectiveFrom.toISOString(),
      })),
      models: [...models.entries()]
        .map(([k, m]) => {
          const points = prices.get(k);
          const price = points ? valueAt(points, now) : null;
          return { ...m, usdPerImage: price === null ? null : fromMicros(price) };
        })
        .sort((a, b) => b.attempts - a.attempts),
    };
  }

  async setCreditPrice(actorUserId: string, rialPerCredit: string): Promise<AdminPricing> {
    await this.prisma.client.$transaction(async (tx) => {
      await tx.creditPrice.create({ data: { rialPerCredit: BigInt(rialPerCredit), actorUserId } });
      await this.audit.record(
        {
          actorUserId,
          shopId: null,
          action: 'COST_PRICING_CHANGED',
          targetType: 'CreditPrice',
          targetId: 'credit',
          meta: { kind: 'CREDIT', rialPerCredit },
        },
        tx,
      );
    });
    return this.view();
  }

  async setUsdRate(actorUserId: string, rialPerUsd: string): Promise<AdminPricing> {
    await this.prisma.client.$transaction(async (tx) => {
      await tx.usdRate.create({
        data: { rialPerUsd: BigInt(rialPerUsd), source: 'MANUAL', actorUserId },
      });
      await this.audit.record(
        {
          actorUserId,
          shopId: null,
          action: 'COST_PRICING_CHANGED',
          targetType: 'UsdRate',
          targetId: 'usd',
          meta: { kind: 'USD_RATE', rialPerUsd },
        },
        tx,
      );
    });
    return this.view();
  }

  async setModelPrice(
    actorUserId: string,
    body: { adapter: string; providerModel: string; usdPerImage: string },
  ): Promise<AdminPricing> {
    await this.prisma.client.$transaction(async (tx) => {
      await tx.modelPrice.create({
        data: {
          adapter: body.adapter,
          providerModel: modelOf(body.providerModel),
          usdMicrosPerImage: toMicros(body.usdPerImage),
          actorUserId,
        },
      });
      await this.audit.record(
        {
          actorUserId,
          shopId: null,
          action: 'COST_PRICING_CHANGED',
          targetType: 'ModelPrice',
          targetId: priceKey(body.adapter, modelOf(body.providerModel)),
          meta: { kind: 'MODEL', usdPerImage: body.usdPerImage },
        },
        tx,
      );
    });
    return this.view();
  }
}
