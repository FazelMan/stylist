import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { MediaView } from '@stylist/contracts';
import { ENV, type Env } from '../../config/env';
import type { TenantTx } from '../../infra/prisma.service';
import { JobsService } from '../jobs';
import { PRIVATE_STORAGE, type PrivateStorage } from './private-storage';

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
} as const;

/** Random path per item, no personal data in it (docs/04 §3); the worker writes next to it. */
export const mediaPrefix = (shopId: string, mediaId: string): string =>
  `shops/${shopId}/media/${mediaId}/`;

/**
 * Uploaded product images in shop-private (Decisions Q61–Q63). The catalog module decides which
 * product an image belongs to; this service owns the `media` rows and the stored files.
 */
@Injectable()
export class ProductMediaService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PRIVATE_STORAGE) private readonly storage: PrivateStorage,
    @Inject(JobsService) private readonly jobs: JobsService,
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

  find(tx: TenantTx, shopId: string, mediaId: string): Promise<MediaRow | null> {
    return tx.media.findUnique({ where: { id_shopId: { id: mediaId, shopId } }, select: SELECT });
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

  async remove(tx: TenantTx, shopId: string, mediaId: string): Promise<void> {
    await tx.media.delete({ where: { id_shopId: { id: mediaId, shopId } } });
  }

  /** Deletes the stored files of a removed item (after its row is gone). */
  deleteFiles(shopId: string, mediaId: string): Promise<void> {
    return this.storage.deletePrefix(mediaPrefix(shopId, mediaId));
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
