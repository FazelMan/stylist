import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { fa } from '@stylist/i18n';
import { z } from 'zod';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { SettingsService } from '../../infra/settings.service';
import { AdminReportsService } from '../admin';
import { SearchDocsService, type SearchSourceProduct } from '../catalog';
import { type SearchShopProfile, ShopsService } from '../shops';
import { INDEX_SCHEMA_VERSION, indexBody } from './analysis';
import { OpenSearchClient, OpenSearchError } from './opensearch.client';
import { shopScore } from './shop-score';
import { SynonymsService } from './synonyms.service';
import { MARKET_INFO, translateQuery } from '@stylist/contracts';

const BATCH = 500;
export const VECTOR_MODEL_SETTING = 'visual.embeddingModel';
const SCORE_TTL_MS = 10 * 60_000;
const DAY_MS = 86_400_000;
const GENDER_TEXT = { FEMALE: 'زنانه', MALE: 'مردانه', UNISEX: 'زنانه مردانه یونیسکس' } as const;

const ack = z.object({}).loose();
const aliasResponse = z.record(
  z.string(),
  z.object({ aliases: z.record(z.string(), z.unknown()) }),
);
const bulkResponse = z.object({
  errors: z.boolean(),
  items: z.array(z.record(z.string(), z.object({ status: z.number() }).loose())),
});
const countResponse = z.object({ count: z.number() });
const shopStats = z.object({
  aggregations: z.object({
    health: z.object({ value: z.number().nullable() }),
    last: z.object({ value: z.number().nullable() }),
  }),
});
const shopIdsAgg = z.object({
  aggregations: z.object({ shops: z.object({ buckets: z.array(z.object({ key: z.string() })) }) }),
});

export interface OutboxItem {
  productId: string;
  shopId: string;
}

/** The search document (mappings in analysis.ts). */
export interface SearchDoc {
  productId: string;
  shopId: string;
  shopSlug: string;
  shopName: string;
  shopCity: string | null;
  /** M3.7: the shop's market; a search covers one market (one currency) only. */
  market: string;
  title: string;
  description: string | null;
  categoryText: string;
  attributeText: string;
  colorText: string;
  categoryId: string;
  categoryPath: string[];
  gender: string;
  ageGroup: string;
  attributes: string[];
  colors: string[];
  sizes: string[];
  minPrice: number;
  maxPrice: number;
  image: unknown;
  imageVector?: number[];
  imageCount: number;
  healthScore: number;
  shopScore: number;
  clusterId: string | null;
  collapseKey: string;
  createdAt: string;
  updatedAt: string;
  indexedAt: string;
  /** ADR 0050: absent (a platform product) or EXTERNAL (a radar item of another shop). */
  kind?: 'EXTERNAL';
  /** EXTERNAL: our counting redirect to the shop's own page. */
  externalUrl?: string;
  /** EXTERNAL: hidden from every search after this time. */
  expiresAt?: string;
}

/** ADR 0050: documents of another module (the radar), grouped by their `shopId`. */
export type ExternalDocs = () => Promise<Map<string, SearchDoc[]>>;

/** Persian labels of the attribute values (so «اورسایز» finds `fit:OVERSIZED`). */
function attributeText(p: SearchSourceProduct): string {
  const values = fa.attributes.values as Record<string, Record<string, string> | undefined>;
  const words = p.attributes.map((term) => {
    const [key = '', value = ''] = term.split(':');
    return values[key]?.[value] ?? value;
  });
  return [GENDER_TEXT[p.gender], ...words].join(' ');
}

export function toSearchDoc(
  p: SearchSourceProduct,
  shop: SearchShopProfile,
  score: number,
  clusterId: string | null,
  now: Date,
  /** Model of the worker's embedder (`visual.embeddingModel`): only its vectors are indexed. */
  vectorModel: string | null = null,
): SearchDoc {
  const vector =
    vectorModel && p.imageVector?.model === vectorModel ? p.imageVector.vector : undefined;
  return {
    productId: p.id,
    shopId: p.shopId,
    shopSlug: shop.slug,
    shopName: shop.name,
    shopCity: shop.city,
    market: shop.market,
    title: p.title,
    description: p.description,
    categoryText: p.categoryNames.join(' '),
    attributeText: attributeText(p),
    // M3.7: a color name in the market's language also carries the canonical Persian color, so the
    // color filter is the same in every market («Kırmızı» is also «قرمز»).
    colorText: [
      ...p.colors,
      ...p.colors.map((c) => translateQuery(c, MARKET_INFO[shop.market].locale).understood),
    ]
      .filter((w) => w.length > 0)
      .join(' '),
    categoryId: p.categoryId,
    categoryPath: p.categoryPath,
    gender: p.gender,
    ageGroup: p.ageGroup,
    attributes: p.attributes,
    colors: p.colors,
    sizes: p.sizes,
    minPrice: Number(p.minPriceRial),
    maxPrice: Number(p.maxPriceRial),
    image: p.image,
    ...(vector ? { imageVector: vector } : {}),
    imageCount: p.image ? 1 : 0,
    healthScore: p.healthScore,
    shopScore: score,
    clusterId,
    collapseKey: clusterId ?? p.id,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    indexedAt: now.toISOString(),
  };
}

/**
 * Keeps the OpenSearch index in step with Postgres (M2.1 task 2, ADR 0020). Triggers write every
 * change to `search_outbox`; this drains it in batches (one API instance at a time) and writes or
 * deletes documents. OpenSearch is never the source of truth: `reindexAll` rebuilds everything
 * into a new versioned index and swaps the alias.
 */
@Injectable()
export class SearchIndexer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('SearchIndexer');
  private readonly timers: NodeJS.Timeout[] = [];
  private draining = false;
  /** Index being rebuilt by reindexAll: drained changes go there too. */
  private building: string | null = null;
  private external: ExternalDocs | null = null;
  private readonly scores = new Map<string, { value: number; at: number }>();

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OpenSearchClient) private readonly os: OpenSearchClient,
    @Inject(SearchDocsService) private readonly docs: SearchDocsService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(AdminReportsService) private readonly reports: AdminReportsService,
    @Inject(SynonymsService) private readonly synonyms: SynonymsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  /**
   * Model of the running worker's embedder (`visual.embeddingModel`, written by the worker at
   * start; M2.2). Read on every batch, not cached: right after a model change the worker rewrites
   * every vector, and those documents must take the new vectors.
   */
  async vectorModel(): Promise<string | null> {
    const raw = await this.settings.raw(VECTOR_MODEL_SETTING);
    return typeof raw === 'string' && raw.length > 0 ? raw : null;
  }

  onApplicationBootstrap(): void {
    if (!this.os.enabled || !this.env.SEARCH_INDEXER) return;
    void this.ensureIndex().catch((err: unknown) => {
      this.logger.warn({ code: code(err) }, 'search index not ready');
    });
    this.timers.push(
      setInterval(() => {
        void this.tick();
      }, this.env.SEARCH_INDEXER_INTERVAL_MS),
      setInterval(() => {
        void this.once('search:tick:scores', 3_600_000, async () => {
          await this.refreshShopScores();
          await this.pruneLogs();
        });
      }, 60 * 60_000),
    );
  }

  onApplicationShutdown(): void {
    for (const t of this.timers) clearInterval(t);
  }

  private async tick(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while ((await this.drain()) === BATCH) {
        // keep draining a backlog
      }
    } catch (err) {
      this.logger.warn({ code: code(err) }, 'search outbox drain failed; will retry');
    } finally {
      this.draining = false;
    }
  }

  /** Deletes anonymous search log rows past SEARCH_LOG_RETENTION_DAYS; returns how many. */
  async pruneLogs(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - this.env.SEARCH_LOG_RETENTION_DAYS * 86_400_000);
    const res = await this.prisma
      .unscoped('search log retention (M2.1): anonymous rows, no tenant')
      .searchLog.deleteMany({ where: { at: { lt: before } } });
    return res.count;
  }

  /** Name of the index the alias points to, or null. */
  async currentIndex(): Promise<string | null> {
    const res = await this.os.request('GET', `/_alias/${this.os.alias}`, aliasResponse, undefined, {
      allow404: true,
    });
    return res ? (Object.keys(res)[0] ?? null) : null;
  }

  /** Creates the first index and alias, or rebuilds when the schema version changed. */
  async ensureIndex(): Promise<string> {
    const current = await this.currentIndex();
    if (current?.startsWith(`${this.os.alias}-v${String(INDEX_SCHEMA_VERSION)}-`)) return current;
    if (current) return (await this.reindexAll()).index;
    const name = await this.createIndex();
    await this.os.request('POST', '/_aliases', ack, {
      actions: [{ add: { index: name, alias: this.os.alias } }],
    });
    return name;
  }

  private async createIndex(): Promise<string> {
    const name = `${this.os.alias}-v${String(INDEX_SCHEMA_VERSION)}-${Date.now().toString(36)}`;
    await this.os.request('PUT', `/${name}`, ack, indexBody(await this.synonyms.effective()));
    return name;
  }

  /**
   * Claims up to BATCH outbox rows (DELETE … SKIP LOCKED, so two instances never take the same
   * rows) and applies them. On failure the rows go back to the outbox.
   */
  async drain(limit = BATCH): Promise<number> {
    const db = this.prisma.unscoped('search indexer: outbox across shops (M2.1)');
    const rows = await db.$queryRaw<OutboxItem[]>`
      DELETE FROM search_outbox WHERE id IN (
        SELECT id FROM search_outbox ORDER BY id LIMIT ${limit} FOR UPDATE SKIP LOCKED
      ) RETURNING "productId", "shopId"`;
    if (rows.length === 0) return 0;
    try {
      await this.apply(rows);
    } catch (err) {
      await db.searchOutbox.createMany({ data: rows });
      throw err;
    }
    return rows.length;
  }

  /** Writes the current document of each product, or deletes it when it is not public. */
  async apply(items: OutboxItem[], target?: string): Promise<number> {
    const byShop = new Map<string, Set<string>>();
    for (const i of items)
      byShop.set(i.shopId, (byShop.get(i.shopId) ?? new Set()).add(i.productId));
    const profiles = await this.shops.searchProfiles([...byShop.keys()]);
    const vectorModel = await this.vectorModel();
    const now = new Date();
    const lines: string[] = [];
    const targets = target ? [target] : [this.os.alias, ...(this.building ? [this.building] : [])];
    let written = 0;
    for (const [shopId, set] of byShop) {
      const ids = [...set];
      const shop = profiles.get(shopId);
      let docs = new Map<string, SearchSourceProduct | null>();
      let clusters = new Map<string, string>();
      if (shop?.status === 'ACTIVE') {
        [docs, clusters] = await this.prisma.forShop(shopId, async (tx) => {
          const d = await this.docs.documents(tx, shopId, ids);
          const members = await tx.productClusterMember.findMany({
            where: { shopId, productId: { in: ids } },
            select: { productId: true, clusterId: true },
          });
          return [d, new Map(members.map((m) => [m.productId, m.clusterId]))] as const;
        });
      }
      const score = shop?.status === 'ACTIVE' ? await this.scoreOf(shop, now) : 0;
      for (const id of ids) {
        const p = docs.get(id) ?? null;
        for (const index of targets) {
          if (p && shop) {
            lines.push(JSON.stringify({ index: { _index: index, _id: id } }));
            lines.push(
              JSON.stringify(
                toSearchDoc(p, shop, score, clusters.get(id) ?? null, now, vectorModel),
              ),
            );
            written++;
          } else {
            lines.push(JSON.stringify({ delete: { _index: index, _id: id } }));
          }
        }
      }
    }
    if (lines.length === 0) return 0;
    const res = await this.os.request('POST', '/_bulk', bulkResponse, `${lines.join('\n')}\n`, {
      ndjson: true,
    });
    if (res?.errors) {
      const bad = res.items
        .flatMap((i) => Object.values(i))
        .filter((r) => r.status >= 300 && r.status !== 404);
      if (bad.length > 0) throw new OpenSearchError(bad[0]?.status ?? 500, 'bulk_item_failed');
    }
    return written;
  }

  /** ADR 0050: the radar gives its documents for a rebuild of the whole index. */
  setExternalSource(source: ExternalDocs): void {
    this.external = source;
  }

  private targets(target?: string): string[] {
    return target ? [target] : [this.os.alias, ...(this.building ? [this.building] : [])];
  }

  /**
   * ADR 0050: the EXTERNAL documents of one radar shop become exactly `docs`: they are written
   * first, then the shop's older documents are deleted (no moment with none). Empty `docs` removes
   * the shop from the search.
   */
  async replaceExternal(shopId: string, docs: SearchDoc[], target?: string): Promise<number> {
    if (!this.os.enabled) return 0;
    const stamp = new Date().toISOString();
    for (const index of this.targets(target)) {
      for (let i = 0; i < docs.length; i += BATCH) {
        const lines = docs
          .slice(i, i + BATCH)
          .flatMap((d) => [
            JSON.stringify({ index: { _index: index, _id: d.productId } }),
            JSON.stringify({ ...d, shopId, kind: 'EXTERNAL', indexedAt: stamp }),
          ]);
        const res = await this.os.request('POST', '/_bulk', bulkResponse, `${lines.join('\n')}\n`, {
          ndjson: true,
        });
        if (res?.errors) throw new OpenSearchError(500, 'bulk_item_failed');
      }
      await this.os.request(
        'POST',
        `/${index}/_delete_by_query?conflicts=proceed&refresh=true`,
        ack,
        {
          query: {
            bool: {
              filter: [
                { term: { shopId } },
                { term: { kind: 'EXTERNAL' } },
                { range: { indexedAt: { lt: stamp } } },
              ],
            },
          },
        },
        { allow404: true },
      );
    }
    return docs.length;
  }

  /** ADR 0050: removes radar documents past their `expiresAt`. */
  async deleteExpiredExternal(now = new Date()): Promise<void> {
    if (!this.os.enabled) return;
    for (const index of this.targets()) {
      await this.os.request(
        'POST',
        `/${index}/_delete_by_query?conflicts=proceed`,
        ack,
        {
          query: {
            bool: {
              filter: [
                { term: { kind: 'EXTERNAL' } },
                { range: { expiresAt: { lt: now.toISOString() } } },
              ],
            },
          },
        },
        { allow404: true },
      );
    }
  }

  /**
   * Rebuilds every public product into a new index, then moves the alias and drops the old index.
   * Changes drained meanwhile are written to both indexes.
   */
  async reindexAll(): Promise<{ index: string; documents: number }> {
    const name = await this.createIndex();
    this.building = name;
    let documents = 0;
    try {
      for (const shopId of await this.shops.activeIds()) {
        const ids = await this.prisma.forShop(shopId, (tx) => this.docs.activeIds(tx, shopId));
        for (let i = 0; i < ids.length; i += 200) {
          documents += await this.apply(
            ids.slice(i, i + 200).map((productId) => ({ productId, shopId })),
            name,
          );
        }
      }
      // ADR 0050: the radar's items of other shops go into the new index too.
      for (const [shopId, docs] of (await this.external?.()) ?? new Map<string, SearchDoc[]>()) {
        documents += await this.replaceExternal(shopId, docs, name);
      }
      await this.swapAlias(name);
    } catch (err) {
      await this.os.request('DELETE', `/${name}`, ack, undefined, { allow404: true });
      throw err;
    } finally {
      this.building = null;
    }
    await this.os.request('POST', `/${name}/_refresh`, ack);
    return { index: name, documents };
  }

  /**
   * Points the alias at `name` in one atomic action and deletes the index it left. Another
   * instance may swap at the same moment (two admins, or two processes starting on a new schema
   * version): then the index read here is already gone, so read it again and retry.
   */
  private async swapAlias(name: string): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      const old = await this.currentIndex();
      try {
        await this.os.request('POST', '/_aliases', ack, {
          actions: [
            ...(old && old !== name ? [{ remove: { index: old, alias: this.os.alias } }] : []),
            { add: { index: name, alias: this.os.alias } },
          ],
        });
      } catch (err) {
        if (attempt >= 3) throw err;
        continue;
      }
      if (old && old !== name) {
        await this.os.request('DELETE', `/${old}`, ack, undefined, { allow404: true });
      }
      return;
    }
  }

  /** Makes written documents searchable now (tests and the admin reindex). */
  async refresh(): Promise<void> {
    await this.os.request('POST', `/${this.os.alias}/_refresh`, ack);
  }

  async count(): Promise<number> {
    const res = await this.os.request('GET', `/${this.os.alias}/_count`, countResponse);
    return res?.count ?? 0;
  }

  private async scoreOf(shop: SearchShopProfile, now: Date): Promise<number> {
    const hit = this.scores.get(shop.id);
    if (hit && now.getTime() - hit.at < SCORE_TTL_MS) return hit.value;
    const stats = await this.os
      .request('POST', `/${this.os.alias}/_search`, shopStats, {
        size: 0,
        query: { term: { shopId: shop.id } },
        aggs: { health: { avg: { field: 'healthScore' } }, last: { max: { field: 'updatedAt' } } },
      })
      .catch(() => null);
    const reports = await this.reports.countsByShop(
      [shop.id],
      new Date(now.getTime() - 90 * DAY_MS),
    );
    const value = shopScore({
      lastUpdate: stats?.aggregations.last.value ? new Date(stats.aggregations.last.value) : now,
      avgHealth: stats?.aggregations.health.value ?? null,
      reports90d: reports.get(shop.id) ?? 0,
      createdAt: shop.createdAt,
      now,
    });
    this.scores.set(shop.id, { value, at: now.getTime() });
    return value;
  }

  /** Hourly: recompute every indexed shop's score and write it into its documents. */
  async refreshShopScores(): Promise<void> {
    const res = await this.os.request('POST', `/${this.os.alias}/_search`, shopIdsAgg, {
      size: 0,
      aggs: { shops: { terms: { field: 'shopId', size: 10_000 } } },
    });
    const ids = res?.aggregations.shops.buckets.map((b) => b.key) ?? [];
    const profiles = await this.shops.searchProfiles(ids);
    const now = new Date();
    for (const id of ids) {
      const shop = profiles.get(id);
      if (!shop) continue;
      this.scores.delete(id);
      const value = await this.scoreOf(shop, now);
      await this.os.request('POST', `/${this.os.alias}/_update_by_query?conflicts=proceed`, ack, {
        query: { term: { shopId: id } },
        script: { source: 'ctx._source.shopScore = params.s', params: { s: value } },
      });
    }
  }

  private async once(key: string, ttlMs: number, fn: () => Promise<void>): Promise<void> {
    const seconds = Math.max(1, Math.floor((ttlMs * 0.9) / 1000));
    if ((await this.redis.set(key, '1', 'EX', seconds, 'NX')) === null) return;
    try {
      await fn();
    } catch (err) {
      this.logger.warn({ code: code(err) }, 'search scheduled task failed');
    }
  }
}

function code(err: unknown): string {
  if (err instanceof OpenSearchError) return `OPENSEARCH_${String(err.status)}_${err.type}`;
  return err instanceof Error ? err.name : 'UNKNOWN';
}
