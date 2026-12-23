import { Inject, Injectable } from '@nestjs/common';
import {
  TRENDS_CONFIG_DEFAULT,
  TREND_DASHBOARD_DAYS_MAX,
  type SeasonKey,
  type TrendCell,
  type TrendDashboard,
  type TrendDimension,
  type TrendReport,
  type TrendRow,
  type TrendSignal,
  type TrendsConfig,
  cellVisible,
  previousSeason,
  seasonDays,
  tehranDay,
  trendColorOf,
  trendIndex,
  trendReportSchema,
  trendsConfigSchema,
} from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { AuditService } from '../audit';
import { BillingService } from '../billing';
import { CategoriesService } from '../catalog';
import { CreditsService } from '../credits';
import { JobsService } from '../jobs';
import { SearchService } from '../search';
import { ShopsService } from '../shops';
import { OrderIntentsService } from '../storefront';

export const TRENDS_CONFIG_KEY = 'trends.config';
const DAY_MS = 86_400_000;
const RISING = 10;
/** Advisory lock of the dashboard contract list (read-modify-write of one setting). */
const GRANT_LOCK = 61_302;

/** Start of a Tehran calendar day as a UTC instant (Tehran is UTC+3:30, no DST since 1401). */
const tehranStart = (day: string) => new Date(Date.parse(`${day}T00:00:00+03:30`));
const dayDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** Raw rows of one source: a key, the shop it came from (null for searches), a count. */
interface SourceRow {
  dimension: TrendDimension;
  key: string;
  shopId: string | null;
  n: number;
}

/**
 * M3.6 (ADR 0034, SCP-0015): the Iran fashion trend index. The daily aggregate keeps only counts
 * per (signal, dimension, key) and the number of distinct shops — never a shop id, a person, a
 * product or a query. Reports and the dashboard show a cell only above the anonymity thresholds.
 */
@Injectable()
export class TrendsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SearchService) private readonly search: SearchService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(OrderIntentsService) private readonly intents: OrderIntentsService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ShopsService) private readonly shops: ShopsService,
  ) {}

  private get db() {
    return this.prisma.unscoped('trend aggregates are platform data without any shop (M3.6)');
  }

  config(): Promise<TrendsConfig> {
    return this.settings.get(TRENDS_CONFIG_KEY, trendsConfigSchema, TRENDS_CONFIG_DEFAULT);
  }

  // ---------- daily aggregation ----------

  /** Recomputes one Tehran day (idempotent: the day's rows are replaced in one transaction). */
  async aggregate(day: string): Promise<number> {
    const from = tehranStart(day);
    const to = tehranStart(addDays(day, 1));
    const [searches, allTryons, allClicks, foreign] = await Promise.all([
      this.search.trendSignals(from, to),
      this.jobs.tryonTrendSignals(from, to),
      this.intents.trendSignals(from, to),
      this.shops.idsOutsideIran(),
    ]);
    // M3.7: the index is Iran's; shops of other markets are left out.
    const tryons = allTryons.filter((r) => !foreign.has(r.shopId));
    const clicks = allClicks.filter((r) => !foreign.has(r.shopId));
    const cells = [
      ...this.fold(
        'SEARCH',
        searches.map((r) => ({ ...r, shopId: null })),
      ),
      ...this.fold(
        'TRYON',
        tryons.map((r) => ({ dimension: 'CATEGORY', key: r.category, shopId: r.shopId, n: r.n })),
      ),
      ...this.fold(
        'CLICK',
        clicks.flatMap((r): SourceRow[] => {
          const out: SourceRow[] = [
            { dimension: 'CATEGORY', key: r.categoryId, shopId: r.shopId, n: r.n },
          ];
          const color = trendColorOf(r.colorName);
          if (color) out.push({ dimension: 'COLOR', key: color, shopId: r.shopId, n: r.n });
          return out;
        }),
      ),
    ];
    const date = dayDate(day);
    await this.db.$transaction([
      this.db.trendDaily.deleteMany({ where: { day: date } }),
      this.db.trendDaily.createMany({
        data: cells.map((c) => ({
          day: date,
          signal: c.signal,
          dimension: c.dimension,
          key: c.key,
          count: c.count,
          shops: c.shops,
          top: c.top,
        })),
      }),
    ]);
    return cells.length;
  }

  /** Sums the rows of one signal per key; distinct shops are counted, then the ids dropped. */
  private fold(signal: TrendSignal, rows: readonly SourceRow[]): TrendCell[] {
    const acc = new Map<string, { cell: TrendCell; shops: Map<string, number> }>();
    for (const r of rows) {
      if (!r.key) continue;
      const k = `${r.dimension}|${r.key}`;
      const entry = acc.get(k) ?? {
        cell: { signal, dimension: r.dimension, key: r.key, count: 0, shops: null, top: null },
        shops: new Map<string, number>(),
      };
      entry.cell.count += r.n;
      if (r.shopId) entry.shops.set(r.shopId, (entry.shops.get(r.shopId) ?? 0) + r.n);
      acc.set(k, entry);
    }
    return [...acc.values()].map(({ cell, shops }) => ({
      ...cell,
      shops: signal === 'SEARCH' ? null : shops.size,
      top: signal === 'SEARCH' ? null : Math.max(0, ...shops.values()),
    }));
  }

  /**
   * Cells of a period (inclusive Tehran days). Distinct shops over several days are not stored,
   * so the period's value is the largest daily one: a lower bound of the true number, which can
   * only hide more, never show a cell that is too small (anonymity first).
   */
  async cells(first: string, last: string): Promise<TrendCell[]> {
    const rows = await this.db.trendDaily.groupBy({
      by: ['signal', 'dimension', 'key'],
      where: { day: { gte: dayDate(first), lte: dayDate(last) } },
      _sum: { count: true },
      _max: { shops: true },
    });
    // The largest shop over the period is at most the sum of each day's largest.
    const tops = await this.db.trendDaily.groupBy({
      by: ['signal', 'dimension', 'key'],
      where: { day: { gte: dayDate(first), lte: dayDate(last) }, signal: { not: 'SEARCH' } },
      _sum: { top: true },
    });
    const topOf = new Map(tops.map((t) => [`${t.signal}|${t.dimension}|${t.key}`, t._sum.top]));
    return rows.map((r) => ({
      signal: r.signal as TrendSignal,
      dimension: r.dimension as TrendDimension,
      key: r.key,
      count: r._sum.count ?? 0,
      shops: r.signal === 'SEARCH' ? null : (r._max.shops ?? 0),
      top:
        r.signal === 'SEARCH'
          ? null
          : (topOf.get(`${r.signal}|${r.dimension}|${r.key}`) ?? r._sum.count ?? 0),
    }));
  }

  private async labelled(rows: TrendRow[]): Promise<TrendRow[]> {
    const names = new Map((await this.categories.all()).map((c) => [c.id, c.nameFa]));
    return rows.map((r) => ({
      ...r,
      label: r.dimension === 'CATEGORY' ? (names.get(r.key) ?? r.key) : r.key,
    }));
  }

  // ---------- seasonal report (public after an operator publishes it) ----------

  async buildReport(season: SeasonKey): Promise<TrendReport> {
    const config = await this.config();
    const days = seasonDays(season);
    const before = seasonDays(previousSeason(season));
    const rows = await this.labelled(
      trendIndex(
        await this.cells(days.first, days.last),
        await this.cells(before.first, before.last),
        config,
      ),
    );
    const rising = rows
      .filter((r) => r.changePct !== null && r.changePct > 0)
      .sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0))
      .slice(0, RISING);
    return {
      season,
      status: 'DRAFT',
      from: days.first,
      to: days.last,
      rows,
      rising,
      thresholds: { minEvents: config.minEvents, minShops: config.minShops },
      generatedAt: new Date().toISOString(),
      publishedAt: null,
    };
  }

  /** Operator CLI: (re)generates a draft; a published report never changes. */
  async draft(season: SeasonKey, actorUserId: string): Promise<TrendReport> {
    const existing = await this.db.trendReport.findUnique({ where: { season } });
    if (existing?.status === 'PUBLISHED') throw new DomainError('TRENDS_REPORT_PUBLISHED');
    const report = await this.buildReport(season);
    await this.db.trendReport.upsert({
      where: { season },
      create: { season, status: 'DRAFT', payload: report },
      update: { status: 'DRAFT', payload: report },
    });
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'TREND_REPORT_DRAFTED',
      targetType: 'TREND_REPORT',
      targetId: season,
    });
    return report;
  }

  async publish(season: SeasonKey, actorUserId: string, reason: string): Promise<TrendReport> {
    const row = await this.db.trendReport.findUnique({ where: { season } });
    if (!row) throw new DomainError('TRENDS_REPORT_NOT_FOUND');
    if (row.status === 'PUBLISHED') return this.view(row);
    const now = new Date();
    const report = {
      ...trendReportSchema.parse(row.payload),
      status: 'PUBLISHED' as const,
      publishedAt: now.toISOString(),
    };
    // Only a draft is published (a concurrent publish finds no draft and keeps the first).
    const { count } = await this.db.trendReport.updateMany({
      where: { season, status: 'DRAFT' },
      data: {
        status: 'PUBLISHED',
        publishedAt: now,
        publishedByUserId: actorUserId,
        payload: report,
      },
    });
    if (count === 0)
      return this.view(await this.db.trendReport.findUniqueOrThrow({ where: { season } }));
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'TREND_REPORT_PUBLISHED',
      targetType: 'TREND_REPORT',
      targetId: season,
      meta: { reason },
    });
    return report;
  }

  private view(row: { payload: Prisma.JsonValue }): TrendReport {
    return trendReportSchema.parse(row.payload);
  }

  async publicReports(): Promise<{ items: { season: string; publishedAt: string }[] }> {
    const rows = await this.db.trendReport.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: { season: 'desc' },
      select: { season: true, publishedAt: true },
    });
    return {
      items: rows.map((r) => ({
        season: r.season,
        publishedAt: (r.publishedAt ?? new Date(0)).toISOString(),
      })),
    };
  }

  async publicReport(season: string): Promise<TrendReport> {
    const row = await this.db.trendReport.findUnique({ where: { season } });
    if (row?.status !== 'PUBLISHED') throw new DomainError('TRENDS_REPORT_NOT_FOUND');
    return this.view(row);
  }

  // ---------- the paid dashboard ----------

  /** Shops on a dashboard plan, or with a contract (CLI grant). */
  async hasDashboard(shopId: string): Promise<boolean> {
    // Read fresh (not through the settings cache): a contract grant or revocation takes effect at once.
    const parsed = trendsConfigSchema.safeParse(await this.settings.raw(TRENDS_CONFIG_KEY));
    const config = parsed.success ? parsed.data : TRENDS_CONFIG_DEFAULT;
    if (config.dashboardShopIds.includes(shopId)) return true;
    const accountId = await this.credits.accountFor({ shopId });
    const plan = await this.billing.activePlan(accountId);
    return plan !== null && config.dashboardPlans.includes(plan.code);
  }

  async dashboard(shopId: string, from: string, to: string): Promise<TrendDashboard> {
    if (!(await this.hasDashboard(shopId))) throw new DomainError('TRENDS_PLAN_REQUIRED');
    const span = (Date.parse(to) - Date.parse(from)) / DAY_MS;
    if (!(span >= 6 && span < TREND_DASHBOARD_DAYS_MAX)) throw new DomainError('TRENDS_RANGE');
    const config = await this.config();
    const length = Math.round(span) + 1;
    const rows = await this.labelled(
      trendIndex(
        await this.cells(from, to),
        await this.cells(addDays(from, -length), addDays(from, -1)),
        config,
      ),
    );
    const weeks: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 7)) weeks.push(d);
    const perWeek = await Promise.all(
      weeks.map(async (start) => {
        const end = addDays(start, 6) < to ? addDays(start, 6) : to;
        const index = trendIndex(await this.cells(start, end), [], config);
        return new Map(index.map((r) => [`${r.dimension}|${r.key}`, r.index]));
      }),
    );
    return {
      from,
      to,
      weeks,
      series: rows.map((r) => ({
        dimension: r.dimension,
        key: r.key,
        points: perWeek.map((m) => m.get(`${r.dimension}|${r.key}`) ?? null),
      })),
      rows,
      thresholds: { minEvents: config.minEvents, minShops: config.minShops },
    };
  }

  /** Operator CLI: a contract grant of the dashboard (audited); undone with `add = false`. */
  async grantDashboard(shopId: string, add: boolean, actorUserId: string, reason: string) {
    // Read-modify-write under a lock, from the table (not the cache): two grants at once both stay.
    await this.prisma.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${GRANT_LOCK})`;
      const parsed = trendsConfigSchema.safeParse(await this.settings.raw(TRENDS_CONFIG_KEY, tx));
      const config = parsed.success ? parsed.data : TRENDS_CONFIG_DEFAULT;
      const ids = new Set(config.dashboardShopIds);
      if (add) ids.add(shopId);
      else ids.delete(shopId);
      await this.settings.set(TRENDS_CONFIG_KEY, { ...config, dashboardShopIds: [...ids] }, tx);
      await this.audit.record(
        {
          actorUserId,
          shopId,
          action: add ? 'TRENDS_DASHBOARD_GRANTED' : 'TRENDS_DASHBOARD_REVOKED',
          targetType: 'SHOP',
          targetId: shopId,
          meta: { reason },
        },
        tx,
      );
    });
  }

  /** Days to (re)aggregate on each scheduler run: yesterday and today (late events). */
  static recentDays(now: Date = new Date()): string[] {
    return [tehranDay(new Date(now.getTime() - DAY_MS)), tehranDay(now)];
  }

  /** For tests and the CLI: is a cell visible under the current config. */
  async visible(c: TrendCell): Promise<boolean> {
    return cellVisible(c, await this.config());
  }
}
