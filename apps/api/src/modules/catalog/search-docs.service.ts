import { Inject, Injectable } from '@nestjs/common';
import {
  type AgeGroup,
  type Gender,
  type PublicImage,
  computeHealth,
  isMerchantSource,
  normalizeFa,
  sortSizes,
} from '@stylist/contracts';
import type { TenantTx } from '../../infra/prisma.service';
import { type MediaRow, ProductMediaService } from '../media';
import { CatalogSettingsService } from './catalog-settings.service';
import { CategoriesService } from './categories.service';

/** One public product as the search index sees it (M2.1 task 2). Prices are rial. */
export interface SearchSourceProduct {
  id: string;
  shopId: string;
  title: string;
  description: string | null;
  categoryId: string;
  /** The category and its parents, root first (`top`, `top.tshirt`). */
  categoryPath: string[];
  /** Persian names of the category and its parents (searchable text). */
  categoryNames: string[];
  gender: Gender;
  ageGroup: AgeGroup;
  /** Attributes the seller entered or confirmed only (rule 6): `fit:OVERSIZED`. */
  attributes: string[];
  colors: string[];
  sizes: string[];
  minPriceRial: bigint;
  maxPriceRial: bigint;
  image: PublicImage | null;
  /** Perceptual hashes of the published images (dedup, M2.1 task 6). */
  phashes: string[];
  /** Vector of the first published image that has one (visual search, M2.2), with its model. */
  imageVector: { model: string; vector: number[] } | null;
  healthScore: number;
  createdAt: Date;
  updatedAt: Date;
}

const isAvailable = (v: { isAvailable: boolean; stock: number | null }) =>
  v.isAvailable && (v.stock === null || v.stock > 0);

/**
 * Search documents of a shop's products (CLAUDE.md rule 2: the search module reads the catalog only
 * through this service). A product is public only when it is ACTIVE, has a published image and an
 * orderable variant; anything else maps to null and leaves the index.
 */
@Injectable()
export class SearchDocsService {
  constructor(
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(CatalogSettingsService) private readonly settings: CatalogSettingsService,
    @Inject(ProductMediaService) private readonly media: ProductMediaService,
  ) {}

  /**
   * The published photo of each product in one of `colors` (a shopper who asks for black must not
   * see the beige one). Products of any shop, by id: the search already chose public ones. A photo
   * named exactly so wins over one that only contains the word («مشکی» before «مشکی-زرد»).
   */
  async photosInColor(
    productIds: readonly string[],
    colors: readonly string[],
  ): Promise<Map<string, PublicImage>> {
    const out = new Map<string, PublicImage>();
    if (productIds.length === 0 || colors.length === 0) return out;
    const rows = await this.media.publishedWithColor(productIds);
    const plain = (c: string) =>
      normalizeFa(c)
        .replace(/[\u200c-]/g, ' ')
        .trim();
    const wanted = colors.map(plain);
    const exact = rows.filter((m) => wanted.includes(plain(m.colorName ?? '')));
    const partly = rows.filter((m) =>
      wanted.some((c) => ` ${plain(m.colorName ?? '')} `.includes(` ${c} `)),
    );
    for (const m of [...exact, ...partly]) {
      if (m.productId && !out.has(m.productId)) out.set(m.productId, this.image(m));
    }
    return out;
  }

  async documents(
    tx: TenantTx,
    shopId: string,
    productIds: string[],
  ): Promise<Map<string, SearchSourceProduct | null>> {
    const out = new Map<string, SearchSourceProduct | null>(productIds.map((id) => [id, null]));
    if (productIds.length === 0) return out;
    const [rows, media, all, weights] = await Promise.all([
      tx.product.findMany({
        where: { shopId, id: { in: productIds }, status: 'ACTIVE' },
        include: {
          variants: { where: { shopId } },
          attributes: { where: { shopId } },
          measurements: { where: { shopId } },
        },
      }),
      this.media.listForProducts(tx, shopId, productIds),
      this.categories.all(),
      this.settings.healthWeights(),
    ]);
    let byId = new Map(all.map((c) => [c.id, c]));
    // The category list is cached for a minute: a category added since then must not make its
    // products look non-public (they would leave the index until their next change).
    if (rows.some((p) => !byId.has(p.categoryId))) {
      byId = new Map((await this.categories.all(true)).map((c) => [c.id, c]));
    }
    const vectors = await this.media.embeddings(
      tx,
      shopId,
      media.filter((m) => m.status === 'PUBLISHED').map((m) => m.id),
    );
    for (const p of rows) {
      const published = media.filter((m) => m.productId === p.id && m.status === 'PUBLISHED');
      const available = p.variants.filter(isAvailable);
      const category = byId.get(p.categoryId);
      const first = published[0];
      if (!first || available.length === 0 || !category) continue;
      const path: string[] = [];
      for (let c: typeof category | undefined = category; c;) {
        path.unshift(c.id);
        c = c.parentId ? byId.get(c.parentId) : undefined;
      }
      const prices = available.map((v) => v.priceRial);
      const keys = new Set(category.measurementKeys);
      const health = computeHealth(
        {
          title: p.title,
          description: p.description,
          categoryIsLeaf: category.isLeaf,
          garmentKind: category.garmentKind,
          measurementKeys: category.measurementKeys,
          images: published
            .concat(media.filter((m) => m.productId === p.id && m.status === 'APPROVED'))
            .map((m) => ({ colorName: m.colorName })),
          attributes: p.attributes,
          activeSizes: p.variants.filter((v) => v.isAvailable).map((v) => v.size),
          measurements: p.measurements.filter((m) => keys.has(m.key)),
        },
        weights,
      );
      out.set(p.id, {
        id: p.id,
        shopId,
        title: p.title,
        description: p.description,
        categoryId: p.categoryId,
        categoryPath: path,
        categoryNames: path.map((id) => byId.get(id)?.nameFa ?? id),
        gender: p.gender,
        ageGroup: p.ageGroup,
        attributes: p.attributes
          .filter((a) => isMerchantSource(a.source))
          .flatMap((a) => attributeTerms(a.key, a.value)),
        colors: [...new Set(available.map((v) => v.colorName))],
        sizes: sortSizes([...new Set(available.map((v) => v.size))]),
        minPriceRial: prices.reduce((a, b) => (b < a ? b : a)),
        maxPriceRial: prices.reduce((a, b) => (b > a ? b : a)),
        image: this.image(first),
        phashes: published.flatMap((m) => (m.phash ? [m.phash] : [])),
        imageVector: published.map((m) => vectors.get(m.id)).find((v) => v !== undefined) ?? null,
        healthScore: health.score,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      });
    }
    return out;
  }

  /** Ids of a shop's ACTIVE products (full reindex). */
  async activeIds(tx: TenantTx, shopId: string): Promise<string[]> {
    const rows = await tx.product.findMany({
      where: { shopId, status: 'ACTIVE' },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => r.id);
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
}

/** `fit` = "OVERSIZED" → ["fit:OVERSIZED"]; lists and objects give one term per scalar. */
function attributeTerms(key: string, value: unknown): string[] {
  const scalars: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      scalars.push(String(v));
    } else if (Array.isArray(v)) {
      for (const x of v) walk(x);
    } else if (v && typeof v === 'object') {
      for (const x of Object.values(v)) walk(x);
    }
  };
  walk(value);
  return scalars.map((s) => `${key}:${s}`);
}
