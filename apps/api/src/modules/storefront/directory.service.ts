import { Inject, Injectable, forwardRef } from '@nestjs/common';
import type { DirectoryShop, ShopProfile } from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { PublicCatalogService } from '../catalog';
import { ShopsService } from '../shops';
import { OrdersService } from './orders.service';

type PublicCatalog = InstanceType<typeof PublicCatalogService>;
const PAGE = 24;

/**
 * «فروشگاه‌ها» and the public shop profile (phase-2 M2.6, ADR 0025). ACTIVE shops only, newest
 * first; nothing paid changes the order. The rating average shows only from RATING_MIN_COUNT on.
 */
@Injectable()
export class DirectoryService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(forwardRef(() => PublicCatalogService)) private readonly catalog: PublicCatalog,
    @Inject(OrdersService) private readonly orders: OrdersService,
  ) {}

  private async card(shop: {
    id: string;
    slug: string;
    name: string;
    logoUrl: string | null;
    city: string | null;
    bio: string | null;
  }): Promise<DirectoryShop> {
    const [productCount, rating] = await this.prisma.forShop(
      shop.id,
      async (tx) =>
        [
          await this.catalog.activeCount(tx, shop.id),
          await this.orders.ratingOf(tx, shop.id),
        ] as const,
    );
    return {
      slug: shop.slug,
      name: shop.name,
      logoUrl: shop.logoUrl,
      city: shop.city,
      bio: shop.bio,
      productCount,
      rating,
    };
  }

  async list(query: {
    city?: string | undefined;
    cursor?: string | undefined;
  }): Promise<{ items: DirectoryShop[]; nextCursor: string | null }> {
    const rows = await this.shops.activeDirectory({
      city: query.city,
      cursor: query.cursor,
      take: PAGE + 1,
    });
    const page = rows.slice(0, PAGE);
    const items: DirectoryShop[] = [];
    for (const s of page) items.push(await this.card(s));
    return { items, nextCursor: rows.length > PAGE ? (page.at(-1)?.id ?? null) : null };
  }

  async profile(slug: string): Promise<ShopProfile> {
    const shop = await this.shops.findBySlug(slug.toLowerCase());
    if (!shop || shop.status !== 'ACTIVE') throw new DomainError('SHOP_NOT_FOUND');
    const createdAt = await this.shops.createdAt(shop.id);
    return {
      ...(await this.card(shop)),
      memberSince: createdAt.toISOString(),
      checkoutEnabled: shop.checkoutEnabled,
    };
  }
}
