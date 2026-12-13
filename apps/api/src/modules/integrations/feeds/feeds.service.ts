import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  FEED_MAX_ITEMS,
  type FeedCategoryView,
  type FeedRunView,
  type FeedView,
  type PutFeedBody,
  type putFeedCategoryMapsBody,
} from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import { t } from '@stylist/i18n';
import type { z } from 'zod';
import { suggestCategory } from '../../../common/category-suggest';
import { DomainError } from '../../../common/domain-error';
import {
  SafeFetchError,
  type SafeResponse,
  checkUrl,
  safeFetch,
} from '../../../common/safe-fetch';
import { ENV, type Env } from '../../../config/env';
import { PrismaService } from '../../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../../infra/redis.service';
import { CategoriesService, ExternalProductsService } from '../../catalog';
import { EXTERNAL_IMAGE_MAX_BYTES, ExternalMediaService } from '../../media';
import { NotificationsService } from '../../notifications';
import { WooConnectionService } from '../woocommerce';
import { type FeedCurrency, MAX_IMAGES, type MappedFeedProduct, mapFeed } from './feed-mapper';
import { FeedParseError, detectFormat, parseFeed } from './feed-parser';

/** A run holds this lock; a second request while it runs gets the running run back. */
const LOCK_SECONDS = 60 * 60;
/** After this many failed runs in a row the feed is ERROR and the owners are told. */
const FAILURES_TO_ERROR = 3;

type FeedRow = Prisma.FeedSourceGetPayload<object>;

export type FeedCounts = Record<
  | 'items'
  | 'products'
  | 'created'
  | 'updated'
  | 'unchanged'
  | 'unmapped'
  | 'invalid'
  | 'failed'
  | 'archived'
  | 'activated'
  | 'droppedVariants'
  | 'droppedAttributes'
  | 'imagesImported'
  | 'imagesFailed',
  number
>;

const emptyCounts = (): FeedCounts => ({
  items: 0,
  products: 0,
  created: 0,
  updated: 0,
  unchanged: 0,
  unmapped: 0,
  invalid: 0,
  failed: 0,
  archived: 0,
  activated: 0,
  droppedVariants: 0,
  droppedAttributes: 0,
  imagesImported: 0,
  imagesFailed: 0,
});

function runView(r: Prisma.FeedRunGetPayload<object>): FeedRunView {
  return {
    id: r.id,
    status: r.status as FeedRunView['status'],
    counts: (r.counts ?? {}) as Record<string, number>,
    error: r.error,
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
  };
}

/** A stable code for a failed run (never a URL or an address). */
export function feedErrorCode(err: unknown): string {
  if (err instanceof DomainError) return err.code;
  if (err instanceof FeedParseError) return err.code;
  if (err instanceof SafeFetchError) {
    if (err.code === 'TOO_LARGE') return 'FEED_TOO_LARGE';
    if (err.code === 'URL_INVALID' || err.code === 'ADDRESS_BLOCKED') return 'FEED_URL_INVALID';
    return 'FEED_FETCH_FAILED';
  }
  return 'FEED_FETCH_FAILED';
}

/**
 * The shop's inbound product feed (M2.7, ADR 0026): fetched on a schedule or on demand, parsed
 * (Google Merchant fields), mapped through the seller's category maps and written through the
 * catalog's external-product path with `source=FEED`. A product missing from a complete, successful
 * run is archived; a product not ready yet (images processing) is activated when it is.
 */
/**
 * A feed read from a file instead of its URL (operator CLI `feeds:import-file`): for a seller
 * whose site cannot publish a feed; the run is the same as a fetched one.
 */
export interface FeedFile {
  body: Buffer;
  contentType?: string;
}

@Injectable()
export class FeedsService {
  private readonly logger = new Logger('Feeds');
  private readonly running = new Set<Promise<void>>();

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(ExternalProductsService) private readonly products: ExternalProductsService,
    @Inject(ExternalMediaService) private readonly media: ExternalMediaService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(WooConnectionService) private readonly woo: WooConnectionService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  private get allowPrivate(): boolean {
    return this.env.INTEGRATIONS_ALLOW_PRIVATE;
  }

  private async row(shopId: string): Promise<FeedRow | null> {
    return this.prisma.forShop(shopId, (tx) => tx.feedSource.findFirst({ where: { shopId } }));
  }

  async view(shopId: string): Promise<FeedView | null> {
    const feed = await this.row(shopId);
    if (!feed) return null;
    const [lastRun, maps] = await this.prisma.forShop(shopId, async (tx) => [
      await tx.feedRun.findFirst({
        where: { shopId, feedId: feed.id, status: { in: ['OK', 'FAILED', 'RUNNING'] } },
        orderBy: { startedAt: 'desc' },
      }),
      await tx.feedCategoryMap.findMany({ where: { shopId, feedId: feed.id } }),
    ]);
    const seen = (lastRun?.categories ?? {}) as Record<string, number>;
    const mapped = new Map(maps.map((m) => [m.feedCategory, m.categoryId]));
    const all = await this.categories.all();
    const names = [...new Set([...Object.keys(seen), ...mapped.keys()])].sort();
    const categories: FeedCategoryView[] = names.map((feedCategory) => ({
      feedCategory,
      items: seen[feedCategory] ?? 0,
      categoryId: mapped.get(feedCategory) ?? null,
      suggestedCategoryId: mapped.has(feedCategory)
        ? null
        : suggestCategory(feedCategory.split('>').pop() ?? feedCategory, all),
    }));
    return {
      id: feed.id,
      url: feed.url,
      format: feed.format as FeedView['format'],
      currency: feed.currency as FeedView['currency'],
      intervalHours: feed.intervalHours,
      status: feed.status as FeedView['status'],
      lastFetchAt: feed.lastFetchAt?.toISOString() ?? null,
      nextFetchAt: feed.nextFetchAt.toISOString(),
      lastError: feed.lastError,
      consecutiveFailures: feed.consecutiveFailures,
      lastRun: lastRun ? runView(lastRun) : null,
      categories,
    };
  }

  private async assertNoWoo(shopId: string): Promise<void> {
    const woo = await this.woo.view(shopId);
    if (woo.connected && woo.status !== 'DISCONNECTED') throw new DomainError('FEED_WOO_CONNECTED');
  }

  /** `status` PAUSED: a feed run only from files (operator CLI); its URL is never fetched. */
  async put(
    shopId: string,
    body: PutFeedBody,
    status: 'ACTIVE' | 'PAUSED' = 'ACTIVE',
  ): Promise<FeedView> {
    await this.assertNoWoo(shopId);
    try {
      checkUrl(body.url, { allowPrivate: this.allowPrivate });
    } catch {
      throw new DomainError('FEED_URL_INVALID');
    }
    await this.prisma.forShop(shopId, async (tx) => {
      const current = await tx.feedSource.findFirst({ where: { shopId } });
      const data = {
        url: body.url,
        format: body.format,
        currency: body.currency,
        intervalHours: body.intervalHours,
        status,
        nextFetchAt: new Date(),
        // A new address is a new feed: its cache headers do not apply.
        ...(current && current.url !== body.url ? { etag: null, lastModified: null } : {}),
      };
      if (current) await tx.feedSource.update({ where: { id: current.id, shopId }, data });
      else await tx.feedSource.create({ data: { shopId, ...data } });
    });
    return this.mustView(shopId);
  }

  async setStatus(shopId: string, status: 'ACTIVE' | 'PAUSED'): Promise<FeedView> {
    const feed = await this.mustRow(shopId);
    await this.prisma.forShop(shopId, (tx) =>
      tx.feedSource.update({
        where: { id: feed.id, shopId },
        data: { status, ...(status === 'ACTIVE' ? { nextFetchAt: new Date() } : {}) },
      }),
    );
    return this.mustView(shopId);
  }

  /** Removes the feed; its products stay as they are (the seller archives them if needed). */
  async remove(shopId: string): Promise<void> {
    const feed = await this.mustRow(shopId);
    await this.prisma.forShop(shopId, (tx) =>
      tx.feedSource.delete({ where: { id: feed.id, shopId } }),
    );
  }

  async runs(shopId: string): Promise<FeedRunView[]> {
    const feed = await this.mustRow(shopId);
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.feedRun.findMany({
        where: { shopId, feedId: feed.id },
        orderBy: { startedAt: 'desc' },
        take: 20,
      }),
    );
    return rows.map(runView);
  }

  async putCategoryMaps(
    shopId: string,
    body: z.output<typeof putFeedCategoryMapsBody>,
  ): Promise<FeedView> {
    const feed = await this.mustRow(shopId);
    for (const m of body.maps) {
      if (m.categoryId === null) continue;
      const c = await this.categories.find(m.categoryId);
      if (!c?.isLeaf) throw new DomainError('VALIDATION_FAILED', { fields: ['categoryId'] });
    }
    await this.prisma.forShop(shopId, async (tx) => {
      for (const m of body.maps) {
        const where = { shopId, feedId: feed.id, feedCategory: m.feedCategory };
        if (m.categoryId === null) {
          await tx.feedCategoryMap.deleteMany({ where });
          continue;
        }
        const cur = await tx.feedCategoryMap.findFirst({ where });
        if (cur) {
          await tx.feedCategoryMap.update({
            where: { id: cur.id, shopId },
            data: { categoryId: m.categoryId },
          });
        } else {
          await tx.feedCategoryMap.create({ data: { ...where, categoryId: m.categoryId } });
        }
      }
      // New maps apply at the next run: re-read everything (cache headers would skip it).
      await tx.feedSource.update({
        where: { id: feed.id, shopId },
        data: { etag: null, lastModified: null, nextFetchAt: new Date() },
      });
    });
    return this.mustView(shopId);
  }

  private async mustRow(shopId: string): Promise<FeedRow> {
    const feed = await this.row(shopId);
    if (!feed) throw new DomainError('FEED_NOT_FOUND');
    return feed;
  }

  private async mustView(shopId: string): Promise<FeedView> {
    const v = await this.view(shopId);
    if (!v) throw new DomainError('FEED_NOT_FOUND');
    return v;
  }

  /**
   * Starts a run in the background and returns it. `force` (the panel's button) ignores the
   * cache headers and reads the whole feed again.
   */
  async start(
    shopId: string,
    opts: { force: boolean; file?: FeedFile },
  ): Promise<FeedRunView> {
    const feed = await this.mustRow(shopId);
    const lock = `feed:run:${feed.id}`;
    if ((await this.redis.set(lock, '1', 'EX', LOCK_SECONDS, 'NX')) === null) {
      const current = await this.prisma.forShop(shopId, (tx) =>
        tx.feedRun.findFirst({
          where: { shopId, feedId: feed.id, status: 'RUNNING' },
          orderBy: { startedAt: 'desc' },
        }),
      );
      if (current) return runView(current);
      throw new DomainError('FEED_RUNNING');
    }
    const run = await this.prisma.forShop(shopId, (tx) =>
      tx.feedRun.create({
        data: { shopId, feedId: feed.id, status: 'RUNNING', counts: emptyCounts() },
      }),
    );
    const task = this.execute(feed, run.id, opts.force, opts.file).finally(async () => {
      await this.redis.del(lock);
      this.running.delete(task);
    });
    this.running.add(task);
    return runView(run);
  }

  /** Waits for background runs (tests and shutdown). */
  async idle(): Promise<void> {
    while (this.running.size > 0) await Promise.allSettled([...this.running]);
  }

  /** The run's result as stored (the operator CLI waits for a file run with `idle()`). */
  async run(shopId: string, runId: string): Promise<FeedRunView> {
    const row = await this.prisma.forShop(shopId, (tx) =>
      tx.feedRun.findFirst({ where: { id: runId, shopId } }),
    );
    if (!row) throw new DomainError('FEED_NOT_FOUND');
    return runView(row);
  }

  private async execute(
    feed: FeedRow,
    runId: string,
    force: boolean,
    file?: FeedFile,
  ): Promise<void> {
    const { shopId } = feed;
    const counts = emptyCounts();
    const seenCategories: Record<string, number> = {};
    try {
      await this.assertNoWoo(shopId);
      const res = file
        ? { status: 200, body: file.body, headers: { 'content-type': file.contentType } }
        : await this.fetchFeed(feed, force);
      if (res.status === 304) {
        counts.activated = await this.products.activateReady(shopId, 'FEED');
        await this.finish(feed, runId, 'NOT_MODIFIED', counts, null, {});
        return;
      }
      if (res.status < 200 || res.status >= 300) throw new DomainError('FEED_FETCH_FAILED');
      const format = detectFormat(
        res.body,
        feed.format as 'AUTO' | 'XML' | 'JSON' | 'CSV',
        res.headers['content-type'],
      );
      const parsed = parseFeed(res.body, format);
      if (parsed.items.length > FEED_MAX_ITEMS) throw new DomainError('FEED_TOO_LARGE');
      counts.items = parsed.items.length;
      counts.invalid += parsed.invalid;
      const mapped = mapFeed(parsed.items, feed.currency as FeedCurrency, counts);
      counts.products = mapped.length;
      // An empty reading is a broken feed, never «every product was removed»: nothing is archived.
      if (mapped.length === 0) throw new DomainError('FEED_EMPTY');
      const maps = await this.categoryMaps(shopId, feed.id);
      const seen = new Set<string>();
      for (const m of mapped) {
        seen.add(m.product.externalId);
        const name = m.feedCategory;
        seenCategories[name] = (seenCategories[name] ?? 0) + 1;
        try {
          const outcome = await this.importOne(shopId, m, maps.get(name) ?? null, counts);
          counts[outcome]++;
        } catch (err) {
          counts.failed++;
          this.logger.warn(
            { shopId, externalId: m.product.externalId, code: feedErrorCode(err) },
            'feed product import failed',
          );
        }
        await this.saveCounts(shopId, runId, counts);
      }
      // Only a complete, successful reading may archive what is missing from it.
      counts.archived = await this.products.archiveMissing(shopId, seen, 'FEED');
      counts.activated = await this.products.activateReady(shopId, 'FEED');
      await this.finish(feed, runId, 'OK', counts, null, seenCategories, {
        etag: res.headers.etag ?? null,
        lastModified: res.headers['last-modified'] ?? null,
      });
    } catch (err) {
      const code = feedErrorCode(err);
      this.logger.warn({ shopId, runId, code }, 'feed run failed');
      await this.finish(feed, runId, 'FAILED', counts, code, seenCategories);
    }
  }

  private fetchFeed(feed: FeedRow, force: boolean): Promise<SafeResponse> {
    return safeFetch(feed.url, {
      allowPrivate: this.allowPrivate,
      timeoutMs: this.env.FEED_HTTP_TIMEOUT_MS,
      maxBytes: this.env.FEED_MAX_BYTES,
      headers: {
        accept: 'application/xml, application/json, text/csv, */*',
        ...(!force && feed.etag ? { 'if-none-match': feed.etag } : {}),
        ...(!force && feed.lastModified ? { 'if-modified-since': feed.lastModified } : {}),
      },
    });
  }

  private async importOne(
    shopId: string,
    m: MappedFeedProduct,
    categoryId: string | null,
    counts: FeedCounts,
  ): Promise<'created' | 'updated' | 'unchanged' | 'unmapped'> {
    if (!categoryId) return 'unmapped';
    const res = await this.products.upsert(
      shopId,
      { ...m.product, categoryId },
      { skipStale: true, source: 'FEED', hash: m.hash },
    );
    if (res.stale) return 'unchanged';
    await this.importImages(shopId, res.productId, m, counts);
    return res.created ? 'created' : 'updated';
  }

  /** New images of the product (by the hash of their URL), downloaded outside any transaction. */
  private async importImages(
    shopId: string,
    productId: string,
    m: MappedFeedProduct,
    counts: FeedCounts,
  ): Promise<void> {
    const { known, existing } = await this.prisma.forShop(shopId, async (tx) => ({
      known: await this.media.byExternalId(tx, shopId, productId),
      existing: await this.media.count(tx, shopId, productId),
    }));
    const fresh = m.images
      .filter((img) => !known.has(img.externalId))
      .slice(0, Math.max(0, MAX_IMAGES - existing));
    let position = existing;
    for (const img of fresh) {
      let data: Buffer | null = null;
      try {
        const res = await safeFetch(img.url, {
          allowPrivate: this.allowPrivate,
          timeoutMs: this.env.FEED_HTTP_TIMEOUT_MS,
          maxBytes: EXTERNAL_IMAGE_MAX_BYTES,
        });
        if (res.status === 200) data = res.body;
      } catch {
        data = null;
      }
      const id = data
        ? await this.prisma.forShop(shopId, (tx) =>
            this.media.importImage(tx, shopId, {
              productId,
              externalId: img.externalId,
              data,
              position,
              colorName: img.colorName,
              userId: null,
            }),
          )
        : null;
      if (id) {
        counts.imagesImported++;
        position++;
      } else {
        counts.imagesFailed++;
      }
    }
  }

  private async categoryMaps(shopId: string, feedId: string): Promise<Map<string, string>> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.feedCategoryMap.findMany({ where: { shopId, feedId } }),
    );
    return new Map(rows.map((r) => [r.feedCategory, r.categoryId]));
  }

  private async saveCounts(shopId: string, runId: string, counts: FeedCounts): Promise<void> {
    await this.prisma.forShop(shopId, (tx) =>
      tx.feedRun.update({ where: { id: runId, shopId }, data: { counts } }),
    );
  }

  private async finish(
    feed: FeedRow,
    runId: string,
    status: 'OK' | 'NOT_MODIFIED' | 'FAILED',
    counts: FeedCounts,
    error: string | null,
    categories: Record<string, number>,
    cache?: { etag: string | null; lastModified: string | null },
  ): Promise<void> {
    const { shopId } = feed;
    const now = new Date();
    const failures = status === 'FAILED' ? feed.consecutiveFailures + 1 : 0;
    const toError = status === 'FAILED' && failures >= FAILURES_TO_ERROR && feed.status !== 'ERROR';
    await this.prisma.forShop(shopId, async (tx) => {
      await tx.feedRun.update({
        where: { id: runId, shopId },
        data: {
          status,
          counts,
          error,
          finishedAt: now,
          ...(status === 'OK' ? { categories } : {}),
        },
      });
      const current = await tx.feedSource.findFirst({ where: { id: feed.id, shopId } });
      if (!current) return; // removed while running
      await tx.feedSource.update({
        where: { id: feed.id, shopId },
        data: {
          lastFetchAt: now,
          nextFetchAt: new Date(now.getTime() + current.intervalHours * 3_600_000),
          lastError: error,
          consecutiveFailures: failures,
          ...(cache ? cache : {}),
          ...(status !== 'FAILED' && current.status === 'ERROR' ? { status: 'ACTIVE' } : {}),
          ...(toError && current.status === 'ACTIVE' ? { status: 'ERROR' } : {}),
        },
      });
    });
    if (toError) {
      await this.notifications.notifyShop(shopId, {
        kind: 'FEED_FAILED',
        titleFa: t('notifications.feedFailed'),
        bodyFa: '',
        link: '/dashboard/integrations',
      });
    }
  }

  /** Scheduler: feeds whose time has come (any shop), and recent feeds' products to activate. */
  async runDue(now: Date = new Date()): Promise<number> {
    const db = this.prisma.unscoped('the feed scheduler reads due feeds of every shop');
    const due = await db.feedSource.findMany({
      where: { status: { in: ['ACTIVE', 'ERROR'] }, nextFetchAt: { lte: now } },
      select: { shopId: true },
      take: 50,
      orderBy: { nextFetchAt: 'asc' },
    });
    let started = 0;
    for (const f of due) {
      try {
        await this.start(f.shopId, { force: false });
        started++;
      } catch (err) {
        this.logger.warn({ shopId: f.shopId, code: feedErrorCode(err) }, 'feed run not started');
      }
    }
    const recent = await db.feedSource.findMany({
      where: { lastFetchAt: { gte: new Date(now.getTime() - 2 * 3_600_000) } },
      select: { shopId: true },
      take: 200,
    });
    for (const f of recent) {
      await this.products.activateReady(f.shopId, 'FEED').catch(() => 0);
    }
    return started;
  }
}
