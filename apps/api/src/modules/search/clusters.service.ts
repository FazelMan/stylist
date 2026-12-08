import { Inject, Injectable } from '@nestjs/common';
import { type ClusterCandidate, normalizeFa, publicImageSchema } from '@stylist/contracts';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { AuditService } from '../audit';
import { ProductMediaService } from '../media';
import { OpenSearchClient } from './opensearch.client';

/** [پیکربندی] A pair is a candidate at this Hamming distance or less (64-bit pHash). */
export const MAX_HAMMING = 8;
/** [پیکربندی] …and at least this title similarity (character trigram Jaccard)… */
export const MIN_TITLE_SIMILARITY = 0.25;
/** …unless the images are near-identical. */
export const NEAR_IDENTICAL = 2;

export function hamming(a: string, b: string): number {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x > 0n) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}

function trigrams(s: string): Set<string> {
  const t = ` ${normalizeFa(s).replace(/\s+/g, ' ')} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= t.length; i++) out.add(t.slice(i, i + 3));
  return out;
}

export function titleSimilarity(a: string, b: string): number {
  const x = trigrams(a);
  const y = trigrams(b);
  if (x.size === 0 || y.size === 0) return 0;
  let inter = 0;
  for (const g of x) if (y.has(g)) inter++;
  return inter / (x.size + y.size - inter);
}

interface Hashed {
  productId: string;
  shopId: string;
  phash: string;
}

/**
 * Pairs of products from different shops whose images share a 16-bit band of the pHash
 * (pigeonhole: at distance ≤ 3 at least one of four bands is equal) and are within MAX_HAMMING.
 */
export function candidatePairs(rows: Hashed[]): { a: Hashed; b: Hashed; distance: number }[] {
  const bands = new Map<string, Hashed[]>();
  for (const r of rows) {
    if (!/^[0-9a-f]{16}$/.test(r.phash)) continue;
    for (let k = 0; k < 4; k++) {
      const key = `${String(k)}:${r.phash.slice(k * 4, k * 4 + 4)}`;
      const list = bands.get(key) ?? [];
      list.push(r);
      bands.set(key, list);
    }
  }
  const best = new Map<string, { a: Hashed; b: Hashed; distance: number }>();
  for (const list of bands.values()) {
    if (list.length > 200) continue; // a band shared by hundreds of images is not informative
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const x = list[i];
        const y = list[j];
        if (!x || !y || x.shopId === y.shopId || x.productId === y.productId) continue;
        const [a, b] = x.productId < y.productId ? [x, y] : [y, x];
        const distance = hamming(a.phash, b.phash);
        if (distance > MAX_HAMMING) continue;
        const key = `${a.productId}|${b.productId}`;
        const prev = best.get(key);
        if (!prev || distance < prev.distance) best.set(key, { a, b, distance });
      }
    }
  }
  return [...best.values()];
}

const docSchema = z.object({
  productId: z.string(),
  shopId: z.string(),
  /** M3.7: absent on documents indexed before schema version 3 (all Iranian). */
  market: z.string().default('IR'),
  shopSlug: z.string(),
  shopName: z.string(),
  title: z.string(),
  categoryId: z.string(),
  minPrice: z.number(),
  image: publicImageSchema.nullable(),
  clusterId: z.string().nullable(),
});
type Doc = z.infer<typeof docSchema>;
const docsResult = z.object({
  hits: z.object({ hits: z.array(z.object({ _source: docSchema })) }),
});

/**
 * Cross-shop dedup (M2.1 task 6): image hash plus title → candidate pair → admin review queue.
 * An approved pair joins (or merges) a cluster; search then shows one result per cluster with a
 * `/p/[clusterId]` page of offers. Embedding similarity joins when the embedding model is chosen.
 */
@Injectable()
export class ClustersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ProductMediaService) private readonly media: ProductMediaService,
    @Inject(OpenSearchClient) private readonly os: OpenSearchClient,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.unscoped('search dedup: clusters and candidates across shops (M2.1)');
  }

  private async docs(ids: string[]): Promise<Map<string, Doc>> {
    if (ids.length === 0) return new Map();
    const out = new Map<string, Doc>();
    for (let i = 0; i < ids.length; i += 1000) {
      const res = await this.os.request('POST', `/${this.os.alias}/_search`, docsResult, {
        size: 1000,
        query: { bool: { filter: [{ terms: { productId: ids.slice(i, i + 1000) } }] } },
        _source: [...Object.keys(docSchema.shape)],
      });
      for (const h of res?.hits.hits ?? []) out.set(h._source.productId, h._source);
    }
    return out;
  }

  /** Finds new candidate pairs among public products; returns how many were added (audited). */
  async scan(actorUserId: string): Promise<number> {
    const pairs = candidatePairs(await this.media.publishedHashes());
    const docs = await this.docs([
      ...new Set(pairs.flatMap((p) => [p.a.productId, p.b.productId])),
    ]);
    const data = pairs.flatMap((p) => {
      const a = docs.get(p.a.productId);
      const b = docs.get(p.b.productId);
      if (!a || !b) return []; // not public
      // M3.7: a cluster compares offers by price, so it never spans two markets (currencies).
      if (a.market !== b.market) return [];
      if (a.clusterId && a.clusterId === b.clusterId) return [];
      const sim = titleSimilarity(a.title, b.title);
      if (p.distance > NEAR_IDENTICAL && sim < MIN_TITLE_SIMILARITY) return [];
      return [
        {
          productAId: a.productId,
          productBId: b.productId,
          hamming: p.distance,
          titleSimilarity: Math.round(sim * 1000) / 1000,
        },
      ];
    });
    const res = await this.db.productClusterCandidate.createMany({ data, skipDuplicates: true });
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'SEARCH_CLUSTERS_SCANNED',
      targetType: 'ProductClusterCandidate',
      targetId: 'scan',
      meta: { created: res.count, pairs: pairs.length },
    });
    return res.count;
  }

  /** Up to 100 pairs, closest images first; `productId` narrows to the pairs of one product. */
  async list(
    status: 'PENDING' | 'APPROVED' | 'REJECTED',
    productId?: string,
  ): Promise<ClusterCandidate[]> {
    const rows = await this.db.productClusterCandidate.findMany({
      where: {
        status,
        ...(productId ? { OR: [{ productAId: productId }, { productBId: productId }] } : {}),
      },
      orderBy: [{ hamming: 'asc' }, { createdAt: 'asc' }],
      take: 100,
    });
    const docs = await this.docs([...new Set(rows.flatMap((r) => [r.productAId, r.productBId]))]);
    return rows.map((r) => this.view(r, docs));
  }

  private view(
    r: {
      id: string;
      productAId: string;
      productBId: string;
      hamming: number;
      titleSimilarity: number;
      status: 'PENDING' | 'APPROVED' | 'REJECTED';
      createdAt: Date;
    },
    docs: Map<string, Doc>,
  ): ClusterCandidate {
    const side = (id: string) => {
      const d = docs.get(id);
      return {
        productId: id,
        title: d?.title ?? '',
        shopSlug: d?.shopSlug ?? '',
        shopName: d?.shopName ?? '',
        thumbUrl: d?.image?.w400 ?? null,
        minPriceRial: d ? String(d.minPrice) : null,
        clusterId: d?.clusterId ?? null,
      };
    };
    return {
      id: r.id,
      hamming: r.hamming,
      titleSimilarity: r.titleSimilarity,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      a: side(r.productAId),
      b: side(r.productBId),
    };
  }

  /**
   * Approve: both products join one cluster (a new one, the existing one, or the first of two
   * merged). Reject: the pair is not suggested again. Audited; affected products are re-indexed.
   */
  async decide(id: string, approve: boolean, actorUserId: string): Promise<ClusterCandidate> {
    const row = await this.db.productClusterCandidate.findUnique({ where: { id } });
    if (!row) throw new DomainError('CLUSTER_CANDIDATE_NOT_FOUND');
    const claimed = await this.db.productClusterCandidate.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status: approve ? 'APPROVED' : 'REJECTED',
        reviewedById: actorUserId,
        reviewedAt: new Date(),
      },
    });
    if (claimed.count === 0) throw new DomainError('CLUSTER_CANDIDATE_DECIDED');
    let clusterId: string | null = null;
    if (approve) {
      try {
        clusterId = await this.join(row.productAId, row.productBId);
      } catch (err) {
        // Back to the queue: a product left search meanwhile, or the merge failed half way.
        await this.db.productClusterCandidate.update({
          where: { id },
          data: { status: 'PENDING', reviewedById: null, reviewedAt: null },
        });
        throw err;
      }
    }
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'SEARCH_CLUSTER_DECIDED',
      targetType: 'ProductClusterCandidate',
      targetId: id,
      meta: { approve, clusterId, productAId: row.productAId, productBId: row.productBId },
    });
    const docs = await this.docs([row.productAId, row.productBId]);
    const updated = await this.db.productClusterCandidate.findUniqueOrThrow({ where: { id } });
    return this.view(updated, docs);
  }

  private async join(aId: string, bId: string): Promise<string> {
    const docs = await this.docs([aId, bId]);
    const a = docs.get(aId);
    const b = docs.get(bId);
    if (!a || !b) throw new DomainError('PRODUCT_NOT_FOUND');
    const members = await this.db.productClusterMember.findMany({
      where: { productId: { in: [aId, bId] } },
    });
    const ca = members.find((m) => m.productId === aId)?.clusterId;
    const cb = members.find((m) => m.productId === bId)?.clusterId;
    let target = ca ?? cb;
    if (!target) {
      target = (
        await this.db.productCluster.create({
          data: { title: a.title, categoryId: a.categoryId },
          select: { id: true },
        })
      ).id;
    }
    const moved: { productId: string; shopId: string }[] = [];
    if (ca && cb && ca !== cb) {
      // Merge b's cluster into a's, shop by shop (tenant rows, RLS).
      const others = await this.db.productClusterMember.findMany({ where: { clusterId: cb } });
      for (const shopId of new Set(others.map((o) => o.shopId))) {
        await this.prisma.forShop(shopId, (tx) =>
          tx.productClusterMember.updateMany({
            where: { shopId, clusterId: cb },
            data: { clusterId: ca },
          }),
        );
      }
      await this.db.productCluster.delete({ where: { id: cb } });
      moved.push(...others.map((o) => ({ productId: o.productId, shopId: o.shopId })));
    }
    for (const d of [a, b]) {
      if (members.some((m) => m.productId === d.productId)) continue;
      await this.prisma.forShop(d.shopId, (tx) =>
        tx.productClusterMember.create({
          data: { clusterId: target, productId: d.productId, shopId: d.shopId },
        }),
      );
      moved.push({ productId: d.productId, shopId: d.shopId });
    }
    for (const shopId of new Set(moved.map((m) => m.shopId))) {
      await this.prisma.forShop(shopId, (tx) =>
        tx.searchOutbox.createMany({
          data: moved.filter((m) => m.shopId === shopId),
        }),
      );
    }
    return target;
  }

  async pendingCount(): Promise<number> {
    return this.db.productClusterCandidate.count({ where: { status: 'PENDING' } });
  }
}
