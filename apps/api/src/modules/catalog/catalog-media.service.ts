import { Inject, Injectable } from '@nestjs/common';
import { MEDIA_MAX_BYTES, type MediaView, patchMediaBody, uploadUrlBody } from '@stylist/contracts';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { type MediaRow, ProductMediaService } from '../media';
import { ProductsService } from './products.service';

/**
 * Product images (task 4): signed upload, confirmation that queues the worker, order, color and
 * product assignment. The `media` rows belong to the media module; this service checks the
 * catalog side (product of this shop, color of its variants, ACTIVE products stay ready).
 */
@Injectable()
export class CatalogMediaService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ProductMediaService) private readonly media: ProductMediaService,
    @Inject(ProductsService) private readonly products: ProductsService,
  ) {}

  async createUploadUrl(shopId: string, input: z.output<typeof uploadUrlBody>) {
    const row = await this.prisma.forShop(shopId, async (tx) => {
      // Locks the product row: concurrent uploads to one product get distinct, ordered positions.
      if (input.productId) await this.products.lockForUpdate(tx, shopId, input.productId);
      return this.media.createPending(tx, shopId, input);
    });
    const signed = await this.media.presignUpload(row, input.contentType);
    return {
      mediaId: row.id,
      uploadUrl: signed.url,
      method: 'PUT' as const,
      headers: signed.headers,
      expiresAt: signed.expiresAt.toISOString(),
    };
  }

  /** The browser finished the PUT: queue processing once (repeated calls return the same item). */
  async complete(shopId: string, mediaId: string, userId: string): Promise<MediaView> {
    const row = await this.prisma.forShop(shopId, (tx) => this.mustFind(tx, shopId, mediaId));
    if (row.status === 'PENDING' && row.jobId === null) {
      const size = await this.media.uploadedSize(row);
      if (size === null) throw new DomainError('MEDIA_NOT_UPLOADED');
      if (size > MEDIA_MAX_BYTES) throw new DomainError('MEDIA_TOO_LARGE');
    }
    return this.prisma.forShop(shopId, async (tx) => {
      // Row lock: two concurrent completes queue one job.
      await tx.$queryRaw`SELECT id FROM media WHERE id = ${mediaId} AND "shopId" = ${shopId} FOR UPDATE`;
      let current = await this.mustFind(tx, shopId, mediaId);
      if (current.status === 'PENDING' && current.jobId === null) {
        current = await this.media.queueProcessing(tx, current, userId);
      }
      return this.one(tx, shopId, current);
    });
  }

  async get(shopId: string, mediaId: string): Promise<MediaView> {
    return this.prisma.forShop(shopId, async (tx) =>
      this.one(tx, shopId, await this.mustFind(tx, shopId, mediaId)),
    );
  }

  async patch(
    shopId: string,
    mediaId: string,
    input: z.output<typeof patchMediaBody>,
  ): Promise<MediaView> {
    return this.prisma.forShop(shopId, async (tx) => {
      const row = await this.mustFind(tx, shopId, mediaId);
      const productId = input.productId === undefined ? row.productId : input.productId;
      // Locks the product row: concurrent uploads to one product get distinct, ordered positions.
      if (input.productId) await this.products.lockForUpdate(tx, shopId, input.productId);
      // A color must name one of the target product's variants; moving resets an unknown color.
      let colorName = input.colorName === undefined ? row.colorName : input.colorName;
      if (colorName !== null) {
        const colors = productId
          ? await this.products.colorNames(tx, shopId, productId)
          : new Set();
        if (!colors.has(colorName)) {
          if (input.colorName !== undefined) throw new DomainError('MEDIA_COLOR_UNKNOWN');
          colorName = null;
        }
      }
      const updated = await this.media.update(tx, shopId, mediaId, {
        position: input.position,
        colorName,
        productId,
      });
      if (row.productId && row.productId !== productId) {
        await this.keepReady(tx, shopId, row.productId);
      }
      return this.one(tx, shopId, updated);
    });
  }

  async remove(shopId: string, mediaId: string): Promise<void> {
    await this.prisma.forShop(shopId, async (tx) => {
      const row = await this.mustFind(tx, shopId, mediaId);
      await this.media.remove(tx, shopId, mediaId);
      if (row.productId) await this.keepReady(tx, shopId, row.productId);
    });
    await this.media.deleteFiles(shopId, mediaId);
  }

  /** An ACTIVE product must keep an approved image (M1.3 rule). */
  private async keepReady(tx: TenantTx, shopId: string, productId: string): Promise<void> {
    const product = await this.products.mustFind(tx, shopId, productId);
    if (product.status === 'ACTIVE') await this.products.assertReady(tx, shopId, productId);
  }

  private async mustFind(tx: TenantTx, shopId: string, mediaId: string): Promise<MediaRow> {
    const row = await this.media.find(tx, shopId, mediaId);
    if (!row || row.kind !== 'ORIGINAL') throw new DomainError('MEDIA_NOT_FOUND');
    return row;
  }

  private async one(tx: TenantTx, shopId: string, row: MediaRow): Promise<MediaView> {
    const [view] = await this.media.views(tx, shopId, [row]);
    if (!view) throw new DomainError('MEDIA_NOT_FOUND');
    return view;
  }
}
