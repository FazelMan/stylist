import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { MediaView } from '@stylist/contracts';
import { ENV, type Env } from '../../config/env';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { JobsService } from '../jobs';
import { PRIVATE_STORAGE, type PrivateStorage } from './private-storage';
import { PUBLIC_STORAGE, type PublicStorage } from './storage';

export interface MediaRow {
  id: string;
  shopId: string;
  productId: string | null;
  kind: 'ORIGINAL' | 'GENERATED';
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'PUBLISHED';
  storageKey: string;
  colorName: string | null;
  position: number;
  width: number;
  height: number;
  bytes: number;
  jobId: string | null;
  aiGenerated: boolean;
  /** Perceptual hash (16 hex digits) from the worker, for cross-shop dedup (M2.1). */
  phash: string | null;
  createdAt: Date;
}

const SELECT = {
  id: true,
  shopId: true,
  productId: true,
  kind: true,
  status: true,
  storageKey: true,
  colorName: true,
  position: true,
  width: true,
  height: true,
  bytes: true,
  jobId: true,
  aiGenerated: true,
  phash: true,
  createdAt: true,
} as const;

/** Random path per item, no personal data in it (docs/04 §3); the worker writes next to it. */
export const mediaPrefix = (shopId: string, mediaId: string): string =>
  `shops/${shopId}/media/${mediaId}/`;

export const twinPrefix = (shopId: string, productId: string): string =>
  `shops/${shopId}/twins/${productId}/`;

/** Published copies in public-media (Decision Q73); only the WebP versions, never the original. */
export const publicMediaPrefix = (shopId: string, mediaId: string): string =>
  `shops/${shopId}/p/${mediaId}/`;
const PUBLIC_VERSIONS = ['w400.webp', 'w1200.webp'] as const;

/** M4.1: one image of the training manifest (no URL, no personal data). */
export interface TrainingMedia {
  id: string;
  shopId: string;
  productId: string | null;
  kind: 'ORIGINAL' | 'GENERATED';
  storageKey: string;
  sha256: string;
  width: number;
  height: number;
  shotType: string | null;
  jobId: string | null;
}

/**
 * Uploaded product images in shop-private (Decisions Q61–Q63). The catalog module decides which
 * product an image belongs to; this service owns the `media` rows and the stored files.
 */
@Injectable()
export class ProductMediaService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PRIVATE_STORAGE) private readonly storage: PrivateStorage,
    @Inject(PUBLIC_STORAGE) private readonly publicStorage: PublicStorage,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  /** Creates a PENDING row; the file is then PUT by the browser to the signed URL. */
  async createPending(
    tx: TenantTx,
    shopId: string,
    input: { productId: string | null; bytes: number },
  ): Promise<MediaRow> {
    const id = randomUUID();
    const last = input.productId
      ? await tx.media.findFirst({
          where: { shopId, productId: input.productId },
          orderBy: { position: 'desc' },
          select: { position: true },
        })
      : null;
    return tx.media.create({
      data: {
        id,
        shopId,
        productId: input.productId,
        kind: 'ORIGINAL',
        status: 'PENDING',
        storageKey: `${mediaPrefix(shopId, id)}upload`,
        width: 0,
        height: 0,
        bytes: input.bytes,
        sha256: '',
        position: last ? last.position + 1 : 0,
      },
      select: SELECT,
    });
  }

  /** Signed PUT for the browser; `expiresAt` follows SIGNED_URL_TTL_SECONDS (≤ 10 minutes). */
  async presignUpload(
    row: MediaRow,
    contentType: string,
  ): Promise<{ url: string; headers: Record<string, string>; expiresAt: Date }> {
    const ttl = this.env.SIGNED_URL_TTL_SECONDS;
    const expiresAt = new Date(Date.now() + ttl * 1000);
    const signed = await this.storage.presignPut(row.storageKey, contentType, row.bytes, ttl);
    return { ...signed, expiresAt };
  }

  /** Published photos of these products (of any shop) that name their color, in display order. */
  publishedWithColor(productIds: readonly string[]): Promise<MediaRow[]> {
    return this.prisma
      .unscoped('public search: published photos of public products by color (ADR 0087)')
      .media.findMany({
        where: {
          productId: { in: [...productIds] },
          status: 'PUBLISHED',
          colorName: { not: null },
          product: { status: 'ACTIVE' },
        },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      });
  }

  find(tx: TenantTx, shopId: string, mediaId: string): Promise<MediaRow | null> {
    return tx.media.findUnique({ where: { id_shopId: { id: mediaId, shopId } }, select: SELECT });
  }

  /** The image processed by a MEDIA_PROCESS job (attribute enrichment trigger, M1.8). */
  byJob(tx: TenantTx, shopId: string, jobId: string): Promise<MediaRow | null> {
    return tx.media.findFirst({ where: { shopId, jobId, kind: 'ORIGINAL' }, select: SELECT });
  }

  /** Size of the uploaded file, or null when the browser has not uploaded it yet. */
  uploadedSize(row: MediaRow): Promise<number | null> {
    return this.storage.size(row.storageKey);
  }

  /** Queues the worker (Decision Q60); called once per item. */
  async queueProcessing(tx: TenantTx, row: MediaRow, userId: string): Promise<MediaRow> {
    const jobId = await this.jobs.enqueueMediaProcess(tx, row.shopId, row.id, userId);
    return tx.media.update({
      where: { id_shopId: { id: row.id, shopId: row.shopId } },
      data: { jobId },
      select: SELECT,
    });
  }

  listForProducts(tx: TenantTx, shopId: string, productIds: string[]): Promise<MediaRow[]> {
    if (productIds.length === 0) return Promise.resolve([]);
    return tx.media.findMany({
      where: { shopId, productId: { in: productIds }, kind: 'ORIGINAL' },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      select: SELECT,
    });
  }

  /**
   * Image vectors (M2.2, ADR 0021) of these media rows, written by the worker. Empty vectors
   * (image not embeddable) are left out. Kept out of MediaRow: 768 floats per row.
   */
  async embeddings(
    tx: TenantTx,
    shopId: string,
    mediaIds: string[],
  ): Promise<Map<string, { model: string; vector: number[] }>> {
    if (mediaIds.length === 0) return new Map();
    const rows = await tx.media.findMany({
      where: { shopId, id: { in: mediaIds }, embeddingModel: { not: null } },
      select: { id: true, embedding: true, embeddingModel: true },
    });
    return new Map(
      rows.flatMap((r) =>
        r.embeddingModel && r.embedding.length > 0
          ? [[r.id, { model: r.embeddingModel, vector: r.embedding }] as const]
          : [],
      ),
    );
  }

  /**
   * Perceptual hashes of published product images across shops (cross-shop dedup, M2.1 task 6).
   * System path: reads only ids and hashes, never images or URLs.
   */
  async publishedHashes(): Promise<{ productId: string; shopId: string; phash: string }[]> {
    const rows = await this.prisma
      .unscoped('search dedup: published image hashes across shops (M2.1)')
      .media.findMany({
        where: { status: 'PUBLISHED', phash: { not: null }, productId: { not: null } },
        select: { productId: true, shopId: true, phash: true },
      });
    return rows.flatMap((r) =>
      r.productId && r.phash ? [{ productId: r.productId, shopId: r.shopId, phash: r.phash }] : [],
    );
  }

  /**
   * M4.1 (ADR 0036): approved images of one shop that may become training data: the seller's own
   * photos, and AI outputs the seller approved whose job qualifies (`JobsService.trainingEligible`).
   * Only keys, hashes and sizes; never a URL.
   */
  async trainingCandidates(tx: TenantTx, shopId: string): Promise<TrainingMedia[]> {
    const rows = await tx.media.findMany({
      where: { shopId, status: { in: ['APPROVED', 'PUBLISHED'] } },
      select: {
        id: true,
        shopId: true,
        productId: true,
        kind: true,
        storageKey: true,
        sha256: true,
        width: true,
        height: true,
        shotType: true,
        jobId: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    const eligible = await this.jobs.trainingEligible(
      tx,
      shopId,
      rows.flatMap((r) => (r.kind === 'GENERATED' && r.jobId ? [r.jobId] : [])),
    );
    return rows.filter((r) => r.kind === 'ORIGINAL' || (r.jobId !== null && eligible.has(r.jobId)));
  }

  update(
    tx: TenantTx,
    shopId: string,
    mediaId: string,
    data: { position?: number; colorName?: string | null; productId?: string | null },
  ): Promise<MediaRow> {
    return tx.media.update({
      where: { id_shopId: { id: mediaId, shopId } },
      data,
      select: SELECT,
    });
  }

  // ---------- M4.3 (ADR 0038): garment digital twin files, private bucket ----------

  /**
   * Stores a twin GLB under a folder of its own and returns its key. Nothing else is touched: the
   * previous twin's files are removed with `deleteTwinFile` only once the row points at this one.
   */
  async putTwin(shopId: string, productId: string, sha256: string, body: Buffer): Promise<string> {
    const key = `${twinPrefix(shopId, productId)}${randomUUID()}/${sha256.slice(0, 16)}.glb`;
    await this.storage.put(key, body, 'model/gltf-binary');
    return key;
  }

  /** Removes one stored twin (its folder), after its row was replaced or a failed import. */
  async deleteTwinFile(shopId: string, productId: string, key: string): Promise<void> {
    const prefix = twinPrefix(shopId, productId);
    if (!key.startsWith(prefix)) return;
    const folder = key.slice(0, key.lastIndexOf('/') + 1);
    // A key of the old layout (directly in the product folder) is a single object.
    await this.storage.deletePrefix(folder === prefix ? key : folder);
  }

  /** Short-lived signed URL of a twin (the 3D preview in the panel). */
  twinUrl(key: string): Promise<string> {
    return this.storage.presignGet(key, 600);
  }

  async deleteTwin(shopId: string, productId: string): Promise<void> {
    await this.storage.deletePrefix(twinPrefix(shopId, productId));
  }

  async remove(tx: TenantTx, shopId: string, mediaId: string): Promise<void> {
    await tx.media.delete({ where: { id_shopId: { id: mediaId, shopId } } });
  }

  /** Deletes the stored files of a removed item (after its row is gone), published copy included. */
  async deleteFiles(shopId: string, mediaId: string): Promise<void> {
    await this.storage.deletePrefix(mediaPrefix(shopId, mediaId));
    await this.publicStorage.deletePrefix(publicMediaPrefix(shopId, mediaId));
  }

  /**
   * Decision Q73: an approved image of an ACTIVE product is published. Copies the WebP versions to
   * public-media, then marks the rows PUBLISHED (in `tx`). `onWritten` reports each image whose files are
   * written, for `withPublishRollback`.
   */
  async publish(
    tx: TenantTx,
    shopId: string,
    rows: MediaRow[],
    onWritten: (mediaId: string) => void = () => undefined,
  ): Promise<void> {
    const ready = rows.filter((r) => r.kind === 'ORIGINAL' && r.status === 'APPROVED');
    if (ready.length === 0) return;
    for (const r of ready) {
      onWritten(r.id);
      for (const version of PUBLIC_VERSIONS) {
        const body = await this.storage.read(`${mediaPrefix(shopId, r.id)}${version}`);
        if (!body) throw new Error(`media ${r.id}: ${version} is missing`);
        await this.publicStorage.put(
          `${publicMediaPrefix(shopId, r.id)}${version}`,
          body,
          'image/webp',
        );
      }
    }
    await tx.media.updateMany({
      where: { shopId, id: { in: ready.map((r) => r.id) }, status: 'APPROVED' },
      data: { status: 'PUBLISHED' },
    });
  }

  /**
   * Takes published rows back to APPROVED (in `tx`) and returns their ids; the caller deletes the
   * public copies with `deletePublicFiles` once the transaction has committed.
   */
  async unpublish(tx: TenantTx, shopId: string, rows: MediaRow[]): Promise<string[]> {
    const ids = rows.filter((r) => r.status === 'PUBLISHED').map((r) => r.id);
    if (ids.length === 0) return [];
    await tx.media.updateMany({
      where: { shopId, id: { in: ids }, status: 'PUBLISHED' },
      data: { status: 'APPROVED' },
    });
    return ids;
  }

  async deletePublicFiles(shopId: string, mediaIds: readonly string[]): Promise<void> {
    for (const id of mediaIds) await this.publicStorage.deletePrefix(publicMediaPrefix(shopId, id));
  }

  /**
   * Runs `fn` (which wraps a transaction); if it throws, deletes the public files `publish` wrote
   * during it, so a rolled-back publication leaves no orphan in public-media (docs/04 §3).
   */
  async withPublishRollback<T>(
    shopId: string,
    fn: (onWritten: (mediaId: string) => void) => Promise<T>,
  ): Promise<T> {
    const written: string[] = [];
    try {
      return await fn((id) => written.push(id));
    } catch (err) {
      await this.deletePublicFiles(shopId, written).catch(() => undefined);
      throw err;
    }
  }

  /** Browser URLs of a published image (our own host, cacheable; docs/04 §3). */
  publicUrls(row: Pick<MediaRow, 'shopId' | 'id'>): { w400: string; w1200: string } {
    const base = `${this.env.PUBLIC_MEDIA_BASE_URL.replace(/\/$/, '')}/${publicMediaPrefix(row.shopId, row.id)}`;
    return { w400: `${base}w400.webp`, w1200: `${base}w1200.webp` };
  }

  /**
   * Signed URLs (10 minutes) of the social-kit crops made by the worker (Decision Q74); null when
   * the crops do not exist (an image processed before M1.4), so the panel never shows a broken one.
   */
  async socialUrls(row: MediaRow): Promise<{ square: string; story: string } | null> {
    const prefix = mediaPrefix(row.shopId, row.id);
    const ttl = this.env.SIGNED_URL_TTL_SECONDS;
    const [square, story] = await Promise.all([
      this.storage.size(`${prefix}square.jpg`),
      this.storage.size(`${prefix}story.jpg`),
    ]);
    if (square === null || story === null) return null;
    return {
      square: await this.storage.presignGet(`${prefix}square.jpg`, ttl),
      story: await this.storage.presignGet(`${prefix}story.jpg`, ttl),
    };
  }

  /**
   * Signed URLs (at most 10 minutes, rule 7) of a job's output files for the console review
   * (Q145). Only keys under the job's own prefix are signed.
   */
  async signedJobOutputs(shopId: string, jobId: string, keys: string[]): Promise<string[]> {
    const prefix = `shops/${shopId}/jobs/${jobId}/`;
    const ttl = Math.min(this.env.SIGNED_URL_TTL_SECONDS, 600);
    return Promise.all(
      keys
        .filter((k) => k.startsWith(prefix) && !k.includes('..'))
        .map((k) => this.storage.presignGet(k, ttl)),
    );
  }

  /**
   * Deletes every file of a job's output folder (M1.13 retention, Q161): the try-on result
   * after its retention period. The folder is the job's own; nothing else is touched.
   */
  async purgeJobOutputs(shopId: string, jobId: string): Promise<void> {
    await this.storage.deletePrefix(`shops/${shopId}/jobs/${jobId}/`);
  }

  /** Thumbnail (400px) signed URL of a processed image. */
  thumbUrl(row: MediaRow): Promise<string> {
    return this.storage.presignGet(
      `${mediaPrefix(row.shopId, row.id)}w400.webp`,
      this.env.SIGNED_URL_TTL_SECONDS,
    );
  }

  /** API views with short-lived signed URLs (docs/04 §3) and the worker's rejection reason. */
  async views(tx: TenantTx, shopId: string, rows: MediaRow[]): Promise<MediaView[]> {
    const rejected = rows.filter((r) => r.status === 'REJECTED' && r.jobId).map((r) => r.jobId);
    const codes = await this.jobs.errorCodes(tx, shopId, rejected as string[]);
    const ttl = this.env.SIGNED_URL_TTL_SECONDS;
    return Promise.all(
      rows.map(async (r) => {
        const ready = r.status === 'APPROVED' || r.status === 'PUBLISHED';
        const prefix = mediaPrefix(r.shopId, r.id);
        return {
          id: r.id,
          productId: r.productId,
          status: r.status,
          processing: r.status === 'PENDING' && r.jobId !== null,
          colorName: r.colorName,
          position: r.position,
          width: r.width,
          height: r.height,
          errorCode:
            r.status === 'REJECTED'
              ? ((r.jobId ? codes.get(r.jobId) : undefined) ?? 'IMAGE_PROCESSING_FAILED')
              : null,
          urls: ready
            ? {
                w400: await this.storage.presignGet(`${prefix}w400.webp`, ttl),
                w1200: await this.storage.presignGet(`${prefix}w1200.webp`, ttl),
              }
            : null,
        };
      }),
    );
  }
}
