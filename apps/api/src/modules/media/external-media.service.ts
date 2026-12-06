import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { TenantTx } from '../../infra/prisma.service';
import { JobsService } from '../jobs';
import { sniffImageType } from './media.service';
import { PRIVATE_STORAGE, type PrivateStorage } from './private-storage';
import { mediaPrefix } from './product-media.service';

/** At most this many bytes per imported image (same limit as an upload, docs/03 §2). */
export const EXTERNAL_IMAGE_MAX_BYTES = 15 * 1024 * 1024;

/**
 * Images the platform imports from a seller's own WooCommerce site (M1.10): stored like an
 * upload, then validated and resized by the worker (MEDIA_PROCESS). `externalId` (the
 * WooCommerce attachment id) keeps a second sync from importing the same image again.
 */
@Injectable()
export class ExternalMediaService {
  constructor(
    @Inject(PRIVATE_STORAGE) private readonly storage: PrivateStorage,
    @Inject(JobsService) private readonly jobs: JobsService,
  ) {}

  /**
   * externalId → media id of a product's images known to WooCommerce (not rejected ones): imports
   * and the generated images the platform pushed there (so a sync does not import them back).
   */
  async byExternalId(
    tx: TenantTx,
    shopId: string,
    productId: string,
  ): Promise<Map<string, string>> {
    const rows = await tx.media.findMany({
      where: {
        shopId,
        // Generated outputs carry no product id; WooCommerce attachment ids are unique per site.
        OR: [{ productId }, { kind: 'GENERATED' }],
        externalId: { not: null },
        status: { notIn: ['REJECTED'] },
      },
      select: { id: true, externalId: true },
    });
    return new Map(rows.flatMap((r) => (r.externalId ? [[r.externalId, r.id] as const] : [])));
  }

  /** Number of a product's images (new imports go after them). */
  async count(tx: TenantTx, shopId: string, productId: string): Promise<number> {
    return tx.media.count({ where: { shopId, productId, kind: 'ORIGINAL' } });
  }

  /**
   * Stores the bytes as a PENDING upload of the product and queues its processing. Returns null
   * when the bytes are not an image the worker accepts (checked again by the worker).
   */
  async importImage(
    tx: TenantTx,
    shopId: string,
    input: {
      productId: string;
      externalId: string;
      data: Buffer;
      position: number;
      colorName: string | null;
      userId: string | null;
    },
  ): Promise<string | null> {
    const type = sniffImageType(input.data);
    if (!type || input.data.length > EXTERNAL_IMAGE_MAX_BYTES) return null;
    const id = randomUUID();
    const storageKey = `${mediaPrefix(shopId, id)}upload`;
    await this.storage.put(storageKey, input.data, type);
    await tx.media.create({
      data: {
        id,
        shopId,
        productId: input.productId,
        colorName: input.colorName,
        kind: 'ORIGINAL',
        status: 'PENDING',
        storageKey,
        width: 0, // set by the worker
        height: 0,
        bytes: input.data.length,
        sha256: '',
        externalId: input.externalId,
        position: input.position,
      },
    });
    const jobId = await this.jobs.enqueueMediaProcess(tx, shopId, id, input.userId);
    await tx.media.update({ where: { id_shopId: { id, shopId } }, data: { jobId } });
    return id;
  }

  /** Usable imported photo of a product by its WooCommerce attachment id (or null). */
  async importedPhoto(
    tx: TenantTx,
    shopId: string,
    productId: string,
    externalId: string,
  ): Promise<{ id: string; status: string } | null> {
    return tx.media.findFirst({
      where: { shopId, productId, externalId, kind: 'ORIGINAL', aiGenerated: false },
      select: { id: true, status: true },
    });
  }

  /** WooCommerce attachment ids of generated images pushed to the shop site. */
  async setExternalIds(
    tx: TenantTx,
    shopId: string,
    pairs: readonly { mediaId: string; externalId: string }[],
  ): Promise<void> {
    for (const p of pairs) {
      await tx.media.updateMany({
        where: { shopId, id: p.mediaId },
        data: { externalId: p.externalId },
      });
    }
  }
}
