import { Inject, Injectable } from '@nestjs/common';
import {
  type FitEvidence,
  type OutfitProduct,
  type PublicImage,
  type PublicProduct,
  type PublicProductCard,
  type StorefrontProductsQuery,
  isMerchantSource,
  isSizeVerified,
  readSizeChart,
  sortSizes,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import type { TenantTx } from '../../infra/prisma.service';
import { type MediaRow, ProductMediaService } from '../media';
import { CategoriesService } from './categories.service';

/** A variant a shopper can order: switched on and not known to be out of stock (Decision Q76). */
const AVAILABLE_SQL = Prisma.sql`v."isAvailable" AND (v.stock IS NULL OR v.stock > 0)`;
const isAvailable = (v: { isAvailable: boolean; stock: number | null }) =>
  v.isAvailable && (v.stock === null || v.stock > 0);

interface Cursor {
  /** Sort key: ISO date (newest) or rial digits (price sorts). */
  k: string;
  id: string;
}

const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString('base64url');

function decodeCursor(raw: string | undefined): Cursor | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<Cursor>;
    if (typeof c.k === 'string' && typeof c.id === 'string') return { k: c.k, id: c.id };
  } catch {
    // fall through
  }
  throw new DomainError('VALIDATION_FAILED', { fields: ['cursor'] });
}

interface ListRow {
  id: string;
  title: string;
  createdAt: Date;
  minPrice: bigint;
  maxPrice: bigint;
}

/**
 * Read-only public view of the catalog for the storefront (phase-1 M1.4): ACTIVE products only,
 * published images only (public-media URLs, never signed private URLs). Every query runs in the
 * caller's `forShop` transaction and names the shop.
 */
export type FitEvidenceSource = (
  tx: TenantTx,
  shopId: string,
  productId: string,
  categoryId: string,
) => Promise<FitEvidence[]>;

@Injectable()
export class PublicCatalogService {
  constructor(
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(ProductMediaService) private readonly media: ProductMediaService,
  ) {}

  /**
   * M3.3 (ADR 0031): the size model lives in the returns module, which reads the catalog; it
   * registers its evidence here at start-up (no module cycle). Unset = no evidence.
   */
  private fitEvidence: FitEvidenceSource | null = null;
  provideFitEvidence(fn: FitEvidenceSource): void {
    this.fitEvidence = fn;
  }

  private image(row: MediaRow): PublicImage {
    return {
      id: row.id,
      colorName: row.colorName,
      aiGenerated: row.aiGenerated,
      width: row.width,
      height: row.height,
      ...this.media.publicUrls(row),
    };
  }

  private async publishedImages(
    tx: TenantTx,
    shopId: string,
    productIds: string[],
  ): Promise<Map<string, PublicImage[]>> {
    const rows = (await this.media.listForProducts(tx, shopId, productIds)).filter(
      (m) => m.status === 'PUBLISHED',
    );
    const out = new Map<string, PublicImage[]>();
    for (const r of rows) {
      if (!r.productId) continue;
      const list = out.get(r.productId) ?? [];
      list.push(this.image(r));
      out.set(r.productId, list);
    }
    return out;
  }

  /** Filter facets: categories, colors and sizes that an orderable ACTIVE product has. */
  async facets(
    tx: TenantTx,
    shopId: string,
  ): Promise<{ categories: { id: string; nameFa: string }[]; colors: string[]; sizes: string[] }> {
    const rows = await tx.variant.findMany({
      where: {
        shopId,
        isAvailable: true,
        OR: [{ stock: null }, { stock: { gt: 0 } }],
        product: { shopId, status: 'ACTIVE' },
      },
      select: { colorName: true, size: true, product: { select: { categoryId: true } } },
    });
    const all = await this.categories.all();
    const used = new Set(rows.map((r) => r.product.categoryId));
    return {
      categories: all
        .filter((c) => used.has(c.id))
        .map((c) => ({ id: c.id, nameFa: c.nameFa }))
        .sort((a, b) => a.nameFa.localeCompare(b.nameFa, 'fa')),
      colors: [...new Set(rows.map((r) => r.colorName))].sort((a, b) => a.localeCompare(b, 'fa')),
      sizes: sortSizes([...new Set(rows.map((r) => r.size))]),
    };
  }

  async list(
    tx: TenantTx,
    shopId: string,
    query: StorefrontProductsQuery,
  ): Promise<{ items: PublicProductCard[]; nextCursor: string | null }> {
    const cursor = decodeCursor(query.cursor);
    const variantFilter = [Prisma.sql`v."shopId" = ${shopId}`, AVAILABLE_SQL];
    if (query.color) variantFilter.push(Prisma.sql`v."colorName" = ${query.color}`);
    if (query.size) variantFilter.push(Prisma.sql`v.size = ${query.size}`);

    const where = [Prisma.sql`p."shopId" = ${shopId}`, Prisma.sql`p.status = 'ACTIVE'`];
    if (query.category) {
      where.push(
        Prisma.sql`(p."categoryId" = ${query.category} OR p."categoryId" LIKE ${`${query.category}.%`})`,
      );
    }
    if (query.color || query.size) {
      where.push(Prisma.sql`EXISTS (SELECT 1 FROM variants v
        WHERE v."productId" = p.id AND ${Prisma.join(variantFilter, ' AND ')})`);
    }
    if (query.min) where.push(Prisma.sql`a.min_price >= ${BigInt(query.min)}`);
    if (query.max) where.push(Prisma.sql`a.min_price <= ${BigInt(query.max)}`);

    let order: Prisma.Sql;
    if (query.sort === 'newest') {
      order = Prisma.sql`p."createdAt" DESC, p.id DESC`;
      if (cursor) {
        where.push(Prisma.sql`(p."createdAt", p.id) < (${new Date(cursor.k)}, ${cursor.id})`);
      }
    } else {
      const asc = query.sort === 'price_asc';
      order = asc ? Prisma.sql`a.min_price ASC, p.id ASC` : Prisma.sql`a.min_price DESC, p.id DESC`;
      if (cursor) {
        if (!/^\d+$/.test(cursor.k)) {
          throw new DomainError('VALIDATION_FAILED', { fields: ['cursor'] });
        }
        const key = BigInt(cursor.k);
        where.push(
          asc
            ? Prisma.sql`(a.min_price, p.id) > (${key}, ${cursor.id})`
            : Prisma.sql`(a.min_price, p.id) < (${key}, ${cursor.id})`,
        );
      }
    }

    const rows = await tx.$queryRaw<ListRow[]>`
      WITH a AS (
        SELECT v."productId" AS id, MIN(v."priceRial") AS min_price, MAX(v."priceRial") AS max_price
        FROM variants v
        WHERE v."shopId" = ${shopId} AND ${AVAILABLE_SQL}
        GROUP BY v."productId"
      )
      SELECT p.id, p.title, p."createdAt", a.min_price AS "minPrice", a.max_price AS "maxPrice"
      FROM products p JOIN a ON a.id = p.id
      WHERE ${Prisma.join(where, ' AND ')}
      ORDER BY ${order}
      LIMIT ${query.limit + 1}`;

    const page = rows.slice(0, query.limit);
    const ids = page.map((r) => r.id);
    const [images, variants] = await Promise.all([
      this.publishedImages(tx, shopId, ids),
      tx.variant.findMany({
        where: { shopId, productId: { in: ids } },
        select: { productId: true, colorName: true, isAvailable: true, stock: true },
        orderBy: { id: 'asc' },
      }),
    ]);
    const items = page.map((r) => {
      const colors = [
        ...new Set(
          variants.filter((v) => v.productId === r.id && isAvailable(v)).map((v) => v.colorName),
        ),
      ];
      const own = images.get(r.id) ?? [];
      return {
        id: r.id,
        title: r.title,
        minPriceRial: r.minPrice.toString(),
        priceVaries: r.minPrice !== r.maxPrice,
        // With a color filter the card shows that color's image when there is one.
        image:
          (query.color ? own.find((i) => i.colorName === query.color) : undefined) ??
          own[0] ??
          null,
        colors,
      };
    });
    const last = page.at(-1);
    const more = rows.length > query.limit && last;
    return {
      items,
      nextCursor: more
        ? encodeCursor({
            id: last.id,
            k: query.sort === 'newest' ? last.createdAt.toISOString() : last.minPrice.toString(),
          })
        : null,
    };
  }

  /** One ACTIVE product, or PRODUCT_NOT_FOUND (drafts and archived products are not public). */
  async get(
    tx: TenantTx,
    shopId: string,
    productId: string,
    showAiBadge: boolean,
    imageAbTest = false,
    adviceExperiment = false,
  ): Promise<PublicProduct> {
    const p = await tx.product.findFirst({
      where: { id: productId, shopId, status: 'ACTIVE' },
      include: {
        variants: { where: { shopId }, orderBy: { id: 'asc' } },
        measurements: { where: { shopId } },
        attributes: { where: { shopId } },
      },
    });
    if (!p) throw new DomainError('PRODUCT_NOT_FOUND');
    const category = await this.categories.find(p.categoryId);
    const images = (await this.publishedImages(tx, shopId, [p.id])).get(p.id) ?? [];
    const variants = p.variants.map((v) => ({
      id: v.id,
      colorName: v.colorName,
      colorHex: v.colorHex,
      size: v.size,
      priceRial: v.priceRial.toString(),
      compareAtRial: v.compareAtRial?.toString() ?? null,
      available: isAvailable(v),
    }));
    const available = p.variants.filter(isAvailable);
    const priced = available.length > 0 ? available : p.variants;
    const prices = priced.map((v) => v.priceRial);
    const min = prices.reduce((a, b) => (b < a ? b : a), prices[0] ?? 0n);
    const max = prices.reduce((a, b) => (b > a ? b : a), prices[0] ?? 0n);
    const keys = category?.measurementKeys ?? [];
    const sizes = sortSizes([...new Set(p.variants.map((v) => v.size))]);
    const measurements = p.measurements
      .filter((m) => keys.includes(m.key) && sizes.includes(m.size))
      .map((m) => ({
        size: m.size,
        key: m.key,
        valueCm: Number(m.valueCm.toString()),
        source: m.source,
      }));
    const activeSizes = sortSizes([...new Set(available.map((v) => v.size))]);
    return {
      id: p.id,
      title: p.title,
      description: p.description,
      categoryId: p.categoryId,
      categoryName: category?.nameFa ?? p.categoryId,
      gender: p.gender,
      modelHeightCm: p.modelHeightCm,
      modelWearsSize: p.modelWearsSize,
      showAiBadge,
      imageExperiment:
        imageAbTest && images.some((i) => i.aiGenerated) && images.some((i) => !i.aiGenerated),
      adviceExperiment,
      fitEvidence: this.fitEvidence ? await this.fitEvidence(tx, shopId, p.id, p.categoryId) : [],
      images,
      variants,
      colors: [...new Set(p.variants.map((v) => v.colorName))],
      sizes,
      minPriceRial: min.toString(),
      maxPriceRial: max.toString(),
      measurementKeys: keys,
      measurements,
      sizeVerified: isSizeVerified(keys, activeSizes, measurements),
      sizeChart: readSizeChart(p.sizeChart),
      attributes: p.attributes
        .filter((a) => isMerchantSource(a.source))
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((a) => ({ key: a.key, value: a.value })),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  /**
   * «با چی ست کنم؟» candidates (M2.4): ACTIVE products of the shop with at least one available
   * variant, their available colors with available sizes, merchant-confirmed attributes only
   * (Q77), the category name and the first published image (of that color when there is one).
   */
  async outfitCandidates(
    tx: TenantTx,
    shopId: string,
    anchorId: string,
    limit = 500,
  ): Promise<(OutfitProduct & { categoryName: string; images: PublicImage[] })[]> {
    const where = {
      shopId,
      status: 'ACTIVE' as const,
      variants: {
        some: { shopId, isAvailable: true, OR: [{ stock: null }, { stock: { gt: 0 } }] },
      },
    };
    const include = {
      variants: { where: { shopId }, orderBy: { id: 'asc' as const } },
      attributes: { where: { shopId } },
    };
    // [پیکربندی] The newest `limit` products are the pool; the anchor is always read itself, so
    // an older product still gets outfits from the newest pieces.
    const [anchor, pool] = await Promise.all([
      tx.product.findFirst({ where: { ...where, id: anchorId }, include }),
      tx.product.findMany({
        where: { ...where, id: { not: anchorId } },
        include,
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
    ]);
    const rows = anchor ? [anchor, ...pool] : pool;
    const images = await this.publishedImages(
      tx,
      shopId,
      rows.map((r) => r.id),
    );
    const categories = new Map((await this.categories.all()).map((c) => [c.id, c.nameFa]));
    return rows.map((p) => {
      const byColor = new Map<string, { hex: string | null; sizes: Set<string>; min: bigint }>();
      for (const v of p.variants.filter(isAvailable)) {
        const c = byColor.get(v.colorName) ?? {
          hex: v.colorHex,
          sizes: new Set(),
          min: v.priceRial,
        };
        c.sizes.add(v.size);
        if (v.priceRial < c.min) c.min = v.priceRial;
        byColor.set(v.colorName, c);
      }
      return {
        id: p.id,
        title: p.title,
        categoryId: p.categoryId,
        categoryName: categories.get(p.categoryId) ?? p.categoryId,
        gender: p.gender,
        ageGroup: p.ageGroup,
        attributes: p.attributes
          .filter((a) => isMerchantSource(a.source))
          .map((a) => ({ key: a.key, value: a.value })),
        colors: [...byColor].map(([name, c]) => ({
          name,
          hex: c.hex,
          sizes: sortSizes([...c.sizes]),
          minPriceRial: c.min.toString(),
        })),
        images: images.get(p.id) ?? [],
      };
    });
  }

  /** How many of these ids are this shop's ACTIVE products. */
  countActive(tx: TenantTx, shopId: string, ids: readonly string[]): Promise<number> {
    return tx.product.count({ where: { shopId, status: 'ACTIVE', id: { in: [...ids] } } });
  }

  /** The ids of public products for the sitemap. */
  async sitemap(tx: TenantTx, shopId: string): Promise<{ id: string; updatedAt: string }[]> {
    const rows = await tx.product.findMany({
      where: { shopId, status: 'ACTIVE' },
      select: { id: true, updatedAt: true },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    return rows.map((r) => ({ id: r.id, updatedAt: r.updatedAt.toISOString() }));
  }

  /** Checks an order button click refers to an ACTIVE product of this shop (and its variant). */
  /**
   * The product is ACTIVE in this shop (and the variant is its own). Returns the clicked item's
   * price in rial: the variant's, else the lowest of the available variants; null with none
   * (M2.9: a commission is computed from it, never sent by the browser).
   */
  async assertOrderable(
    tx: TenantTx,
    shopId: string,
    productId: string,
    variantId: string | null,
  ): Promise<{ priceRial: bigint | null }> {
    const p = await tx.product.findFirst({
      where: { id: productId, shopId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!p) throw new DomainError('PRODUCT_NOT_FOUND');
    if (variantId) {
      const v = await tx.variant.findFirst({
        where: { id: variantId, shopId, productId },
        select: { id: true, priceRial: true },
      });
      if (!v) throw new DomainError('VALIDATION_FAILED', { fields: ['variantId'] });
      return { priceRial: v.priceRial };
    }
    const variants = await tx.variant.findMany({
      where: { shopId, productId },
      select: { priceRial: true, isAvailable: true, stock: true },
    });
    const prices = variants.filter(isAvailable).map((v) => v.priceRial);
    return { priceRial: prices.length > 0 ? prices.reduce((a, b) => (b < a ? b : a)) : null };
  }

  /**
   * M3.1 (ADR 0029): the variants of ACTIVE products of this shop, with price, size, color and
   * whether a shopper can order them now; for the stylist's candidates and its re-check before
   * answering. With `variantIds`, only those variants (fresh read).
   */
  /**
   * Published images of products for the stylist, each with its color (owner, 1405/09/24: the
   * piece is shown in the color offered, not in the product's first photo).
   */
  stylistImages(
    tx: TenantTx,
    shopId: string,
    productIds: string[],
  ): Promise<Map<string, PublicImage[]>> {
    return this.publishedImages(tx, shopId, productIds);
  }

  async stylistVariants(
    tx: TenantTx,
    shopId: string,
    productIds: readonly string[],
    variantIds?: readonly string[],
  ): Promise<
    {
      productId: string;
      variantId: string;
      colorName: string;
      colorHex: string | null;
      size: string;
      priceRial: bigint;
      available: boolean;
    }[]
  > {
    if (productIds.length === 0) return [];
    const rows = await tx.variant.findMany({
      where: {
        shopId,
        productId: { in: [...productIds] },
        ...(variantIds ? { id: { in: [...variantIds] } } : {}),
        product: { shopId, status: 'ACTIVE' },
      },
      select: {
        id: true,
        productId: true,
        colorName: true,
        colorHex: true,
        size: true,
        priceRial: true,
        isAvailable: true,
        stock: true,
      },
      orderBy: { id: 'asc' },
    });
    return rows.map((v) => ({
      productId: v.productId,
      variantId: v.id,
      colorName: v.colorName,
      colorHex: v.colorHex,
      size: v.size,
      priceRial: v.priceRial,
      available: isAvailable(v),
    }));
  }

  /**
   * The variants a cart names (M2.6, ADR 0025): ACTIVE product of this shop, the variant of that
   * product, its current price and whether it can be ordered in that quantity. Prices come from
   * here, never from the browser.
   */
  async orderLines(
    tx: TenantTx,
    shopId: string,
    lines: readonly { productId: string; variantId: string; quantity: number }[],
  ): Promise<
    {
      productId: string;
      variantId: string;
      title: string;
      colorName: string;
      size: string;
      unitPriceRial: bigint;
      quantity: number;
      orderable: boolean;
    }[]
  > {
    const variants = await tx.variant.findMany({
      where: { shopId, id: { in: lines.map((l) => l.variantId) } },
      select: {
        id: true,
        productId: true,
        colorName: true,
        size: true,
        priceRial: true,
        isAvailable: true,
        stock: true,
        product: { select: { title: true, status: true } },
      },
    });
    const byId = new Map(variants.map((v) => [v.id, v]));
    return lines.map((l) => {
      const v = byId.get(l.variantId);
      if (!v || v.productId !== l.productId || v.product.status !== 'ACTIVE') {
        throw new DomainError('PRODUCT_NOT_FOUND');
      }
      return {
        productId: v.productId,
        variantId: v.id,
        title: v.product.title,
        colorName: v.colorName,
        size: v.size,
        unitPriceRial: v.priceRial,
        quantity: l.quantity,
        orderable: v.isAvailable && (v.stock === null || v.stock >= l.quantity),
      };
    });
  }

  /** Cards of some products of this shop (wishlist, M2.6); non-ACTIVE ones come back unavailable. */
  async cardsByIds(
    tx: TenantTx,
    shopId: string,
    ids: readonly string[],
  ): Promise<
    Map<
      string,
      { title: string; minPriceRial: string | null; image: PublicImage | null; active: boolean }
    >
  > {
    if (ids.length === 0) return new Map();
    const [products, images, variants] = await Promise.all([
      tx.product.findMany({
        where: { shopId, id: { in: [...ids] } },
        select: { id: true, title: true, status: true },
      }),
      this.publishedImages(tx, shopId, [...ids]),
      tx.variant.findMany({
        where: { shopId, productId: { in: [...ids] } },
        select: { productId: true, priceRial: true, isAvailable: true, stock: true },
      }),
    ]);
    const out = new Map<
      string,
      { title: string; minPriceRial: string | null; image: PublicImage | null; active: boolean }
    >();
    for (const p of products) {
      const prices = variants
        .filter((v) => v.productId === p.id && isAvailable(v))
        .map((v) => v.priceRial);
      const min = prices.reduce<bigint | null>((a, b) => (a === null || b < a ? b : a), null);
      out.set(p.id, {
        title: p.title,
        minPriceRial: min === null ? null : min.toString(),
        image: images.get(p.id)?.[0] ?? null,
        active: p.status === 'ACTIVE' && min !== null,
      });
    }
    return out;
  }

  /** M4.2: the category of each product (any status; a past purchase may be archived). */
  async categoriesOf(
    tx: TenantTx,
    shopId: string,
    ids: readonly string[],
  ): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await tx.product.findMany({
      where: { shopId, id: { in: [...ids] } },
      select: { id: true, categoryId: true },
    });
    return new Map(rows.map((r) => [r.id, r.categoryId]));
  }

  /** Number of ACTIVE products per shop (directory, M2.6). */
  async activeCount(tx: TenantTx, shopId: string): Promise<number> {
    return tx.product.count({ where: { shopId, status: 'ACTIVE' } });
  }
}
