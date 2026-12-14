import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type {
  RadarAnswer,
  RadarPublicItem,
  RadarRefreshResponse,
  RadarRun,
  RadarSource,
  RadarSourceBody,
  RadarSourcePatch,
  RadarSources,
  RadarStatus,
} from '@stylist/contracts';
import type { Prisma, RadarSource as SourceRow } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { AuditService } from '../audit';
import { CategoriesService } from '../catalog';
import type { PrivateStorage, PublicStorage } from '../media';
import { type SearchDoc, SearchIndexer } from '../search';
import { type AdminRequestMeta, auditRequest } from '../credits';
import { type StoredItem, answer } from './answer';
import { type CrawlResult, crawl } from './crawler';
import { PoliteClient, RADAR_TRANSPORT, type RadarTransport, siteHosts } from './polite-client';
import { fetchImage } from './images';
import {
  type CategoryNode,
  goPath,
  radarImageId,
  radarItemId,
  radarRawKey,
  thumbImage,
  toExternalDoc,
  withReferral,
} from './public';
import { toItem } from './understand';

const HOUR_MS = 3_600_000;
/** A run that never finished (the process stopped) is closed after this long. */
const STALE_RUN_MS = 3 * HOUR_MS;
/** Per-shop lock: one refresh of a site at a time, across API instances. */
const LOCK_SECONDS = 3 * 3600;
/** ADR 0057: a shop is read again this long before its items expire. */
const REFRESH_LEAD_MS = HOUR_MS;
/** A failed shop is tried again after an hour, not after the whole TTL. */
const RETRY_FAILED_MS = HOUR_MS;
const RUNS_SHOWN = 20;

const lockKey = (id: string) => `radar:run:${id}`;
/** ADR 0051: a photo seen in no run for this long is deleted with its files. */
const IMAGE_KEEP_MS = 7 * 24 * HOUR_MS;
/** Redis: newest `readyAt` already in the search documents. */
const THUMBS_PUBLISHED_KEY = 'radar:thumbs:published';

/** Private bucket of the raw photos and public bucket of the thumbnails (ADR 0051). */
export const RADAR_RAW_STORAGE = Symbol('RADAR_RAW_STORAGE');
export const RADAR_PUBLIC_STORAGE = Symbol('RADAR_PUBLIC_STORAGE');

/** Nested quantifiers («(a+)+», «(.*)*»): catastrophic backtracking on a long URL. */
const NESTED_QUANTIFIER = /\([^)]*[+*][^)]*\)\s*[+*{]/;

function checkPattern(pattern: string | null | undefined): void {
  if (pattern === null || pattern === undefined) return;
  try {
    new RegExp(pattern);
  } catch {
    throw new DomainError('RADAR_PATTERN_INVALID');
  }
  if (NESTED_QUANTIFIER.test(pattern)) throw new DomainError('RADAR_PATTERN_INVALID');
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

/**
 * Market radar (ADR 0047): public product data of other apparel shops, read politely and kept
 * `RADAR_TTL_HOURS`, answered over by rules only. ADR 0050: priced items also appear in the public
 * text search as EXTERNAL results that link (counted) to the shop's own page; never in the
 * catalog, the stylist, photo search or any platform API.
 */
@Injectable()
export class RadarService implements OnModuleInit {
  private readonly logger = new Logger('Radar');
  /** Runs started by this process, so shutdown can stop them between two requests. */
  private readonly running = new Set<Promise<void>>();
  private stopping = false;
  /** Waiting runs (beyond RADAR_CONCURRENCY) of this process. */
  private readonly queue: { id: string; job: () => Promise<void> }[] = [];
  private active = 0;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(RADAR_TRANSPORT) private readonly transport: RadarTransport,
    @Inject(SearchIndexer) private readonly indexer: SearchIndexer,
    @Inject(RADAR_RAW_STORAGE) private readonly raw: PrivateStorage,
    @Inject(RADAR_PUBLIC_STORAGE) private readonly pub: PublicStorage,
  ) {}

  onModuleInit(): void {
    this.indexer.setExternalSource(() => this.externalDocs());
  }

  private async categoryMap(): Promise<Map<string, CategoryNode>> {
    return new Map((await this.categories.all()).map((c) => [c.id, c]));
  }

  /** ADR 0051: ready thumbnails of these photo URLs, by URL. */
  private async thumbs(
    urls: (string | null)[],
  ): Promise<Map<string, { image: SearchDoc['image'] }>> {
    const byId = new Map<string, string>();
    for (const u of urls) if (u) byId.set(radarImageId(u), u);
    if (byId.size === 0) return new Map();
    const rows = await this.db.radarImage.findMany({
      where: { id: { in: [...byId.keys()] }, status: 'READY' },
      select: { id: true, thumbKey: true, width: true, height: true },
    });
    const out = new Map<string, { image: SearchDoc['image'] }>();
    for (const r of rows) {
      const url = byId.get(r.id);
      if (!url || !r.thumbKey || !r.width || !r.height) continue;
      out.set(url, {
        image: thumbImage(
          { id: r.id, thumbKey: r.thumbKey, width: r.width, height: r.height },
          this.env.PUBLIC_MEDIA_BASE_URL,
        ),
      });
    }
    return out;
  }

  /** The search documents of one shop's fresh items (ADR 0050), with their photos (ADR 0051). */
  private async docsOf(
    s: { id: string; name: string; domain: string },
    cats: Map<string, CategoryNode>,
    now: Date,
  ): Promise<SearchDoc[]> {
    const items = await this.db.radarItem.findMany({
      where: { sourceId: s.id, expiresAt: { gt: now } },
    });
    const thumbs = await this.thumbs(items.map((i) => i.imageUrl));
    return items.flatMap(
      (i) =>
        toExternalDoc(i, s, cats, now, i.imageUrl ? (thumbs.get(i.imageUrl) ?? null) : null) ?? [],
    );
  }

  /** ADR 0050: the search documents of every enabled shop's fresh items, by shop. */
  async externalDocs(now = new Date()): Promise<Map<string, SearchDoc[]>> {
    const [sources, cats] = await Promise.all([
      this.db.radarSource.findMany({ where: { enabled: true } }),
      this.categoryMap(),
    ]);
    const out = new Map<string, SearchDoc[]>();
    for (const s of sources) out.set(s.id, await this.docsOf(s, cats, now));
    return out;
  }

  /** ADR 0050: the shop's search documents become its current items (none when disabled). */
  async publish(sourceId: string): Promise<number> {
    const s = await this.db.radarSource.findUnique({ where: { id: sourceId } });
    let docs: SearchDoc[] = [];
    if (s?.enabled) docs = await this.docsOf(s, await this.categoryMap(), new Date());
    try {
      return await this.indexer.replaceExternal(sourceId, docs);
    } catch (err) {
      // The search index is not the source of truth: the next run or a reindex writes it again.
      this.logger.warn({ sourceId, err: String(err) }, 'radar items not written to search');
      return 0;
    }
  }

  /**
   * ADR 0050: the shop's page for `/v1/public/go/:id`, with our referral tag; null when unknown.
   * A visit is counted per shop and day only (no IP, session or user); a bot is not counted.
   */
  /**
   * ADR 0057: one item of a brand that is not on the platform, for its page on the public site.
   * Only what the public search shows: an enabled shop, a price, not out of stock, not expired
   * (a price older than the TTL is never shown as current). Otherwise RADAR_ITEM_NOT_FOUND.
   */
  async publicItem(itemId: string, now = new Date()): Promise<RadarPublicItem> {
    const item = await this.db.radarItem.findUnique({
      where: { id: itemId },
      include: { source: { select: { name: true, domain: true, enabled: true } } },
    });
    if (
      !item?.source.enabled ||
      item.expiresAt <= now ||
      item.priceRial === null ||
      item.priceRial <= 0n ||
      item.inStock === false
    ) {
      throw new DomainError('RADAR_ITEM_NOT_FOUND');
    }
    const cats = await this.categoryMap();
    const path: { id: string; nameFa: string }[] = [];
    for (let c = item.category ? cats.get(item.category) : undefined; c; ) {
      path.unshift({ id: c.id, nameFa: c.nameFa });
      c = c.parentId ? cats.get(c.parentId) : undefined;
    }
    const thumb = item.imageUrl ? (await this.thumbs([item.imageUrl])).get(item.imageUrl) : null;
    const regular =
      item.regularRial !== null && item.regularRial > item.priceRial ? item.regularRial : null;
    return {
      id: item.id,
      title: item.title,
      brand: { name: item.source.name, domain: item.source.domain },
      priceRial: item.priceRial.toString(),
      regularRial: regular?.toString() ?? null,
      colors: item.colors,
      sizes: item.sizes,
      inStock: item.inStock,
      gender: item.gender,
      categories: path,
      // thumbImage builds exactly a public image; SearchDoc only types it loosely.
      image: (thumb?.image ?? null) as RadarPublicItem['image'],
      priceAt: item.fetchedAt.toISOString(),
      expiresAt: item.expiresAt.toISOString(),
      goUrl: goPath(item.id),
    };
  }

  /**
   * ADR 0058: the current price of radar items the stylist put in an outfit, read again before it
   * is shown. Only items the public site would show (enabled shop, priced, not out of stock, not
   * expired) are in the map; a missing one makes the outfit invalid.
   */
  async currentPrices(itemIds: readonly string[], now = new Date()): Promise<Map<string, bigint>> {
    if (itemIds.length === 0) return new Map();
    const rows = await this.db.radarItem.findMany({
      where: {
        id: { in: [...itemIds] },
        expiresAt: { gt: now },
        priceRial: { gt: 0n },
        NOT: { inStock: false },
        source: { enabled: true },
      },
      select: { id: true, priceRial: true },
    });
    return new Map(rows.flatMap((r) => (r.priceRial === null ? [] : [[r.id, r.priceRial]])));
  }

  async outbound(itemId: string, bot: boolean, now = new Date()): Promise<string | null> {
    const item = await this.db.radarItem.findUnique({
      where: { id: itemId },
      select: { sourceId: true, url: true },
    });
    if (!item) return null;
    const target = withReferral(item.url);
    if (target && !bot) {
      const day = now.toISOString().slice(0, 10);
      await this.db.$executeRaw`
        INSERT INTO radar_clicks ("sourceId", day, clicks) VALUES (${item.sourceId}, ${day}::date, 1)
        ON CONFLICT ("sourceId", day) DO UPDATE SET clicks = radar_clicks.clicks + 1`;
    }
    return target;
  }

  private get db() {
    // Platform tables without shopId (not tenant data): the guarded client accepts them.
    return this.prisma.client;
  }

  private get ttlMs(): number {
    return this.env.RADAR_TTL_HOURS * HOUR_MS;
  }

  private view(s: SourceRow, liveItems: number, clicks30d = 0): RadarSource {
    return {
      id: s.id,
      name: s.name,
      domain: s.domain,
      baseUrl: s.baseUrl,
      method: s.method as RadarSource['method'],
      sitemapUrl: s.sitemapUrl,
      productPattern: s.productPattern,
      priceUnit: s.priceUnit as RadarSource['priceUnit'],
      noPrice: s.noPrice,
      defaultGender: s.defaultGender,
      enabled: s.enabled,
      note: s.note,
      maxItems: s.maxItems,
      lastRunAt: iso(s.lastRunAt),
      lastOkAt: iso(s.lastOkAt),
      lastStatus: (s.lastStatus as RadarStatus | null) ?? null,
      lastError: s.lastError,
      lastItemCount: s.lastItemCount,
      liveItems,
      clicks30d,
    };
  }

  private async liveCounts(): Promise<Map<string, number>> {
    const rows = await this.db.radarItem.groupBy({
      by: ['sourceId'],
      where: { expiresAt: { gt: new Date() } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.sourceId, r._count._all]));
  }

  /** ADR 0050: visits sent from the public search to each shop in the last 30 days. */
  private async clickCounts(now = new Date()): Promise<Map<string, number>> {
    const rows = await this.db.radarClick.groupBy({
      by: ['sourceId'],
      where: { day: { gte: new Date(now.getTime() - 30 * 24 * HOUR_MS) } },
      _sum: { clicks: true },
    });
    return new Map(rows.map((r) => [r.sourceId, r._sum.clicks ?? 0]));
  }

  async sources(): Promise<RadarSources> {
    const [rows, live, clicks] = await Promise.all([
      this.db.radarSource.findMany({ orderBy: [{ enabled: 'desc' }, { name: 'asc' }] }),
      this.liveCounts(),
      this.clickCounts(),
    ]);
    return {
      ttlHours: this.env.RADAR_TTL_HOURS,
      sources: rows.map((s) => this.view(s, live.get(s.id) ?? 0, clicks.get(s.id) ?? 0)),
    };
  }

  async runs(sourceId: string): Promise<{ runs: RadarRun[] }> {
    await this.source(sourceId);
    const rows = await this.db.radarRun.findMany({
      where: { sourceId },
      orderBy: { startedAt: 'desc' },
      take: RUNS_SHOWN,
    });
    return {
      runs: rows.map((r) => ({
        id: r.id,
        trigger: r.trigger as RadarRun['trigger'],
        status: r.status as RadarStatus,
        errorCode: r.errorCode,
        pagesFetched: r.pagesFetched,
        itemCount: r.itemCount,
        skippedByRobots: r.skippedByRobots,
        failedPages: r.failedPages,
        startedAt: r.startedAt.toISOString(),
        finishedAt: iso(r.finishedAt),
      })),
    };
  }

  private async source(id: string): Promise<SourceRow> {
    const s = await this.db.radarSource.findUnique({ where: { id } });
    if (!s) throw new DomainError('RADAR_SOURCE_NOT_FOUND');
    return s;
  }

  async create(body: RadarSourceBody, actor: string, meta: AdminRequestMeta): Promise<RadarSource> {
    checkPattern(body.productPattern);
    const domain = body.domain.replace(/^www\./, '');
    if (!siteHosts(domain).has(new URL(body.baseUrl).hostname)) {
      throw new DomainError('VALIDATION_FAILED', { fields: ['baseUrl'] });
    }
    if (await this.db.radarSource.findUnique({ where: { domain } })) {
      throw new DomainError('RADAR_SOURCE_TAKEN');
    }
    const created = await this.db.radarSource.create({ data: { ...body, domain } });
    await this.audit.record({
      actorUserId: actor,
      shopId: null,
      action: 'RADAR_SOURCE_CHANGED',
      targetType: 'RadarSource',
      targetId: created.id,
      meta: { ...auditRequest(meta), created: true, domain, enabled: created.enabled },
    });
    return this.view(created, 0);
  }

  async update(
    id: string,
    patch: RadarSourcePatch,
    actor: string,
    meta: AdminRequestMeta,
  ): Promise<RadarSource> {
    const before = await this.source(id);
    checkPattern(patch.productPattern);
    if (patch.baseUrl && !siteHosts(before.domain).has(new URL(patch.baseUrl).hostname)) {
      throw new DomainError('VALIDATION_FAILED', { fields: ['baseUrl'] });
    }
    const updated = await this.db.radarSource.update({ where: { id }, data: patch });
    const changed = Object.keys(patch).filter(
      (k) =>
        JSON.stringify(before[k as keyof SourceRow]) !==
        JSON.stringify(updated[k as keyof SourceRow]),
    );
    await this.audit.record({
      actorUserId: actor,
      shopId: null,
      action: 'RADAR_SOURCE_CHANGED',
      targetType: 'RadarSource',
      targetId: id,
      meta: { ...auditRequest(meta), changed, enabled: updated.enabled },
    });
    // ADR 0050: a disabled shop leaves the public search at once; a renamed one shows the new name.
    await this.publish(id);
    const [live, clicks] = await Promise.all([this.liveCounts(), this.clickCounts()]);
    return this.view(updated, live.get(id) ?? 0, clicks.get(id) ?? 0);
  }

  /** «به‌روزرسانی» (SUPER_ADMIN): every enabled shop, or one; the runs go on in the background. */
  async refresh(
    sourceId: string | undefined,
    actor: string,
    meta: AdminRequestMeta,
  ): Promise<RadarRefreshResponse> {
    let targets: SourceRow[];
    if (sourceId) {
      const s = await this.source(sourceId);
      if (!s.enabled) throw new DomainError('VALIDATION_FAILED', { fields: ['sourceId'] });
      targets = [s];
    } else {
      targets = await this.db.radarSource.findMany({ where: { enabled: true } });
    }
    const started: string[] = [];
    const running: string[] = [];
    for (const s of targets) {
      if (await this.lock(s.id)) {
        started.push(s.id);
        this.launch(s, 'MANUAL', actor);
      } else {
        running.push(s.id);
      }
    }
    await this.audit.record({
      actorUserId: actor,
      shopId: null,
      action: 'RADAR_REFRESH_REQUESTED',
      targetType: 'RadarSource',
      targetId: sourceId ?? 'all',
      meta: { ...auditRequest(meta), started, running },
    });
    return { started, running };
  }

  /**
   * Scheduler tick: shops whose last run is older than the TTL less one hour (ADR 0057: read again
   * before the items expire, so a working shop never drops out of the public search), a failed
   * one after an hour.
   */
  async runDue(now = new Date()): Promise<string[]> {
    await this.closeStaleRuns(now);
    await this.purgeExpired(now);
    await this.purgeImages(now).catch((err: unknown) => {
      this.logger.warn({ err: String(err) }, 'old radar photos not deleted');
    });
    await this.publishNewThumbs().catch((err: unknown) => {
      this.logger.warn({ err: String(err) }, 'radar thumbnails not published');
    });
    const rows = await this.db.radarSource.findMany({ where: { enabled: true } });
    const due = rows.filter((s) => {
      if (!s.lastRunAt) return true;
      const age = now.getTime() - s.lastRunAt.getTime();
      const refresh = Math.max(this.ttlMs - REFRESH_LEAD_MS, this.ttlMs / 2);
      return age >= refresh || (s.lastStatus === 'FAILED' && age >= RETRY_FAILED_MS);
    });
    const started: string[] = [];
    for (const s of due) {
      if (await this.lock(s.id)) {
        started.push(s.id);
        this.launch(s, 'SCHEDULE', null);
      }
    }
    return started;
  }

  /**
   * ADR 0051: each new photo URL of a run is fetched once (`RADAR_IMAGES_PER_RUN` at most, as far
   * apart as the pages) and kept raw in the private bucket for the worker; known ones are marked
   * seen. A failure is recorded and not tried again until the row is dropped (7 days unseen).
   */
  async collectImages(
    sourceId: string,
    items: { imageUrl?: string | null }[],
    sleep: (ms: number) => Promise<void>,
    now = new Date(),
  ): Promise<{ fetched: number; failed: number }> {
    const urls = new Map<string, string>();
    for (const i of items) {
      if (i.imageUrl?.startsWith('https://')) urls.set(radarImageId(i.imageUrl), i.imageUrl);
    }
    const known = await this.db.radarImage.findMany({
      where: { id: { in: [...urls.keys()] } },
      select: { id: true },
    });
    const have = new Set(known.map((k) => k.id));
    if (have.size > 0) {
      await this.db.radarImage.updateMany({
        where: { id: { in: [...have] } },
        data: { lastSeenAt: now },
      });
    }
    let fetched = 0;
    let failed = 0;
    const todo = [...urls].filter(([id]) => !have.has(id)).slice(0, this.env.RADAR_IMAGES_PER_RUN);
    for (const [id, url] of todo) {
      if (this.stopping) break;
      await sleep(this.env.RADAR_DELAY_MS);
      const got = await fetchImage(this.transport, url, this.env.RADAR_HTTP_TIMEOUT_MS);
      if (got.ok) {
        const rawKey = radarRawKey(id);
        await this.raw.put(rawKey, got.body, got.type);
        await this.db.radarImage.upsert({
          where: { id },
          create: { id, sourceId, imageUrl: url, status: 'PENDING', rawKey, lastSeenAt: now },
          update: { lastSeenAt: now },
        });
        fetched++;
      } else {
        await this.db.radarImage.upsert({
          where: { id },
          create: {
            id,
            sourceId,
            imageUrl: url,
            status: 'FAILED',
            errorCode: got.code,
            lastSeenAt: now,
          },
          update: { lastSeenAt: now },
        });
        failed++;
      }
    }
    if (todo.length > 0) this.logger.log({ sourceId, fetched, failed }, 'radar photos fetched');
    return { fetched, failed };
  }

  /** ADR 0051: rewrites the search documents when the worker made new thumbnails. */
  async publishNewThumbs(): Promise<boolean> {
    const newest = await this.db.radarImage.aggregate({
      where: { status: 'READY' },
      _max: { readyAt: true },
    });
    const at = newest._max.readyAt?.toISOString();
    if (!at || at === (await this.redis.get(THUMBS_PUBLISHED_KEY))) return false;
    const sources = await this.db.radarSource.findMany({
      where: { enabled: true },
      select: { id: true },
    });
    for (const s of sources) await this.publish(s.id);
    await this.redis.set(THUMBS_PUBLISHED_KEY, at, 'EX', 30 * 24 * 3600);
    return true;
  }

  /** ADR 0051: photos seen in no run for a week go, with their files. */
  async purgeImages(now = new Date()): Promise<number> {
    const old = await this.db.radarImage.findMany({
      where: { lastSeenAt: { lt: new Date(now.getTime() - IMAGE_KEEP_MS) } },
      select: { id: true },
      take: 500,
    });
    for (const { id } of old) {
      await this.pub.deletePrefix(`radar/${id}/`);
      await this.raw.deletePrefix(radarRawKey(id));
    }
    if (old.length > 0) {
      await this.db.radarImage.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    }
    return old.length;
  }

  async purgeExpired(now = new Date()): Promise<number> {
    const r = await this.db.radarItem.deleteMany({ where: { expiresAt: { lte: now } } });
    await this.indexer.deleteExpiredExternal(now).catch((err: unknown) => {
      this.logger.warn({ err: String(err) }, 'expired radar items not removed from search');
    });
    return r.count;
  }

  private async closeStaleRuns(now: Date): Promise<void> {
    await this.db.radarRun.updateMany({
      where: { status: 'RUNNING', startedAt: { lt: new Date(now.getTime() - STALE_RUN_MS) } },
      data: { status: 'FAILED', errorCode: 'INTERRUPTED', finishedAt: now },
    });
  }

  private async lock(id: string): Promise<boolean> {
    return (await this.redis.set(lockKey(id), '1', 'EX', LOCK_SECONDS, 'NX')) !== null;
  }

  /** Starts a locked run now or when a slot frees up (RADAR_CONCURRENCY per process). */
  private launch(s: SourceRow, trigger: 'SCHEDULE' | 'MANUAL', actor: string | null): void {
    const job = async () => {
      try {
        await this.run(s, trigger, actor);
      } catch (err) {
        this.logger.error({ sourceId: s.id, err: String(err) }, 'radar run failed');
      } finally {
        await this.redis.del(lockKey(s.id)).catch(() => 0);
      }
    };
    this.queue.push({ id: s.id, job });
    this.pump();
  }

  private pump(): void {
    while (this.active < this.env.RADAR_CONCURRENCY && this.queue.length > 0) {
      const next = this.queue.shift();
      if (!next) return;
      this.active++;
      const p = next.job().finally(() => {
        this.active--;
        this.running.delete(p);
        this.pump();
      });
      this.running.add(p);
    }
  }

  /** Waits for the runs this process started (tests, shutdown). */
  async idle(): Promise<void> {
    while (this.running.size > 0 || this.queue.length > 0) {
      await Promise.all([...this.running]);
    }
  }

  async shutdown(): Promise<void> {
    this.stopping = true;
    // Waiting runs never start (their locks are freed); running ones stop before their next
    // request.
    await Promise.all(
      this.queue.splice(0).map((q) => this.redis.del(lockKey(q.id)).catch(() => 0)),
    );
    await Promise.all([...this.running]);
  }

  /** One refresh of one shop; replaces its items only when the run read something. */
  async run(
    s: SourceRow,
    trigger: 'SCHEDULE' | 'MANUAL',
    actor: string | null,
    sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ): Promise<CrawlResult> {
    const startedAt = new Date();
    const runRow = await this.db.radarRun.create({
      data: { sourceId: s.id, trigger, actorUserId: actor, status: 'RUNNING', startedAt },
    });
    await this.db.radarSource.update({
      where: { id: s.id },
      data: { lastStatus: 'RUNNING' },
    });
    const client = new PoliteClient(this.transport, siteHosts(s.domain), {
      delayMs: this.env.RADAR_DELAY_MS,
      timeoutMs: this.env.RADAR_HTTP_TIMEOUT_MS,
      sleep,
      now: () => Date.now(),
    });
    let result: CrawlResult;
    try {
      result = await crawl(
        client,
        {
          baseUrl: s.baseUrl,
          method: s.method as 'SITEMAP_JSONLD' | 'WC_STORE_API',
          sitemapUrl: s.sitemapUrl,
          productPattern: s.productPattern,
          maxItems: s.maxItems,
        },
        () => this.stopping,
      );
    } catch (err) {
      this.logger.error({ sourceId: s.id, err: String(err) }, 'radar crawl threw');
      result = {
        status: 'FAILED',
        errorCode: 'INTERRUPTED',
        products: [],
        skippedByRobots: 0,
        failedPages: 0,
      };
    }
    const categories = await this.categories.all();
    const facts = {
      priceUnit: s.priceUnit as 'RIAL' | 'TOMAN',
      noPrice: s.noPrice,
      defaultGender: s.defaultGender,
    };
    const fetchedAt = new Date();
    const expiresAt = new Date(fetchedAt.getTime() + this.ttlMs);
    const items = new Map<string, Prisma.RadarItemCreateManyInput>();
    for (const raw of result.products) {
      const data = toItem(raw, facts, categories);
      items.set(data.url, {
        ...data,
        id: radarItemId(s.id, data.url),
        sourceId: s.id,
        fetchedAt,
        expiresAt,
      });
    }
    const ok = items.size > 0;
    // ADR 0051: photos not fetched yet, once each, after the pages and as politely; their
    // requests count in the run like the pages.
    const photos = ok
      ? await this.collectImages(s.id, [...items.values()], sleep)
      : { fetched: 0, failed: 0 };
    const requests = client.requests + photos.fetched + photos.failed;
    const finishedAt = new Date();
    await this.db.$transaction(async (tx) => {
      if (ok) {
        await tx.radarItem.deleteMany({ where: { sourceId: s.id } });
        await tx.radarItem.createMany({ data: [...items.values()] });
      }
      await tx.radarRun.update({
        where: { id: runRow.id },
        data: {
          status: result.status,
          errorCode: result.errorCode,
          pagesFetched: requests,
          itemCount: items.size,
          skippedByRobots: result.skippedByRobots,
          failedPages: result.failedPages,
          finishedAt,
        },
      });
      await tx.radarSource.update({
        where: { id: s.id },
        data: {
          lastRunAt: finishedAt,
          ...(ok ? { lastOkAt: finishedAt, lastItemCount: items.size } : {}),
          lastStatus: result.status,
          lastError: result.errorCode,
        },
      });
    });
    await this.audit.record({
      actorUserId: actor,
      shopId: null,
      action: 'RADAR_REFRESHED',
      targetType: 'RadarSource',
      targetId: s.id,
      meta: {
        runId: runRow.id,
        trigger,
        status: result.status,
        errorCode: result.errorCode,
        items: items.size,
        requests,
        photos,
        skippedByRobots: result.skippedByRobots,
      },
    });
    // ADR 0050: the fresh items replace the shop's results in the public search.
    if (ok) await this.publish(s.id);
    this.logger.log(
      { sourceId: s.id, status: result.status, items: items.size, requests },
      'radar run finished',
    );
    return result;
  }

  /** The admin's question over every fresh item (rules only; ADR 0047 §5). */
  async ask(q: string, now = new Date()): Promise<RadarAnswer> {
    const [rows, categories] = await Promise.all([
      this.db.radarItem.findMany({
        where: { expiresAt: { gt: now }, source: { enabled: true } },
        select: {
          id: true,
          sourceId: true,
          url: true,
          title: true,
          titleNorm: true,
          category: true,
          gender: true,
          colors: true,
          sizes: true,
          priceRial: true,
          regularRial: true,
          inStock: true,
          fetchedAt: true,
          source: { select: { name: true } },
        },
      }),
      this.categories.all(),
    ]);
    const items: StoredItem[] = rows.map(({ source, ...r }) => ({ ...r, shopName: source.name }));
    return answer(q, items, categories);
  }
}
