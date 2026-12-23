import { Inject, Injectable } from '@nestjs/common';
import { FEED_MAX_ITEMS, type FeedExportView, type PublicProduct } from '@stylist/contracts';
import { DomainError } from '../../../common/domain-error';
import { ENV, type Env } from '../../../config/env';
import { PrismaService } from '../../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../../infra/redis.service';
import { PublicCatalogService } from '../../catalog';
import { type ShopAccess, ShopsService } from '../../shops';
import { type ExportShop, aggregatorJson, exportItems, feedCsv, googleXml } from './feed-export';

export const FEED_EXPORT_FORMATS = {
  'google.xml': 'application/xml; charset=utf-8',
  'products.json': 'application/json; charset=utf-8',
  'products.csv': 'text/csv; charset=utf-8',
} as const;
export type FeedExportFile = keyof typeof FEED_EXPORT_FORMATS;

/** Rendered feeds are kept this long; turning the feed off or on drops them. */
/** docs/phases M2.7 plan: public feeds are cached for one hour. */
const CACHE_SECONDS = 60 * 60;

/**
 * Public product feeds of a shop (M2.7, ADR 0026): off until the OWNER turns them on. Only what
 * the storefront already shows publicly: ACTIVE products with a published image.
 */
@Injectable()
export class FeedExportService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(PublicCatalogService) private readonly catalog: PublicCatalogService,
  ) {}

  private get site(): string {
    return new URL(this.env.PUBLIC_SITE_URL).origin;
  }

  private urls(slug: string): FeedExportView['urls'] {
    const base = `${this.site}/v1/public/feeds/${slug}`;
    return {
      google: `${base}/google.xml`,
      json: `${base}/products.json`,
      csv: `${base}/products.csv`,
    };
  }

  async view(shopId: string): Promise<FeedExportView> {
    const shop = await this.shops.byId(shopId);
    return { enabled: await this.shops.feedExportEnabled(shopId), urls: this.urls(shop.slug) };
  }

  async set(access: ShopAccess, enabled: boolean): Promise<FeedExportView> {
    await this.shops.setFeedExport(access, enabled);
    await this.dropCache(access.shopId);
    return this.view(access.shopId);
  }

  private async dropCache(shopId: string): Promise<void> {
    await Promise.all(
      Object.keys(FEED_EXPORT_FORMATS).map((f) => this.redis.del(`feedexport:${shopId}:${f}`)),
    );
  }

  async render(slug: string, file: FeedExportFile): Promise<string> {
    const shop = await this.shops.feedExportShop(slug);
    if (!shop) throw new DomainError('NOT_FOUND');
    const key = `feedexport:${shop.id}:${file}`;
    const cached = await this.redis.get(key);
    if (cached !== null) return cached;
    const products = await this.products(shop.id);
    const exportShop: ExportShop = { slug: shop.slug, name: shop.name, siteUrl: this.site };
    const items = exportItems(exportShop, products);
    const body =
      file === 'google.xml'
        ? googleXml(exportShop, items)
        : file === 'products.json'
          ? aggregatorJson(exportShop, items)
          : feedCsv(items);
    await this.redis.set(key, body, 'EX', CACHE_SECONDS);
    return body;
  }

  private async products(shopId: string): Promise<PublicProduct[]> {
    return this.prisma.forShop(shopId, async (tx) => {
      const ids = (await this.catalog.sitemap(tx, shopId)).slice(0, FEED_MAX_ITEMS);
      const out: PublicProduct[] = [];
      for (const { id } of ids) {
        const p = await this.catalog.get(tx, shopId, id, false).catch(() => null);
        if (p && p.images.length > 0) out.push(p);
      }
      return out;
    });
  }
}
