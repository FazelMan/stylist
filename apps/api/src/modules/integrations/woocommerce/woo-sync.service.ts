import { Inject, Injectable, Logger } from '@nestjs/common';
import type { SyncRunView } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { DomainError } from '../../../common/domain-error';
import { PrismaService } from '../../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../../infra/redis.service';
import { AnalyticsService } from '../../analytics';
import { ExternalProductsService } from '../../catalog';
import { ExternalMediaService } from '../../media';
import { NotificationsService } from '../../notifications';
import { type WooClient, WooHttpError } from './woo-client';
import { type WooConn, WooConnectionService, runView } from './woo-connection.service';
import { MAX_IMAGES, mapProduct, mappedCategory } from './woo-mapper';
import type { WooProduct } from './woo-schemas';

/** A full sync holds this lock; a second request while it runs gets the running run back. */
const LOCK_SECONDS = 2 * 60 * 60;
/** A lock not refreshed for this long was left by a dead process (restart, deploy, crash). */
const STALE_LOCK_MS = 60_000;
/** A live run refreshes its lock this often. */
const HEARTBEAT_MS = 20_000;
const SUPPORTED_CURRENCIES = new Set(['IRT', 'IRR']);

export type SyncCounts = Record<
  | 'seen'
  | 'created'
  | 'updated'
  | 'unchanged'
  | 'unmapped'
  | 'skippedInvalid'
  | 'failed'
  | 'archived'
  | 'droppedVariants'
  | 'droppedMeasurements'
  | 'imagesImported'
  | 'imagesFailed',
  number
>;

const emptyCounts = (): SyncCounts => ({
  seen: 0,
  created: 0,
  updated: 0,
  unchanged: 0,
  unmapped: 0,
  skippedInvalid: 0,
  failed: 0,
  archived: 0,
  droppedVariants: 0,
  droppedMeasurements: 0,
  imagesImported: 0,
  imagesFailed: 0,
});

export type ImportOutcome =
  'created' | 'updated' | 'unchanged' | 'unmapped' | 'invalid' | 'archived';

/**
 * WooCommerce → platform (M1.10): a full sync pages through every product, a product sync
 * (webhook) re-reads one. Mapping goes through the seller's category maps (Q196, Q198), prices
 * to rial (rule 4), images through the worker. A product the seller did not map is counted and
 * skipped, never guessed.
 */
@Injectable()
export class WooSyncService {
  private readonly logger = new Logger('WooSync');
  private readonly running = new Set<Promise<void>>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(WooConnectionService) private readonly connections: WooConnectionService,
    @Inject(ExternalProductsService) private readonly products: ExternalProductsService,
    @Inject(ExternalMediaService) private readonly media: ExternalMediaService,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  /**
   * Starts a full sync in the background and returns its run. `force` re-reads products whose
   * date_modified did not change (manual sync); the daily run skips them (Q195).
   */
  async startFull(shopId: string, opts: { force: boolean }): Promise<SyncRunView> {
    const conn = await this.connections.active(shopId);
    const lock = `woo:sync:${conn.id}`;
    const now = Date.now();
    const got = await this.redis.set(lock, String(now), 'EX', LOCK_SECONDS, 'NX');
    if (got === null) {
      const current = await this.prisma.forShop(shopId, (tx) =>
        tx.syncRun.findFirst({
          where: { shopId, connectionId: conn.id, type: 'FULL', status: 'RUNNING' },
          orderBy: { startedAt: 'desc' },
        }),
      );
      // A live run refreshes the lock (HEARTBEAT_MS); one that stopped doing so died with its
      // process, and its run would otherwise stay RUNNING and block syncs until the lock expires.
      const since = Number(await this.redis.get(lock));
      const stale = Number.isFinite(since) && now - since >= STALE_LOCK_MS;
      if (current && !stale) return runView(current);
      // Lock without a RUNNING run: either another call is between taking the lock and creating
      // its run (young lock → refuse, never two runs), or the holder died (old lock → take over).
      if (!stale) throw new DomainError('WOO_SYNC_RUNNING');
      await this.redis.set(lock, String(now), 'EX', LOCK_SECONDS);
    }
    // The lock is ours: a RUNNING run left now belongs to a process that died.
    await this.prisma.forShop(shopId, (tx) =>
      tx.syncRun.updateMany({
        where: { shopId, connectionId: conn.id, type: 'FULL', status: 'RUNNING' },
        data: { status: 'FAILED', error: 'INTERRUPTED', finishedAt: new Date() },
      }),
    );
    const run = await this.prisma.forShop(shopId, (tx) =>
      tx.syncRun.create({
        data: {
          shopId,
          connectionId: conn.id,
          type: 'FULL',
          status: 'RUNNING',
          counts: emptyCounts(),
        },
      }),
    );
    const beat = setInterval(() => {
      void this.redis.set(lock, String(Date.now()), 'EX', LOCK_SECONDS).catch(() => undefined);
    }, HEARTBEAT_MS);
    beat.unref();
    const task = this.runFull(conn, run.id, opts.force).finally(async () => {
      clearInterval(beat);
      await this.redis.del(lock);
      this.running.delete(task);
    });
    this.running.add(task);
    return runView(run);
  }

  /**
   * Closes as INTERRUPTED the RUNNING full runs of the shop whose lock is gone or no longer
   * refreshed: their process died (restart, deploy, crash). Called before the run list is read, so
   * the panel does not show a dead run as running and keep its sync button disabled.
   */
  async closeDead(shopId: string): Promise<void> {
    const running = await this.prisma.forShop(shopId, (tx) =>
      tx.syncRun.findMany({
        where: { shopId, type: 'FULL', status: 'RUNNING' },
        select: { connectionId: true },
        distinct: ['connectionId'],
      }),
    );
    const now = Date.now();
    for (const { connectionId } of running) {
      const raw = await this.redis.get(`woo:sync:${connectionId}`);
      const since = Number(raw);
      if (raw !== null && Number.isFinite(since) && now - since < STALE_LOCK_MS) continue;
      await this.prisma.forShop(shopId, (tx) =>
        tx.syncRun.updateMany({
          where: { shopId, connectionId, type: 'FULL', status: 'RUNNING' },
          data: { status: 'FAILED', error: 'INTERRUPTED', finishedAt: new Date() },
        }),
      );
    }
  }

  /** Waits for background runs (tests and shutdown). */
  async idle(): Promise<void> {
    while (this.running.size > 0) await Promise.allSettled([...this.running]);
  }

  private async runFull(conn: WooConn, runId: string, force: boolean): Promise<void> {
    const { shopId } = conn;
    const counts = emptyCounts();
    try {
      const client = await this.connections.client(conn);
      const currency = await client.currency();
      await this.connections.update(shopId, { currency: currency || null });
      if (!SUPPORTED_CURRENCIES.has(currency)) throw new WooHttpError('CURRENCY_UNSUPPORTED', null);
      const maps = await this.categoryMaps(shopId, conn.id);
      const known = force
        ? new Map<string, Date | null>()
        : await this.products.modifiedAtMap(shopId);
      const seen = new Set<string>();
      for (let page = 1, pages = 1; page <= pages; page++) {
        const res = await client.productsPage(page);
        pages = res.totalPages;
        for (const p of res.items) {
          if (p.status === 'trash') continue;
          seen.add(String(p.id));
          counts.seen++;
          const stored = known.get(String(p.id));
          const modified = p.date_modified_gmt
            ? new Date(`${p.date_modified_gmt.replace(/Z$/, '')}Z`)
            : null;
          if (stored && modified && modified.getTime() <= stored.getTime()) {
            counts.unchanged++;
            continue;
          }
          try {
            const outcome = await this.importProduct(
              conn,
              client,
              p,
              maps,
              currency,
              counts,
              !force,
            );
            counts[outcomeKey(outcome)]++;
          } catch (err) {
            counts.failed++;
            this.logger.warn(
              { shopId, externalId: String(p.id), code: errorCode(err) },
              'woo product import failed',
            );
          }
        }
        await this.saveCounts(shopId, runId, counts);
      }
      // Only a complete listing may archive what is missing from it.
      counts.archived = await this.products.archiveMissing(shopId, seen);
      await this.prisma.forShop(shopId, (tx) =>
        tx.syncRun.update({
          where: { id: runId, shopId },
          data: { status: 'OK', counts, finishedAt: new Date() },
        }),
      );
      await this.connections.update(shopId, {
        lastSyncAt: new Date(),
        lastError: null,
        healthFailures: 0,
        ...(conn.status === 'ERROR' ? { status: 'ACTIVE' } : {}),
      });
    } catch (err) {
      const code = errorCode(err);
      this.logger.warn({ shopId, runId, code }, 'woo full sync failed');
      await this.prisma.forShop(shopId, (tx) =>
        tx.syncRun.update({
          where: { id: runId, shopId },
          data: { status: 'FAILED', counts, error: code, finishedAt: new Date() },
        }),
      );
      await this.connections.update(shopId, { lastError: code });
      await this.analytics.track('woo.sync_failed', { shopId }, { reason: code.slice(0, 40) });
      await this.notifications.notifyShop(shopId, {
        kind: 'WOO_SYNC_FAILED',
        titleFa: t('notifications.wooSyncFailed'),
        bodyFa: '',
        link: '/dashboard/integrations/woocommerce',
      });
    }
  }

  private async saveCounts(shopId: string, runId: string, counts: SyncCounts): Promise<void> {
    await this.prisma.forShop(shopId, (tx) =>
      tx.syncRun.update({ where: { id: runId, shopId }, data: { counts } }),
    );
  }

  /** wooCategoryId → platform category id. */
  async categoryMaps(shopId: string, connectionId: string): Promise<Map<string, string>> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.wooCategoryMap.findMany({
        where: { shopId, connectionId },
        select: { wooCategoryId: true, categoryId: true },
      }),
    );
    return new Map(rows.map((r) => [r.wooCategoryId, r.categoryId]));
  }

  /**
   * One product, already read from the REST API: mapped, written, its new images queued. A
   * product in the trash is archived.
   */
  async importProduct(
    conn: WooConn,
    client: WooClient,
    p: WooProduct,
    maps: ReadonlyMap<string, string>,
    currency: string,
    counts: SyncCounts,
    skipStale: boolean,
  ): Promise<ImportOutcome> {
    const { shopId } = conn;
    const externalId = String(p.id);
    const modified = p.date_modified_gmt
      ? new Date(`${p.date_modified_gmt.replace(/Z$/, '')}Z`)
      : null;
    if (p.status === 'trash') {
      await this.products.archive(shopId, externalId, modified);
      return 'archived';
    }
    const categoryId = mappedCategory(p, maps);
    if (!categoryId) return 'unmapped';
    const variations = p.type === 'variable' ? await client.variations(externalId) : [];
    const mapped = mapProduct(p, variations, currency);
    counts.droppedVariants += mapped.droppedVariants;
    if (!mapped.product) return 'invalid';
    const res = await this.products.upsert(
      shopId,
      { ...mapped.product, categoryId },
      { skipStale },
    );
    if (res.stale) return 'unchanged';
    counts.droppedMeasurements += res.droppedMeasurements;
    await this.importImages(conn, client, res.productId, p, counts);
    return res.created ? 'created' : 'updated';
  }

  /** New images of the product (by attachment id), downloaded outside any transaction. */
  private async importImages(
    conn: WooConn,
    client: WooClient,
    productId: string,
    p: WooProduct,
    counts: SyncCounts,
  ): Promise<void> {
    const { shopId } = conn;
    const { known, existing } = await this.prisma.forShop(shopId, async (tx) => ({
      known: await this.media.byExternalId(tx, shopId, productId),
      existing: await this.media.count(tx, shopId, productId),
    }));
    const fresh = p.images
      .filter((img) => !known.has(String(img.id)))
      .slice(0, Math.max(0, MAX_IMAGES - existing));
    let position = existing;
    for (const img of fresh) {
      const data = await client.image(img.src);
      if (!data) {
        counts.imagesFailed++;
        continue;
      }
      const id = await this.prisma.forShop(shopId, (tx) =>
        this.media.importImage(tx, shopId, {
          productId,
          externalId: String(img.id),
          data,
          position: position,
          colorName: null,
          userId: null,
        }),
      );
      if (id) {
        counts.imagesImported++;
        position++;
      } else {
        counts.imagesFailed++;
      }
    }
  }

  /** Woo product id → product sync (webhook, plugin). Null product = deleted there. */
  async syncOne(shopId: string, externalId: string): Promise<ImportOutcome> {
    const conn = await this.connections.active(shopId);
    const client = await this.connections.client(conn);
    const p = await client.product(externalId);
    if (!p) {
      await this.products.archive(shopId, externalId, null);
      return 'archived';
    }
    const currency = conn.currency ?? (await client.currency());
    if (!SUPPORTED_CURRENCIES.has(currency)) throw new DomainError('WOO_SYNC_FAILED');
    const maps = await this.categoryMaps(shopId, conn.id);
    return this.importProduct(conn, client, p, maps, currency, emptyCounts(), true);
  }

  /**
   * Finished syncs and webhook deliveries since `since`, all shops (the console alert of docs/06
   * §9: failure rate above 10%). Counts only, no shop data.
   */
  async failureStats(since: Date): Promise<{ total: number; failed: number }> {
    const rows = await this.prisma.unscoped('woo alert: failure counts').$queryRaw<
      { total: bigint; failed: bigint }[]
    >`
      SELECT count(*) AS total, count(*) FILTER (WHERE status = 'FAILED') AS failed FROM (
        SELECT status FROM sync_runs WHERE "startedAt" >= ${since} AND status IN ('OK', 'FAILED')
        UNION ALL
        SELECT status FROM webhook_events
        WHERE "receivedAt" >= ${since} AND status IN ('PROCESSED', 'SKIPPED_STALE', 'FAILED')
      ) t`;
    return { total: Number(rows[0]?.total ?? 0), failed: Number(rows[0]?.failed ?? 0) };
  }

  /** Scheduler: one daily full sync per live connection (stale products skipped). */
  async syncAll(): Promise<void> {
    for (const shopId of await this.connections.liveShopIds()) {
      try {
        await this.startFull(shopId, { force: false });
      } catch (err) {
        this.logger.warn({ shopId, code: errorCode(err) }, 'woo scheduled sync not started');
      }
    }
    await this.idle();
  }
}

function outcomeKey(o: ImportOutcome): keyof SyncCounts {
  return o === 'invalid' ? 'skippedInvalid' : o;
}

export function errorCode(err: unknown): string {
  if (err instanceof WooHttpError) return err.code;
  if (err instanceof DomainError) return err.code;
  if (err instanceof Error && err.message.startsWith('CURRENCY_UNSUPPORTED'))
    return 'CURRENCY_UNSUPPORTED';
  return 'INTERNAL';
}
