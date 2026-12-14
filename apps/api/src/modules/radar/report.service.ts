import { Inject, Injectable } from '@nestjs/common';
import {
  RADAR_REPORT_MIN_QUERY,
  type RadarReport,
  type RadarReportPeriod,
} from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { CategoriesService } from '../catalog';
import { SearchService } from '../search';

const DAY_MS = 86_400_000;
const TOP_ITEMS = 10;
const TOP_QUERIES = 15;
/** A category's price is compared only when the shop has this many priced items in it. */
const MIN_PRICED = 3;

const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);
const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

/**
 * ADR 0053: the brand report of one radar shop. Its own counts in the public search (ADR 0052),
 * the demand in its categories from the anonymous search log (through SearchService, rule 2), its
 * prices against the other radar shops, and the state of its data. Read-only.
 */
@Injectable()
export class RadarReportService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SearchService) private readonly search: SearchService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
  ) {}

  private get db() {
    // Platform tables without shopId (not tenant data): the guarded client accepts them.
    return this.prisma.client;
  }

  async report(sourceId: string, days: RadarReportPeriod, now = new Date()): Promise<RadarReport> {
    const source = await this.db.radarSource.findUnique({
      where: { id: sourceId },
      select: { id: true, name: true, domain: true, enabled: true },
    });
    if (!source) throw new DomainError('RADAR_SOURCE_NOT_FOUND');
    const to = dayOf(now);
    const fromDate = new Date(dateOf(to).getTime() - (days - 1) * DAY_MS);
    const from = dayOf(fromDate);
    const prevFrom = new Date(fromDate.getTime() - days * DAY_MS);
    const end = new Date(dateOf(to).getTime() + DAY_MS);

    const [itemDays, clickDays, prev, since, items, queries, catalog, cats] = await Promise.all([
      this.db.$queryRaw<{ day: Date; i: bigint; p: bigint }[]>`
        SELECT day, sum(impressions) AS i, sum("positionSum") AS p
        FROM radar_item_days WHERE "sourceId" = ${sourceId} AND day >= ${fromDate} AND day < ${end}
        GROUP BY day`,
      this.db.radarClick.findMany({
        where: { sourceId, day: { gte: fromDate, lt: end } },
        select: { day: true, clicks: true },
      }),
      this.db.$queryRaw<{ i: bigint | null; c: bigint | null }[]>`
        SELECT
          (SELECT sum(impressions) FROM radar_item_days
            WHERE "sourceId" = ${sourceId} AND day >= ${prevFrom} AND day < ${fromDate}) AS i,
          (SELECT sum(clicks) FROM radar_clicks
            WHERE "sourceId" = ${sourceId} AND day >= ${prevFrom} AND day < ${fromDate}) AS c`,
      this.db.$queryRaw<{ d: Date | null }[]>`
        SELECT least(
          (SELECT min(day) FROM radar_item_days WHERE "sourceId" = ${sourceId}),
          (SELECT min(day) FROM radar_query_days WHERE "sourceId" = ${sourceId})) AS d`,
      this.db.$queryRaw<{ id: string; t: string; i: bigint; p: bigint; c: bigint }[]>`
        SELECT "itemId" AS id, max(title) AS t, sum(impressions) AS i, sum("positionSum") AS p,
               sum(clicks) AS c
        FROM radar_item_days WHERE "sourceId" = ${sourceId} AND day >= ${fromDate} AND day < ${end}
        GROUP BY "itemId"
        ORDER BY c DESC, i DESC, id ASC
        LIMIT ${TOP_ITEMS}`,
      this.db.$queryRaw<{ q: string; i: bigint; c: bigint }[]>`
        SELECT query AS q, sum(impressions) AS i, sum(clicks) AS c
        FROM radar_query_days WHERE "sourceId" = ${sourceId} AND day >= ${fromDate} AND day < ${end}
        GROUP BY query
        ORDER BY c DESC, i DESC, q ASC`,
      this.db.$queryRaw<
        {
          live: bigint;
          priced: bigint;
          stock: bigint;
          shown: bigint;
          photo: bigint;
          nocat: bigint;
        }[]
      >`
        SELECT count(*) AS live,
               count(*) FILTER (WHERE i."priceRial" IS NOT NULL) AS priced,
               count(*) FILTER (WHERE i."inStock" IS TRUE) AS stock,
               count(*) FILTER (WHERE i."priceRial" IS NOT NULL AND i."inStock" IS NOT FALSE) AS shown,
               count(*) FILTER (WHERE EXISTS (
                 SELECT 1 FROM radar_images m
                 WHERE m."imageUrl" = i."imageUrl" AND m.status = 'READY')) AS photo,
               count(*) FILTER (WHERE i.category IS NULL) AS nocat
        FROM radar_items i WHERE i."sourceId" = ${sourceId} AND i."expiresAt" > ${now}`,
      this.categories.all(),
    ]);

    // Totals and the day-by-day series (every day of the period, zeros included).
    const byDay = new Map<string, { impressions: number; clicks: number }>();
    for (let d = fromDate.getTime(); d < end.getTime(); d += DAY_MS) {
      byDay.set(dayOf(new Date(d)), { impressions: 0, clicks: 0 });
    }
    let impressions = 0;
    let positionSum = 0;
    for (const r of itemDays) {
      const e = byDay.get(dayOf(r.day));
      if (e) e.impressions = n(r.i);
      impressions += n(r.i);
      positionSum += n(r.p);
    }
    let clicks = 0;
    for (const r of clickDays) {
      const e = byDay.get(dayOf(r.day));
      if (e) e.clicks = r.clicks;
      clicks += r.clicks;
    }
    const shownQueries = queries.filter((q) => n(q.i) >= RADAR_REPORT_MIN_QUERY);
    const searches = queries.reduce((s, q) => s + n(q.i), 0);

    // The shop's categories (of its live items) and their parents, without the top level.
    const names = new Map(cats.map((c) => [c.id, c] as const));
    const own = await this.db.radarItem.findMany({
      where: { sourceId, expiresAt: { gt: now }, category: { not: null } },
      distinct: ['category'],
      select: { category: true },
    });
    const scope = new Set<string>();
    for (const o of own) {
      let id: string | null = o.category;
      while (id) {
        const c = names.get(id);
        if (!c || c.parentId === null) break;
        scope.add(id);
        id = c.parentId;
      }
    }
    const demand = await this.search.demandFor(
      [...scope],
      fromDate,
      end,
      RADAR_REPORT_MIN_QUERY,
      TOP_QUERIES,
    );

    return {
      source,
      days,
      from,
      to,
      generatedAt: now.toISOString(),
      countingSince: since[0]?.d ? dayOf(since[0].d) : null,
      totals: {
        impressions,
        clicks,
        searches,
        avgPosition: impressions > 0 ? Math.round((positionSum / impressions) * 10) / 10 : null,
        prevImpressions: n(prev[0]?.i),
        prevClicks: n(prev[0]?.c),
      },
      daily: [...byDay.entries()].map(([day, v]) => ({ day, ...v })),
      topItems: items.map((r) => ({
        itemId: r.id,
        title: r.t,
        impressions: n(r.i),
        clicks: n(r.c),
        avgPosition: n(r.i) > 0 ? Math.round((n(r.p) / n(r.i)) * 10) / 10 : null,
      })),
      topQueries: shownQueries
        .slice(0, TOP_QUERIES)
        .map((q) => ({ query: q.q, impressions: n(q.i), clicks: n(q.c) })),
      hiddenQueries: queries.length - shownQueries.length,
      demand: {
        searches: demand.categories.reduce((s, c) => s + c.searches, 0),
        categories: demand.categories.map((c) => ({
          ...c,
          nameFa: names.get(c.categoryId)?.nameFa ?? c.categoryId,
        })),
        queries: demand.queries,
      },
      prices: await this.prices(sourceId, names, now),
      catalog: {
        live: n(catalog[0]?.live),
        priced: n(catalog[0]?.priced),
        inStock: n(catalog[0]?.stock),
        inSearch: n(catalog[0]?.shown),
        withPhoto: n(catalog[0]?.photo),
        uncategorized: n(catalog[0]?.nocat),
      },
      minQueryCount: RADAR_REPORT_MIN_QUERY,
    };
  }

  /** Median price of the shop's live items per category against the other radar shops' items. */
  private async prices(
    sourceId: string,
    names: ReadonlyMap<string, { nameFa: string }>,
    now: Date,
  ): Promise<RadarReport['prices']> {
    const rows = await this.db.$queryRaw<
      { c: string; n: bigint; med: number; mmed: number | null; mshops: bigint }[]
    >`
      WITH live AS (
        SELECT "sourceId", category, "priceRial" FROM radar_items
        WHERE "expiresAt" > ${now} AND "priceRial" IS NOT NULL AND category IS NOT NULL
          AND "inStock" IS NOT FALSE
      ), mine AS (
        SELECT category, count(*) AS n,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY "priceRial") AS med
        FROM live WHERE "sourceId" = ${sourceId}
        GROUP BY category HAVING count(*) >= ${MIN_PRICED}
      ), market AS (
        SELECT category, count(DISTINCT "sourceId") AS shops,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY "priceRial") AS med
        FROM live WHERE "sourceId" <> ${sourceId}
        GROUP BY category
      )
      SELECT mine.category AS c, mine.n, mine.med,
             CASE WHEN coalesce(market.shops, 0) >= 2 THEN market.med END AS mmed,
             coalesce(market.shops, 0) AS mshops
      FROM mine LEFT JOIN market USING (category)
      ORDER BY mine.n DESC, mine.category ASC`;
    return rows.map((r) => ({
      categoryId: r.c,
      nameFa: names.get(r.c)?.nameFa ?? r.c,
      items: n(r.n),
      shopMedianRial: BigInt(Math.round(r.med)).toString(),
      marketMedianRial: r.mmed === null ? null : BigInt(Math.round(r.mmed)).toString(),
      marketShops: n(r.mshops),
    }));
  }
}
