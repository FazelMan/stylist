import { Inject, Injectable } from '@nestjs/common';
import { type ProductSizeChart, type VariantInput, isInRange } from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { AnalyticsService } from '../analytics';
import { CatalogSettingsService } from './catalog-settings.service';
import { CategoriesService } from './categories.service';
import { ProductsService } from './products.service';
import { ProvenanceService } from './provenance.service';

/** Where an external product comes from: WooCommerce (M1.10), a feed or the REST API (M2.7). */
export type ExternalSource = 'WOOCOMMERCE' | 'FEED' | 'API';

/** A product read from a seller's own system, already mapped (integrations/*). */
export interface ExternalProduct {
  externalId: string;
  /** date_modified_gmt; an older or equal value than the stored one is stale (Q195). */
  modifiedAt: Date | null;
  title: string;
  description: string | null;
  categoryId: string;
  modelHeightCm: number | null;
  /** WooCommerce status "publish": ACTIVE when the product is ready (Q196). */
  publish: boolean;
  variants: VariantInput[];
  measurements: { size: string; key: string; valueCm: number }[];
  /** Feed's gender; null or left out keeps the stored one (new products: UNISEX). */
  gender?: 'FEMALE' | 'MALE' | 'UNISEX' | null;
  /** Feed's age group says children: KIDS whatever the category (no buyer try-on). */
  kids?: boolean;
  /**
   * The seller's attributes from the feed: written only where the key is empty or holds an AI
   * value; a value the seller set in the panel is kept (CLAUDE.md rule 6).
   */
  attributes?: Record<string, unknown>;
  /**
   * ADR 0076: the seller's size table from their own system (plugin meta `fai_size_chart`).
   * Absent or null leaves the stored table as it is, as with measurements.
   */
  sizeChart?: ProductSizeChart | null;
}

export interface ExternalUpsert {
  productId: string;
  created: boolean;
  stale: boolean;
  /** Measurements dropped: unknown key, unknown size or out of range. */
  droppedMeasurements: number;
}

/**
 * The catalog side of the WooCommerce sync (M1.10): products keyed by (source, externalId),
 * written through the same rules as the panel (variants matrix, provenance, readiness).
 * Measurements from WooCommerce are MERCHANT_DECLARED: the seller typed them in the plugin.
 */
@Injectable()
export class ExternalProductsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(CatalogSettingsService) private readonly settings: CatalogSettingsService,
    @Inject(ProvenanceService) private readonly provenance: ProvenanceService,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
  ) {}

  async upsert(
    shopId: string,
    p: ExternalProduct,
    opts: { skipStale: boolean; source?: ExternalSource; hash?: string },
  ): Promise<ExternalUpsert> {
    const source = opts.source ?? 'WOOCOMMERCE';
    if (p.variants.length === 0)
      throw new DomainError('VALIDATION_FAILED', { fields: ['variants'] });
    const category = await this.categories.get(p.categoryId);
    const ranges = await this.settings.measurementRanges();
    const result = await this.prisma.forShop(shopId, async (tx) => {
      const found = await tx.product.findFirst({
        where: { shopId, source, externalId: p.externalId },
        select: { id: true },
      });
      let current: {
        id: string;
        status: string;
        externalModifiedAt: Date | null;
        externalHash: string | null;
      } | null = null;
      if (found) {
        await tx.$queryRaw`SELECT id FROM products WHERE id = ${found.id} AND "shopId" = ${shopId} FOR UPDATE`;
        current = await tx.product.findUniqueOrThrow({
          where: { id_shopId: { id: found.id, shopId } },
          select: { id: true, status: true, externalModifiedAt: true, externalHash: true },
        });
        if (opts.skipStale && opts.hash && current.externalHash === opts.hash) {
          return { productId: current.id, created: false, stale: true, dropped: 0, status: '' };
        }
        if (
          opts.skipStale &&
          p.modifiedAt &&
          current.externalModifiedAt &&
          p.modifiedAt.getTime() <= current.externalModifiedAt.getTime()
        ) {
          return { productId: current.id, created: false, stale: true, dropped: 0, status: '' };
        }
      }
      const data = {
        title: p.title,
        description: p.description,
        categoryId: p.categoryId,
        ageGroup:
          p.kids || p.categoryId.startsWith('kids') ? ('KIDS' as const) : ('ADULT' as const),
        modelHeightCm: p.modelHeightCm,
        externalModifiedAt: p.modifiedAt ?? current?.externalModifiedAt ?? null,
        ...(p.gender ? { gender: p.gender } : {}),
        ...(opts.hash ? { externalHash: opts.hash } : {}),
        ...(p.sizeChart ? { sizeChart: p.sizeChart as unknown as Prisma.InputJsonValue } : {}),
      };
      let productId: string;
      if (current) {
        productId = current.id;
        await tx.product.update({ where: { id_shopId: { id: productId, shopId } }, data });
      } else {
        const created = await tx.product.create({
          data: {
            ...data,
            shopId,
            source,
            externalId: p.externalId,
            gender: p.gender ?? 'UNISEX',
            status: 'DRAFT',
          },
          select: { id: true },
        });
        productId = created.id;
      }
      await this.products.writeVariants(tx, shopId, productId, p.variants);
      const sizes = new Set(p.variants.map((v) => v.size));
      const valid = p.measurements.filter(
        (m) =>
          category.measurementKeys.includes(m.key) &&
          sizes.has(m.size) &&
          isInRange(ranges, m.key, m.valueCm),
      );
      // No measurements in WooCommerce leaves the stored ones as they are.
      if (valid.length > 0) {
        await this.provenance.replaceMerchantMeasurements(
          tx,
          shopId,
          productId,
          category.measurementKeys,
          valid,
          'MERCHANT_DECLARED',
        );
      }
      if (p.attributes && Object.keys(p.attributes).length > 0) {
        await this.provenance.importMerchantAttributes(tx, shopId, productId, p.attributes);
      }
      await this.products.touch(tx, shopId, productId);
      return {
        productId,
        created: !current,
        stale: false,
        dropped: p.measurements.length - valid.length,
        status: current?.status ?? 'DRAFT',
      };
    });
    if (!result.stale) {
      await this.applyStatus(shopId, result.productId, result.status, p);
      if (result.created) {
        await this.analytics.track(
          'product.created',
          { shopId },
          { productId: result.productId, categoryId: p.categoryId },
        );
      }
    }
    return {
      productId: result.productId,
      created: result.created,
      stale: result.stale,
      droppedMeasurements: result.dropped,
    };
  }

  /** Q196: publish → ACTIVE when ready (else DRAFT until a later sync); otherwise DRAFT. */
  private async applyStatus(
    shopId: string,
    productId: string,
    status: string,
    p: ExternalProduct,
  ): Promise<void> {
    const available = p.variants.some((v) => v.isAvailable);
    if (p.publish && available && status !== 'ACTIVE') {
      try {
        await this.products.update(shopId, productId, { status: 'ACTIVE' });
        return;
      } catch (err) {
        if (!(err instanceof DomainError && err.code === 'PRODUCT_NOT_READY')) throw err;
      }
      if (status === 'ARCHIVED') await this.products.update(shopId, productId, { status: 'DRAFT' });
      return;
    }
    if ((!p.publish || !available) && status !== 'DRAFT') {
      await this.products.update(shopId, productId, { status: 'DRAFT' });
    }
  }

  /** Deleted or trashed in WooCommerce: soft delete (ARCHIVED). Returns false if unknown. */
  async archive(
    shopId: string,
    externalId: string,
    modifiedAt: Date | null,
    source: ExternalSource = 'WOOCOMMERCE',
  ): Promise<boolean> {
    const row = await this.find(shopId, externalId, source);
    if (!row) return false;
    if (row.status !== 'ARCHIVED') await this.products.archive(shopId, row.id);
    if (modifiedAt) {
      await this.prisma.forShop(shopId, (tx) =>
        tx.product.update({
          where: { id_shopId: { id: row.id, shopId } },
          data: { externalModifiedAt: modifiedAt },
        }),
      );
    }
    return true;
  }

  /** After a complete full sync: products no longer in WooCommerce become ARCHIVED. */
  async archiveMissing(
    shopId: string,
    seen: ReadonlySet<string>,
    source: ExternalSource = 'WOOCOMMERCE',
  ): Promise<number> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.product.findMany({
        where: { shopId, source, status: { not: 'ARCHIVED' } },
        select: { id: true, externalId: true },
      }),
    );
    let archived = 0;
    for (const r of rows) {
      if (r.externalId && !seen.has(r.externalId)) {
        await this.products.archive(shopId, r.id);
        archived++;
      }
    }
    return archived;
  }

  async find(
    shopId: string,
    externalId: string,
    source: ExternalSource = 'WOOCOMMERCE',
  ): Promise<{ id: string; status: string; externalModifiedAt: Date | null } | null> {
    return this.prisma.forShop(shopId, (tx) =>
      tx.product.findFirst({
        where: { shopId, source, externalId },
        select: { id: true, status: true, externalModifiedAt: true },
      }),
    );
  }

  /** WooCommerce ids → platform ids (unknown ids are left out). */
  async productIds(shopId: string, externalIds: readonly string[]): Promise<Map<string, string>> {
    if (externalIds.length === 0) return new Map();
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.product.findMany({
        where: { shopId, source: 'WOOCOMMERCE', externalId: { in: [...externalIds] } },
        select: { id: true, externalId: true },
      }),
    );
    return new Map(rows.flatMap((r) => (r.externalId ? [[r.externalId, r.id] as const] : [])));
  }

  /** externalId → stored date_modified of the shop's WooCommerce products (full sync, Q195). */
  async modifiedAtMap(shopId: string): Promise<Map<string, Date | null>> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.product.findMany({
        where: { shopId, source: 'WOOCOMMERCE' },
        select: { externalId: true, externalModifiedAt: true },
      }),
    );
    return new Map(
      rows.flatMap((r) => (r.externalId ? [[r.externalId, r.externalModifiedAt] as const] : [])),
    );
  }

  /** Platform ids → WooCommerce ids (products not from WooCommerce are left out). */
  async externalIds(shopId: string, productIds: readonly string[]): Promise<Map<string, string>> {
    if (productIds.length === 0) return new Map();
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.product.findMany({
        where: { shopId, source: 'WOOCOMMERCE', id: { in: [...productIds] } },
        select: { id: true, externalId: true },
      }),
    );
    return new Map(rows.flatMap((r) => (r.externalId ? [[r.id, r.externalId] as const] : [])));
  }

  /** All linked products (the plugin's bulk action maps its ids with this). */
  async links(shopId: string): Promise<{ externalId: string; productId: string }[]> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.product.findMany({
        where: { shopId, source: 'WOOCOMMERCE', externalId: { not: null } },
        select: { id: true, externalId: true },
        orderBy: { createdAt: 'asc' },
      }),
    );
    return rows.flatMap((r) =>
      r.externalId ? [{ externalId: r.externalId, productId: r.id }] : [],
    );
  }

  /**
   * Feed products the seller's feed lists as available but that were not ready when written
   * (their images were still processing): ACTIVE as soon as they are ready (M2.7).
   */
  async activateReady(shopId: string, source: ExternalSource): Promise<number> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.product.findMany({
        where: { shopId, source, status: 'DRAFT', variants: { some: { isAvailable: true } } },
        select: { id: true },
        take: 500,
      }),
    );
    let activated = 0;
    for (const r of rows) {
      try {
        await this.products.update(shopId, r.id, { status: 'ACTIVE' });
        activated++;
      } catch (err) {
        if (!(err instanceof DomainError && err.code === 'PRODUCT_NOT_READY')) throw err;
      }
    }
    return activated;
  }

  /** Marks a product made through the REST API with the seller's own id (M2.7). */
  async linkApiProduct(shopId: string, productId: string, externalId: string): Promise<void> {
    await this.prisma.forShop(shopId, async (tx) => {
      const taken = await tx.product.findFirst({
        where: { shopId, source: 'API', externalId, id: { not: productId } },
        select: { id: true },
      });
      if (taken) throw new DomainError('PRODUCT_EXTERNAL_ID_TAKEN');
      await tx.product.update({
        where: { id_shopId: { id: productId, shopId } },
        data: { source: 'API', externalId },
      });
    });
  }

  /** Source and seller id of some products (REST API views). */
  async origins(
    shopId: string,
    productIds: readonly string[],
  ): Promise<
    Map<string, { source: string; externalId: string | null; status: string; updatedAt: Date }>
  > {
    if (productIds.length === 0) return new Map();
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.product.findMany({
        where: { shopId, id: { in: [...productIds] } },
        select: { id: true, source: true, externalId: true, status: true, updatedAt: true },
      }),
    );
    return new Map(
      rows.map((r) => [
        r.id,
        { source: r.source, externalId: r.externalId, status: r.status, updatedAt: r.updatedAt },
      ]),
    );
  }

  /** A product by the seller's own id: an API or feed product first, then a SKU (widget, M2.7). */
  async resolveRef(shopId: string, ref: string): Promise<string | null> {
    return this.prisma.forShop(shopId, async (tx) => {
      const byExternal = await tx.product.findFirst({
        where: { shopId, externalId: ref, source: { in: ['API', 'FEED', 'WOOCOMMERCE'] } },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      if (byExternal) return byExternal.id;
      const byId = await tx.product.findFirst({ where: { shopId, id: ref }, select: { id: true } });
      if (byId) return byId.id;
      const bySku = await tx.variant.findFirst({
        where: { shopId, sku: ref },
        select: { productId: true },
      });
      return bySku?.productId ?? null;
    });
  }
}
