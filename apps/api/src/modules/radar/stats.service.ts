import { Inject, Injectable } from '@nestjs/common';
import type { RadarSeenBody } from '@stylist/contracts';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { SearchService } from '../search';

/** A browser reports what it showed within this long after the search. */
const SEEN_WINDOW_MS = 3_600_000;
/** A click out still names its search within this long (as the search click report does). */
const CLICK_WINDOW_MS = 24 * 3_600_000;
const DAY_MS = 86_400_000;

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * ADR 0052: daily counts of radar items in the public search, for the brand report of the central
 * console. An impression is a radar item on the first page of a real, logged search, reported once
 * by the browser that showed it; a click is a visit through `/v1/public/go/:id`. Bots are not
 * counted. Counts only: no IP, session or user is read or kept.
 */
@Injectable()
export class RadarStatsService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(SearchService) private readonly search: SearchService,
  ) {}

  private get db() {
    // Platform tables without shopId (not tenant data): the guarded client accepts them.
    return this.prisma.client;
  }

  /** Returns how many items were counted (0 when the report is refused or repeated). */
  async seen(body: RadarSeenBody, bot: boolean, now = new Date()): Promise<number> {
    if (bot) return 0;
    const query = await this.search.recentQuery(body.logId, SEEN_WINDOW_MS);
    if (query === null) return 0;
    // Once per logged search: reloading a page or replaying the request adds nothing.
    const first = await this.redis.set(`radar:seen:${body.logId}`, '1', 'EX', 3600, 'NX');
    if (first === null) return 0;
    const positions = new Map<string, number>();
    for (const i of body.items) if (!positions.has(i.id)) positions.set(i.id, i.position);
    const items = await this.db.radarItem.findMany({
      where: { id: { in: [...positions.keys()] } },
      select: { id: true, sourceId: true, title: true },
    });
    if (items.length === 0) return 0;
    const day = dayOf(now);
    const ids = items.map((i) => i.id);
    const sources = items.map((i) => i.sourceId);
    const titles = items.map((i) => i.title.slice(0, 300));
    const pos = items.map((i) => positions.get(i.id) ?? 1);
    const shops = [...new Set(sources)];
    await this.db.$transaction([
      this.db.$executeRaw`
        INSERT INTO radar_item_days (day, "itemId", "sourceId", title, impressions, "positionSum")
        SELECT ${day}::date, x.i, x.s, x.t, 1, x.p
        FROM unnest(${ids}::text[], ${sources}::text[], ${titles}::text[], ${pos}::int[])
          AS x(i, s, t, p)
        ON CONFLICT (day, "itemId") DO UPDATE SET
          impressions = radar_item_days.impressions + 1,
          "positionSum" = radar_item_days."positionSum" + EXCLUDED."positionSum",
          title = EXCLUDED.title`,
      ...(query === ''
        ? []
        : [
            this.db.$executeRaw`
              INSERT INTO radar_query_days (day, "sourceId", query, impressions)
              SELECT ${day}::date, x.s, ${query}, 1 FROM unnest(${shops}::text[]) AS x(s)
              ON CONFLICT (day, "sourceId", query) DO UPDATE SET
                impressions = radar_query_days.impressions + 1`,
          ]),
    ]);
    return items.length;
  }

  /**
   * A visit out through the counting link (after RadarService.outbound counted it per shop): per
   * item, and per search text when the link names a recent logged search.
   */
  async clicked(itemId: string, logId: string | undefined, now = new Date()): Promise<void> {
    const item = await this.db.radarItem.findUnique({
      where: { id: itemId },
      select: { sourceId: true, title: true },
    });
    if (!item) return;
    const day = dayOf(now);
    const title = item.title.slice(0, 300);
    const query = logId ? await this.search.recentQuery(logId, CLICK_WINDOW_MS) : null;
    await this.db.$transaction([
      this.db.$executeRaw`
        INSERT INTO radar_item_days (day, "itemId", "sourceId", title, clicks)
        VALUES (${day}::date, ${itemId}, ${item.sourceId}, ${title}, 1)
        ON CONFLICT (day, "itemId") DO UPDATE SET
          clicks = radar_item_days.clicks + 1, title = EXCLUDED.title`,
      ...(query
        ? [
            this.db.$executeRaw`
              INSERT INTO radar_query_days (day, "sourceId", query, clicks)
              VALUES (${day}::date, ${item.sourceId}, ${query}, 1)
              ON CONFLICT (day, "sourceId", query) DO UPDATE SET
                clicks = radar_query_days.clicks + 1`,
          ]
        : []),
    ]);
  }

  /** Deletes days older than RADAR_STATS_RETENTION_DAYS; returns how many rows. */
  async purge(now = new Date()): Promise<number> {
    const before = new Date(
      dayOf(new Date(now.getTime() - this.env.RADAR_STATS_RETENTION_DAYS * DAY_MS)),
    );
    const [a, b, c] = await this.db.$transaction([
      this.db.radarItemDay.deleteMany({ where: { day: { lt: before } } }),
      this.db.radarQueryDay.deleteMany({ where: { day: { lt: before } } }),
      this.db.radarClick.deleteMany({ where: { day: { lt: before } } }),
    ]);
    return a.count + b.count + c.count;
  }
}
