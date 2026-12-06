import { Inject, Injectable } from '@nestjs/common';
import type {
  GarmentPhotoBody,
  GarmentPhotoView,
  PhotoshootSpecBody,
  PhotoshootSpecView,
} from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { ProductsService } from '../catalog';
import { StudioMediaService } from '../media';

const ROLE_ORDER = { FRONT: 0, BACK: 1, DETAIL: 2, COLOR_REFERENCE: 3 } as const;

/** A garment photo with its image row, for preflight (M1.7 الف task 1). */
export interface GarmentPhotoRow {
  id: string;
  role: GarmentPhotoView['role'];
  mediaId: string;
  colorName: string | null;
  colorTarget: string | null;
  width: number;
  height: number;
  usable: boolean;
}

/**
 * Inputs of the virtual photoshoot per product (docs/08 §1.1): photos with a role (front, back,
 * detail, colour reference), knit type and thickness, and the size the model wears. The size is
 * the product's own `modelWearsSize` (catalog); stretch is the product's `stretch` attribute.
 */
@Injectable()
export class GarmentSpecService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(StudioMediaService) private readonly media: StudioMediaService,
  ) {}

  view(shopId: string, productId: string): Promise<PhotoshootSpecView> {
    return this.prisma.forShop(shopId, (tx) => this.viewIn(tx, shopId, productId));
  }

  async addPhoto(
    shopId: string,
    productId: string,
    body: GarmentPhotoBody,
  ): Promise<PhotoshootSpecView> {
    return this.prisma.forShop(shopId, async (tx) => {
      await this.products.mustFind(tx, shopId, productId);
      const media = await this.media.find(tx, shopId, body.mediaId);
      const usable =
        media !== null &&
        media.productId === productId &&
        media.kind === 'ORIGINAL' &&
        !media.aiGenerated &&
        (media.status === 'APPROVED' || media.status === 'PUBLISHED');
      if (!usable) throw new DomainError('GARMENT_PHOTO_MEDIA_INVALID');
      if (body.colorName !== null) {
        const colors = await this.products.colorNames(tx, shopId, productId);
        if (!colors.has(body.colorName)) throw new DomainError('MEDIA_COLOR_UNKNOWN');
      }
      const same = await tx.garmentPhoto.findFirst({
        where: { shopId, productId, mediaId: body.mediaId, role: body.role },
        select: { id: true },
      });
      if (same) {
        await tx.garmentPhoto.update({
          where: { id: same.id, shopId },
          data: { colorName: body.colorName, colorTarget: body.colorTarget },
        });
      } else {
        await tx.garmentPhoto.create({
          data: {
            shopId,
            productId,
            mediaId: body.mediaId,
            role: body.role,
            colorName: body.colorName,
            colorTarget: body.colorTarget,
          },
        });
      }
      return this.viewIn(tx, shopId, productId);
    });
  }

  async removePhoto(
    shopId: string,
    productId: string,
    photoId: string,
  ): Promise<PhotoshootSpecView> {
    return this.prisma.forShop(shopId, async (tx) => {
      const { count } = await tx.garmentPhoto.deleteMany({
        where: { id: photoId, shopId, productId },
      });
      if (count === 0) throw new DomainError('GARMENT_PHOTO_NOT_FOUND');
      return this.viewIn(tx, shopId, productId);
    });
  }

  async putSpec(
    shopId: string,
    productId: string,
    body: PhotoshootSpecBody,
  ): Promise<PhotoshootSpecView> {
    await this.prisma.forShop(shopId, async (tx) => {
      const product = await this.products.view(tx, shopId, productId);
      if (!product.variants.some((v) => v.size === body.modelWearsSize)) {
        throw new DomainError('PHOTOSHOOT_SIZE_UNKNOWN');
      }
      await tx.photoshootSpec.upsert({
        where: { productId_shopId: { productId, shopId } },
        create: { shopId, productId, knitType: body.knitType, thickness: body.thickness },
        update: { knitType: body.knitType, thickness: body.thickness },
      });
    });
    // The model's size is the catalog's own field (also used by the storefront, M1.4).
    await this.products.update(shopId, productId, { modelWearsSize: body.modelWearsSize });
    return this.view(shopId, productId);
  }

  /** Knit type and thickness of a product, or null when not entered yet. */
  async specOf(tx: TenantTx, shopId: string, productId: string) {
    return tx.photoshootSpec.findUnique({
      where: { productId_shopId: { productId, shopId } },
      select: { knitType: true, thickness: true },
    });
  }

  /** Garment photos whose image is still an approved product image of this product. */
  async photosOf(tx: TenantTx, shopId: string, productId: string): Promise<GarmentPhotoRow[]> {
    const photos = await tx.garmentPhoto.findMany({
      where: { shopId, productId },
      orderBy: { id: 'asc' },
      select: { id: true, role: true, mediaId: true, colorName: true, colorTarget: true },
    });
    const rows = new Map(
      (
        await this.media.rows(
          tx,
          shopId,
          photos.map((p) => p.mediaId),
        )
      ).map((r) => [r.id, r]),
    );
    return photos
      .map((p) => {
        const row = rows.get(p.mediaId);
        const usable =
          row !== undefined &&
          row.productId === productId &&
          (row.status === 'APPROVED' || row.status === 'PUBLISHED');
        return { ...p, width: row?.width ?? 0, height: row?.height ?? 0, usable };
      })
      .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
  }

  private async viewIn(
    tx: TenantTx,
    shopId: string,
    productId: string,
  ): Promise<PhotoshootSpecView> {
    const product = await this.products.view(tx, shopId, productId);
    const spec = await this.specOf(tx, shopId, productId);
    const photos = (await this.photosOf(tx, shopId, productId)).filter((p) => p.usable);
    const rows = new Map(
      (
        await this.media.rows(
          tx,
          shopId,
          photos.map((p) => p.mediaId),
        )
      ).map((r) => [r.id, r]),
    );
    const views: GarmentPhotoView[] = [];
    for (const p of photos) {
      const row = rows.get(p.mediaId);
      if (!row) continue;
      views.push({
        id: p.id,
        role: p.role,
        mediaId: p.mediaId,
        url: await this.media.imageUrl(row),
        width: p.width,
        height: p.height,
        colorName: p.colorName,
        colorTarget: p.colorTarget,
      });
    }
    return {
      productId,
      knitType: spec?.knitType ?? null,
      thickness: spec?.thickness ?? null,
      modelWearsSize: product.modelWearsSize,
      sizes: [...new Set(product.variants.map((v) => v.size))],
      photos: views,
    };
  }
}
