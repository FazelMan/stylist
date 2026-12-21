import { Inject, Injectable, forwardRef } from '@nestjs/common';
import {
  type CategoryView,
  type ProductListItem,
  type ProductView,
  type VariantInput,
  computeHealth,
  createProductBody,
  isInRange,
  isSizeVerified,
  measurementWarnings,
  productListQuery,
  putMeasurementsBody,
  readSizeChart,
  sizeRank,
  sizeSystemOf,
  updateProductBody,
  variantKey,
} from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { AnalyticsService } from '../analytics';
import { type MediaRow, ProductMediaService } from '../media';
// Direct file import: the storefront and catalog modules import each other (forwardRef).
import { OrderIntentsService } from '../storefront';
import { CatalogSettingsService } from './catalog-settings.service';
import { CategoriesService } from './categories.service';
import { ProvenanceService } from './provenance.service';

export type CreateProductInput = z.output<typeof createProductBody>;
export type UpdateProductInput = z.output<typeof updateProductBody>;
export type ProductListQuery = z.output<typeof productListQuery>;
export type MeasurementsInput = z.output<typeof putMeasurementsBody>;

const INCLUDE = {
  variants: true,
  attributes: true,
  measurements: true,
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof INCLUDE }>;

const toNumber = (d: { toString(): string }): number => Number(d.toString());

const isShown = (m: MediaRow) => m.status === 'APPROVED' || m.status === 'PUBLISHED';

/** Products, variants, measurements and attributes of one shop (docs phase-1 M1.3). */
// The catalog and storefront modules import each other (Decision Q68). Decorator metadata would
// read the class as soon as this file loads, before the other module has finished loading (it
// crashes under tsx), so the parameter is typed through an alias and the class itself is read only
// lazily, inside forwardRef.
type OrderIntents = InstanceType<typeof OrderIntentsService>;

export interface AiAttributeDecision {
  key: string;
  aiValue: unknown;
  merchantValue: unknown;
}
export type AiAttributeHandler = (
  shopId: string,
  productId: string,
  decided: readonly AiAttributeDecision[],
) => Promise<void>;

@Injectable()
export class ProductsService {
  private readonly aiAttributeHandlers: AiAttributeHandler[] = [];

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(CatalogSettingsService) private readonly settings: CatalogSettingsService,
    @Inject(ProvenanceService) private readonly provenance: ProvenanceService,
    @Inject(ProductMediaService) private readonly media: ProductMediaService,
    // See the note above the class.
    @Inject(forwardRef(() => OrderIntentsService))
    private readonly orderIntents: OrderIntents,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
  ) {}

  async create(shopId: string, input: CreateProductInput): Promise<ProductView> {
    await this.categories.get(input.categoryId);
    const view = await this.prisma.forShop(shopId, async (tx) => {
      const p = await tx.product.create({ data: { shopId, ...input }, select: { id: true } });
      return this.view(tx, shopId, p.id);
    });
    await this.analytics.track(
      'product.created',
      { shopId },
      { productId: view.id, categoryId: input.categoryId },
    );
    return view;
  }

  /** Number of products per status (central console shop page, M1.11). */
  async countsByStatus(
    shopId: string,
  ): Promise<{ DRAFT: number; ACTIVE: number; ARCHIVED: number }> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.product.groupBy({ by: ['status'], where: { shopId }, _count: { _all: true } }),
    );
    const n = (s: string) => rows.find((r) => r.status === s)?._count._all ?? 0;
    return { DRAFT: n('DRAFT'), ACTIVE: n('ACTIVE'), ARCHIVED: n('ARCHIVED') };
  }

  async get(shopId: string, productId: string): Promise<ProductView> {
    return this.prisma.forShop(shopId, (tx) => this.view(tx, shopId, productId));
  }

  async update(shopId: string, productId: string, input: UpdateProductInput): Promise<ProductView> {
    if (input.categoryId !== undefined) await this.categories.get(input.categoryId);
    let unpublished: string[] = [];
    const view = await this.media.withPublishRollback(shopId, (onWritten) =>
      this.prisma.forShop(shopId, async (tx) => {
        // Row lock: the worker reads the status under FOR SHARE when it approves an image, so an
        // image is never left unpublished on an ACTIVE product (Decision Q73).
        const current = await this.lockForUpdate(tx, shopId, productId);
        const next = input.status ?? current.status;
        if (next === 'ACTIVE' && current.status !== 'ACTIVE') {
          await this.assertReady(tx, shopId, productId);
        }
        await tx.product.update({ where: { id_shopId: { id: productId, shopId } }, data: input });
        if (next !== current.status) {
          const rows = await this.media.listForProducts(tx, shopId, [productId]);
          if (next === 'ACTIVE') await this.media.publish(tx, shopId, rows, onWritten);
          else unpublished = await this.media.unpublish(tx, shopId, rows);
        }
        return this.view(tx, shopId, productId);
      }),
    );
    await this.media.deletePublicFiles(shopId, unpublished);
    return view;
  }

  /** Soft delete (docs/02 §4): the product becomes ARCHIVED. */
  async archive(shopId: string, productId: string): Promise<ProductView> {
    return this.update(shopId, productId, { status: 'ARCHIVED' });
  }

  async list(
    shopId: string,
    query: ProductListQuery,
  ): Promise<{ items: ProductListItem[]; nextCursor: string | null }> {
    const where: Prisma.ProductWhereInput = { shopId };
    // Archived products are listed only when asked for.
    where.status = query.status ?? { not: 'ARCHIVED' };
    if (query.q) where.title = { contains: query.q, mode: 'insensitive' };
    if (query.categoryId) {
      where.OR = [
        { categoryId: query.categoryId },
        { categoryId: { startsWith: `${query.categoryId}.` } },
      ];
    }
    const orderBy: Prisma.ProductOrderByWithRelationInput[] = {
      newest: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
      oldest: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
      title: [{ title: 'asc' as const }, { id: 'asc' as const }],
      updated: [{ updatedAt: 'desc' as const }, { id: 'desc' as const }],
    }[query.sort];

    const [categories, weights] = await Promise.all([
      this.categories.all(),
      this.settings.healthWeights(),
    ]);
    const byId = new Map(categories.map((c) => [c.id, c]));
    return this.prisma.forShop(shopId, async (tx) => {
      const rows = await tx.product.findMany({
        where: { ...where, shopId },
        include: INCLUDE,
        orderBy,
        take: query.limit + 1,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      });
      const page = rows.slice(0, query.limit);
      const media = await this.media.listForProducts(
        tx,
        shopId,
        page.map((p) => p.id),
      );
      const items = await Promise.all(
        page.map(async (p) => {
          const own = media.filter((m) => m.productId === p.id && isShown(m));
          const available = p.variants.filter((v) => v.isAvailable);
          const min = available.reduce<bigint | null>(
            (acc, v) => (acc === null || v.priceRial < acc ? v.priceRial : acc),
            null,
          );
          const category = byId.get(p.categoryId);
          const first = own[0];
          return {
            id: p.id,
            title: p.title,
            categoryId: p.categoryId,
            status: p.status,
            variantCount: p.variants.length,
            minPriceRial: min === null ? null : min.toString(),
            thumbUrl: first ? await this.media.thumbUrl(first) : null,
            healthScore: category ? this.health(p, category, own, weights).score : 0,
            hasSizeChart: p.sizeChart !== null,
            updatedAt: p.updatedAt.toISOString(),
          };
        }),
      );
      const last = page.at(-1);
      return { items, nextCursor: rows.length > query.limit && last ? last.id : null };
    });
  }

  /** Full matrix (Decision Q68): upsert by color × size; ids of kept variants do not change. */
  async putVariants(
    shopId: string,
    productId: string,
    variants: VariantInput[],
  ): Promise<ProductView> {
    return this.prisma.forShop(shopId, async (tx) => {
      const product = await this.mustFind(tx, shopId, productId);
      await this.writeVariants(tx, shopId, productId, variants);
      if (product.status === 'ACTIVE' && !variants.some((v) => v.isAvailable)) {
        throw new DomainError('PRODUCT_NOT_READY');
      }
      await this.touch(tx, shopId, productId);
      return this.view(tx, shopId, productId);
    });
  }

  /** The variant matrix in the caller's transaction (putVariants and the WooCommerce import). */
  async writeVariants(
    tx: TenantTx,
    shopId: string,
    productId: string,
    variants: readonly VariantInput[],
  ): Promise<void> {
    const existing = await tx.variant.findMany({ where: { shopId, productId } });
    const byKey = new Map(existing.map((v) => [variantKey(v.colorName, v.size), v]));
    const kept = new Set<string>();
    for (const v of variants) {
      const data = {
        colorName: v.colorName,
        colorHex: v.colorHex,
        size: v.size,
        sizeSystem: v.sizeSystem ?? sizeSystemOf(v.size),
        priceRial: v.priceRial,
        compareAtRial: v.compareAtRial,
        stock: v.stock,
        isAvailable: v.isAvailable,
        sku: v.sku,
      };
      const cur = byKey.get(variantKey(v.colorName, v.size));
      if (cur) {
        kept.add(cur.id);
        await tx.variant.update({ where: { id_shopId: { id: cur.id, shopId } }, data });
      } else {
        await tx.variant.create({ data: { ...data, shopId, productId } });
      }
    }
    const removed = existing.filter((v) => !kept.has(v.id)).map((v) => v.id);
    const referenced = await this.orderIntents.referencedVariantIds(tx, shopId, removed);
    if (referenced.size > 0) {
      await tx.variant.updateMany({
        where: { shopId, id: { in: [...referenced] } },
        data: { isAvailable: false },
      });
    }
    const deletable = removed.filter((id) => !referenced.has(id));
    if (deletable.length > 0) {
      await tx.variant.deleteMany({ where: { shopId, id: { in: deletable } } });
    }
  }

  /** Measurement table (task 3): keys of the current category, sizes of the product's variants. */
  async putMeasurements(
    shopId: string,
    productId: string,
    input: MeasurementsInput,
  ): Promise<ProductView> {
    const ranges = await this.settings.measurementRanges();
    // Assigned inside the transaction callback, which TypeScript does not follow.
    let completedIn = null as string | null;
    const view = await this.prisma.forShop(shopId, async (tx) => {
      const product = await this.mustFind(tx, shopId, productId);
      const category = await this.categories.get(product.categoryId);
      const sizes = new Set(
        (await tx.variant.findMany({ where: { shopId, productId }, select: { size: true } })).map(
          (v) => v.size,
        ),
      );
      input.values.forEach((m, i) => {
        if (!category.measurementKeys.includes(m.key)) {
          throw new DomainError('MEASUREMENT_KEY_INVALID', { fields: [`values.${String(i)}.key`] });
        }
        if (!sizes.has(m.size)) {
          throw new DomainError('MEASUREMENT_SIZE_UNKNOWN', {
            fields: [`values.${String(i)}.size`],
          });
        }
        if (!isInRange(ranges, m.key, m.valueCm)) {
          throw new DomainError('MEASUREMENT_OUT_OF_RANGE', {
            fields: [`values.${String(i)}.valueCm`],
            key: m.key,
            size: m.size,
            range: ranges[m.key],
          });
        }
      });
      await this.provenance.replaceMerchantMeasurements(
        tx,
        shopId,
        productId,
        category.measurementKeys,
        input.values,
        input.measured ? 'MERCHANT_MEASURED' : 'MERCHANT_DECLARED',
      );
      await this.touch(tx, shopId, productId);
      // Complete = every measurement key of the category for every size (docs/06 §6).
      const given = new Set(input.values.map((m) => `${m.key}|${m.size}`));
      const complete =
        sizes.size > 0 &&
        category.measurementKeys.every((k) => [...sizes].every((sz) => given.has(`${k}|${sz}`)));
      if (complete) completedIn = product.categoryId;
      return this.view(tx, shopId, productId);
    });
    if (completedIn !== null) {
      await this.analytics.track(
        'product.measurements_completed',
        { shopId },
        { productId, categoryId: completedIn },
      );
    }
    return view;
  }

  /** Merchant confirms or corrects attributes (MERCHANT_DECLARED). */
  async putAttributes(
    shopId: string,
    productId: string,
    attributes: Readonly<Record<string, unknown>>,
  ): Promise<ProductView> {
    let decided: AiAttributeDecision[] = [];
    const view = await this.prisma.forShop(shopId, async (tx) => {
      await this.mustFind(tx, shopId, productId);
      decided = await this.provenance.setMerchantAttributes(tx, shopId, productId, attributes);
      await this.touch(tx, shopId, productId);
      return this.view(tx, shopId, productId);
    });
    // After commit: feedback on AI suggestions never blocks the merchant's save.
    if (decided.length > 0) {
      for (const handler of this.aiAttributeHandlers) {
        await handler(shopId, productId, decided).catch(() => undefined);
      }
    }
    return view;
  }

  /** The enrichment service records the merchant's decisions on AI values (M1.8). */
  onAiAttributesChanged(handler: AiAttributeHandler): void {
    this.aiAttributeHandlers.push(handler);
  }

  // ---------- used by the media and CSV services of this module ----------

  /** Titles of some products of this shop (try-on history, M2.6). */
  async titles(tx: TenantTx, shopId: string, ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await tx.product.findMany({
      where: { shopId, id: { in: [...ids] } },
      select: { id: true, title: true },
    });
    return new Map(rows.map((r) => [r.id, r.title]));
  }

  /** M3.3: category and sizes of products (the size model pools by category). */
  async sizingBriefs(
    tx: TenantTx,
    shopId: string,
    ids: readonly string[],
  ): Promise<Map<string, { title: string; categoryId: string; sizes: string[] }>> {
    if (ids.length === 0) return new Map();
    const rows = await tx.product.findMany({
      where: { shopId, id: { in: [...ids] } },
      select: { id: true, title: true, categoryId: true, variants: { select: { size: true } } },
    });
    return new Map(
      rows.map((r) => [
        r.id,
        {
          title: r.title,
          categoryId: r.categoryId,
          sizes: [...new Set(r.variants.map((v) => v.size))],
        },
      ]),
    );
  }

  /** M3.3: products of the shop in one category (the pool of the size model). */
  async idsInCategory(tx: TenantTx, shopId: string, categoryId: string): Promise<string[]> {
    const rows = await tx.product.findMany({
      where: { shopId, categoryId },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async mustFind(tx: TenantTx, shopId: string, productId: string) {
    const p = await tx.product.findUnique({
      where: { id_shopId: { id: productId, shopId } },
      select: { id: true, status: true, categoryId: true },
    });
    if (!p) throw new DomainError('PRODUCT_NOT_FOUND');
    return p;
  }

  /** mustFind under a row lock (FOR UPDATE) held until the transaction ends. */
  async lockForUpdate(tx: TenantTx, shopId: string, productId: string) {
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId} AND "shopId" = ${shopId} FOR UPDATE`;
    return this.mustFind(tx, shopId, productId);
  }

  /** Distinct color names of the product's variants (an image's color must be one of them). */
  async colorNames(tx: TenantTx, shopId: string, productId: string): Promise<Set<string>> {
    const rows = await tx.variant.findMany({
      where: { shopId, productId },
      select: { colorName: true },
      distinct: ['colorName'],
    });
    return new Set(rows.map((r) => r.colorName));
  }

  /** M1.3 rule: ACTIVE needs an available variant and an approved image. */
  async assertReady(tx: TenantTx, shopId: string, productId: string): Promise<void> {
    const variants = await tx.variant.count({ where: { shopId, productId, isAvailable: true } });
    const images = (await this.media.listForProducts(tx, shopId, [productId])).filter(isShown);
    if (variants === 0 || images.length === 0) throw new DomainError('PRODUCT_NOT_READY');
  }

  async touch(tx: TenantTx, shopId: string, productId: string): Promise<void> {
    await tx.product.update({
      where: { id_shopId: { id: productId, shopId } },
      data: { updatedAt: new Date() },
    });
  }

  async view(tx: TenantTx, shopId: string, productId: string): Promise<ProductView> {
    const p = await tx.product.findUnique({
      where: { id_shopId: { id: productId, shopId } },
      include: INCLUDE,
    });
    if (!p) throw new DomainError('PRODUCT_NOT_FOUND');
    // One query at a time inside a transaction (a pg connection runs queries serially).
    const category = await this.categories.get(p.categoryId);
    const weights = await this.settings.healthWeights();
    const mediaRows = await this.media.listForProducts(tx, shopId, [productId]);
    const media = await this.media.views(tx, shopId, mediaRows);
    const keys = new Set(category.measurementKeys);
    const visible = p.measurements.filter((m) => keys.has(m.key));
    const hidden = [...new Set(p.measurements.filter((m) => !keys.has(m.key)).map((m) => m.key))];
    const cells = visible.map((m) => ({ size: m.size, key: m.key, valueCm: toNumber(m.valueCm) }));
    const activeSizes = [...new Set(p.variants.filter((v) => v.isAvailable).map((v) => v.size))];
    const variants = [...p.variants].sort(
      (a, b) =>
        a.colorName.localeCompare(b.colorName, 'fa') ||
        (sizeRank(a.size) ?? 1e9) - (sizeRank(b.size) ?? 1e9) ||
        a.size.localeCompare(b.size),
    );
    return {
      id: p.id,
      title: p.title,
      description: p.description,
      categoryId: p.categoryId,
      gender: p.gender,
      ageGroup: p.ageGroup,
      status: p.status,
      modelHeightCm: p.modelHeightCm,
      modelWearsSize: p.modelWearsSize,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      variants: variants.map((v) => ({
        id: v.id,
        colorName: v.colorName,
        colorHex: v.colorHex,
        size: v.size,
        sizeSystem: v.sizeSystem,
        priceRial: v.priceRial.toString(),
        compareAtRial: v.compareAtRial?.toString() ?? null,
        stock: v.stock,
        isAvailable: v.isAvailable,
        sku: v.sku,
      })),
      measurements: visible.map((m) => ({
        size: m.size,
        key: m.key,
        valueCm: toNumber(m.valueCm),
        source: m.source,
        confidence: m.confidence,
      })),
      hiddenMeasurementKeys: hidden,
      measurementWarnings: measurementWarnings(cells),
      sizeVerified: isSizeVerified(category.measurementKeys, activeSizes, visible),
      sizeChart: readSizeChart(p.sizeChart),
      attributes: p.attributes.map((a) => ({
        key: a.key,
        value: a.value,
        source: a.source,
        confidence: a.confidence,
        verifiedAt: a.verifiedAt?.toISOString() ?? null,
      })),
      media,
      health: this.health(p, category, mediaRows.filter(isShown), weights),
    };
  }

  private health(
    p: ProductRow,
    category: CategoryView,
    shownImages: MediaRow[],
    weights: Awaited<ReturnType<CatalogSettingsService['healthWeights']>>,
  ) {
    const keys = new Set(category.measurementKeys);
    return computeHealth(
      {
        title: p.title,
        description: p.description,
        categoryIsLeaf: category.isLeaf,
        garmentKind: category.garmentKind,
        measurementKeys: category.measurementKeys,
        images: shownImages.map((m) => ({ colorName: m.colorName })),
        attributes: p.attributes,
        activeSizes: p.variants.filter((v) => v.isAvailable).map((v) => v.size),
        measurements: p.measurements.filter((m) => keys.has(m.key)),
      },
      weights,
    );
  }

  /** M2.8 insights: ACTIVE products without any garment measurement (count and the first few). */
  async missingMeasurements(
    shopId: string,
    limit = 20,
  ): Promise<{ count: number; items: { id: string; title: string }[] }> {
    return this.prisma.forShop(shopId, async (tx) => {
      const where = { shopId, status: 'ACTIVE' as const, measurements: { none: {} } };
      const [count, items] = await Promise.all([
        tx.product.count({ where }),
        tx.product.findMany({
          where,
          select: { id: true, title: true },
          orderBy: { updatedAt: 'desc' },
          take: limit,
        }),
      ]);
      return { count, items };
    });
  }

  /** M2.8 A/B: ACTIVE products with both a published AI photo and a published original photo. */
  async imageAbEligible(shopId: string): Promise<number> {
    return this.prisma.forShop(shopId, (tx) =>
      tx.product.count({
        where: {
          shopId,
          status: 'ACTIVE',
          AND: [
            { media: { some: { status: 'PUBLISHED', aiGenerated: true } } },
            { media: { some: { status: 'PUBLISHED', aiGenerated: false } } },
          ],
        },
      }),
    );
  }

  /** M2.8: category ids of the shop's ACTIVE products (zero-result searches of its market). */
  async activeCategoryIds(shopId: string): Promise<string[]> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.product.findMany({
        where: { shopId, status: 'ACTIVE' },
        select: { categoryId: true },
        distinct: ['categoryId'],
      }),
    );
    return rows.map((r) => r.categoryId);
  }
}
