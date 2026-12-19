import { randomUUID } from 'node:crypto';
import { Inject, Injectable, forwardRef } from '@nestjs/common';
import {
  type SizeProfile,
  type WishlistItem,
  type sizeProfileResponse,
  sizeProfileSchema,
  styleMemory,
  type memoryWrite,
  marketAllows,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { PublicCatalogService } from '../catalog';
import { ShopsService } from '../shops';

type PublicCatalog = InstanceType<typeof PublicCatalogService>;
const WISHLIST_LIMIT = 200;

/**
 * Buyer account (phase-2 M2.6, ADR 0025): the wishlist and the size profile. The profile reaches
 * the server only with `consent: true` (owner decision, amends ADR 0022) and is deleted whole on
 * request. Nothing here is logged.
 */
@Injectable()
export class BuyerService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(forwardRef(() => PublicCatalogService)) private readonly catalog: PublicCatalog,
  ) {}

  // ---------- wishlist ----------

  async wishlistAdd(userId: string, shopSlug: string, productId: string): Promise<void> {
    const shop = await this.shops.findBySlug(shopSlug.toLowerCase());
    if (!shop || shop.status !== 'ACTIVE') throw new DomainError('SHOP_NOT_FOUND');
    // M3.7: buyer accounts (Iranian SMS OTP) are Iranian only until a market is reviewed.
    if (!marketAllows(shop.market, 'BUYER_ACCOUNT'))
      throw new DomainError('MARKET_FEATURE_UNAVAILABLE');
    await this.prisma.forShop(shop.id, async (tx) => {
      await this.catalog.assertOrderable(tx, shop.id, productId, null);
      try {
        await tx.wishlistItem.create({ data: { shopId: shop.id, userId, productId } });
      } catch (err) {
        // Already in the list: adding twice is fine.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) {
          throw err;
        }
      }
    });
  }

  async wishlistRemove(userId: string, productId: string): Promise<void> {
    const row = await this.prisma
      .unscoped("a buyer's own wishlist row; the shop is read from it")
      .wishlistItem.findUnique({
        where: { userId_productId: { userId, productId } },
        select: { id: true, shopId: true },
      });
    if (!row) return;
    await this.prisma.forShop(row.shopId, (tx) =>
      tx.wishlistItem.deleteMany({ where: { id: row.id, shopId: row.shopId, userId } }),
    );
  }

  async wishlistIds(userId: string): Promise<{ productIds: string[] }> {
    const rows = await this.prisma
      .unscoped("a buyer's own wishlist across shops")
      .wishlistItem.findMany({
        where: { userId },
        select: { productId: true },
        orderBy: { createdAt: 'desc' },
        take: WISHLIST_LIMIT,
      });
    return { productIds: rows.map((r) => r.productId) };
  }

  async wishlist(userId: string): Promise<{ items: WishlistItem[] }> {
    const rows = await this.prisma
      .unscoped("a buyer's own wishlist across shops")
      .wishlistItem.findMany({
        where: { userId },
        select: {
          productId: true,
          shopId: true,
          createdAt: true,
          shop: { select: { slug: true, name: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: WISHLIST_LIMIT,
      });
    const byShop = new Map<string, string[]>();
    for (const r of rows) byShop.set(r.shopId, [...(byShop.get(r.shopId) ?? []), r.productId]);
    const cards = new Map<string, Awaited<ReturnType<PublicCatalog['cardsByIds']>>>();
    for (const [shopId, ids] of byShop) {
      cards.set(
        shopId,
        await this.prisma.forShop(shopId, (tx) => this.catalog.cardsByIds(tx, shopId, ids)),
      );
    }
    const items: WishlistItem[] = [];
    for (const r of rows) {
      const card = cards.get(r.shopId)?.get(r.productId);
      if (!card) continue;
      items.push({
        productId: r.productId,
        shop: { slug: r.shop.slug, name: r.shop.name },
        title: card.title,
        minPriceRial: card.minPriceRial,
        image: card.image,
        available: card.active && r.shop.status === 'ACTIVE',
        addedAt: r.createdAt.toISOString(),
      });
    }
    return { items };
  }

  // ---------- size profile (explicit consent) ----------

  async readMemory(userId: string) {
    const row = await this.prisma.client.buyerStyleProfile.findUnique({ where: { userId } });
    return {
      revision: row?.revision ?? null,
      profile: row ? styleMemory.parse(row.profile) : null,
    };
  }

  async saveMemory(userId: string, input: z.output<typeof memoryWrite>) {
    const table = this.prisma.client.buyerStyleProfile;
    const revision = randomUUID();
    const profile = input.profile;
    if (!profile) {
      if (input.revision) {
        const deleted = await table.deleteMany({ where: { userId, revision: input.revision } });
        if (deleted.count) return { revision: null, profile: null };
      }
    } else {
      const data = { revision, profile: profile as Prisma.InputJsonValue };
      const result = input.revision
        ? await table.updateMany({ where: { userId, revision: input.revision }, data })
        : await table.createMany({ data: [{ userId, ...data }], skipDuplicates: true });
      if (result.count) return { revision, profile };
    }
    return { ...(await this.readMemory(userId)), conflict: true };
  }

  async sizeProfile(userId: string): Promise<z.output<typeof sizeProfileResponse>> {
    const row = await this.prisma.client.buyerSizeProfile.findUnique({ where: { userId } });
    if (!row) return { profile: null, consentAt: null };
    const parsed = sizeProfileSchema.safeParse(row.profile);
    return {
      profile: parsed.success ? parsed.data : null,
      consentAt: row.consentAt.toISOString(),
    };
  }

  /** The caller has already validated `consent: true` (saveSizeProfileBody). */
  async saveSizeProfile(
    userId: string,
    profile: SizeProfile,
  ): Promise<z.output<typeof sizeProfileResponse>> {
    const now = new Date();
    const data = { profile: profile as Prisma.InputJsonValue, consentAt: now };
    await this.prisma.client.buyerSizeProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return this.sizeProfile(userId);
  }

  async deleteSizeProfile(userId: string): Promise<void> {
    await this.prisma.client.buyerSizeProfile.deleteMany({ where: { userId } });
  }
}
