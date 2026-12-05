import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type ShopRoleName,
  type ShopView,
  checkSlug,
  slugCandidates,
  type slugAvailabilityResponse,
  type updateShopBody,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { AuditService } from '../audit';
import { CreditsService } from '../credits';
import { MediaService } from '../media';
import type { ShopAccess } from './shop-role';

interface ShopRow {
  id: string;
  slug: string;
  name: string;
  logoKey: string | null;
  brandColor: string | null;
  bio: string | null;
  city: string | null;
  status: ShopView['status'];
  showAiBadgeOnProductPhotos: boolean;
}

const SHOP_SELECT = {
  id: true,
  slug: true,
  name: true,
  logoKey: true,
  brandColor: true,
  bio: true,
  city: true,
  status: true,
  showAiBadgeOnProductPhotos: true,
} as const;

function isSlugConflict(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    err.code === 'P2002' &&
    JSON.stringify(err.meta ?? {}).includes('slug')
  );
}

/** Shops (docs phase-1 M1.2 task 1, 5). */
@Injectable()
export class ShopsService {
  private readonly logger = new Logger('Shops');

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(MediaService) private readonly media: MediaService,
    @Inject(CreditsService) private readonly credits: CreditsService,
  ) {}

  private view(shop: ShopRow, role: ShopRoleName): ShopView {
    const { logoKey, ...rest } = shop;
    return { ...rest, logoUrl: this.media.publicUrl(logoKey), role };
  }

  /**
   * Creates a DRAFT shop owned by the caller, records SHOP_CREATED (Q7, Q48) and applies the
   * SHOP_CREATED auto grants, atomically.
   */
  async create(userId: string, input: { name: string; slug: string }): Promise<ShopView> {
    try {
      const shop = await this.prisma.client.$transaction(async (tx) => {
        const created = await tx.shop.create({ data: input, select: SHOP_SELECT });
        await tx.shopMember.create({ data: { shopId: created.id, userId, role: 'OWNER' } });
        await this.audit.record(
          {
            actorUserId: userId,
            shopId: created.id,
            action: 'SHOP_CREATED',
            targetType: 'Shop',
            targetId: created.id,
          },
          tx,
        );
        // Welcome credit (Q7, docs/07 T4), in the same transaction as the shop.
        await this.credits.applyAutoGrant(tx, 'SHOP_CREATED', { shopId: created.id });
        return created;
      });
      return this.view(shop, 'OWNER');
    } catch (err) {
      if (isSlugConflict(err)) throw new DomainError('SHOP_SLUG_TAKEN');
      throw err;
    }
  }

  /** Shops the caller belongs to, oldest membership first. */
  async mine(userId: string): Promise<ShopView[]> {
    const rows = await this.prisma
      .unscoped('list the caller’s memberships across shops (GET /v1/shops/mine)')
      .shopMember.findMany({
        where: { userId },
        select: { role: true, shop: { select: { ...SHOP_SELECT, createdAt: true } } },
      });
    return rows
      .sort((a, b) => a.shop.createdAt.getTime() - b.shop.createdAt.getTime())
      .map(({ role, shop }) => this.view(shop, role));
  }

  /** Which of these shop ids exist (admin credits checks recipients, docs/07 §5). */
  async existingIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await this.prisma.client.shop.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    return new Set(rows.map((r) => r.id));
  }

  /** Public data of a shop for the storefront (M1.4); null when no shop has this slug. */
  async findBySlug(slug: string): Promise<Omit<ShopView, 'role'> | null> {
    const shop = await this.prisma.client.shop.findUnique({ where: { slug }, select: SHOP_SELECT });
    if (!shop) return null;
    const { logoKey, ...rest } = shop;
    return { ...rest, logoUrl: this.media.publicUrl(logoKey) };
  }

  async get(access: ShopAccess): Promise<ShopView> {
    const shop = await this.prisma.client.shop.findUnique({
      where: { id: access.shopId },
      select: SHOP_SELECT,
    });
    if (!shop) throw new DomainError('SHOP_NOT_FOUND');
    return this.view(shop, access.role);
  }

  async update(access: ShopAccess, input: z.output<typeof updateShopBody>): Promise<ShopView> {
    try {
      const shop = await this.prisma.client.$transaction(async (tx) => {
        const updated = await tx.shop.update({
          where: { id: access.shopId },
          data: input,
          select: SHOP_SELECT,
        });
        await this.audit.record(
          {
            actorUserId: access.userId,
            shopId: access.shopId,
            action: 'SHOP_UPDATED',
            targetType: 'Shop',
            targetId: access.shopId,
            meta: { fields: Object.keys(input) },
          },
          tx,
        );
        return updated;
      });
      return this.view(shop, access.role);
    } catch (err) {
      if (isSlugConflict(err)) throw new DomainError('SHOP_SLUG_TAKEN');
      throw err;
    }
  }

  /** Live check for onboarding (Decision Q50), with up to 3 free alternatives. */
  async slugAvailability(raw: string): Promise<z.output<typeof slugAvailabilityResponse>> {
    const slug = raw.trim().toLowerCase();
    const problem = checkSlug(slug);
    const taken =
      problem === null && (await this.prisma.client.shop.count({ where: { slug } })) > 0;
    const available = problem === null && !taken;
    let suggestions: string[] = [];
    if (!available && problem !== 'SHOP_SLUG_INVALID') {
      const candidates = slugCandidates(slug);
      const used = await this.prisma.client.shop.findMany({
        where: { slug: { in: candidates } },
        select: { slug: true },
      });
      const usedSet = new Set(used.map((u) => u.slug));
      suggestions = candidates.filter((c) => !usedSet.has(c));
    }
    return {
      slug,
      available,
      ...(available ? {} : { reason: problem ?? 'SHOP_SLUG_TAKEN' }),
      suggestions,
    };
  }

  /**
   * Decision Q72: the storefront goes live (DRAFT → ACTIVE) only with an enabled order channel.
   * SUSPENDED is set and lifted by the platform admin only.
   */
  async setPublished(access: ShopAccess, published: boolean): Promise<ShopView> {
    const shop = await this.prisma.forShop(access.shopId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM shops WHERE id = ${access.shopId} FOR UPDATE`;
      const current = await tx.shop.findUniqueOrThrow({
        where: { id: access.shopId },
        select: SHOP_SELECT,
      });
      if (current.status === 'SUSPENDED') throw new DomainError('SHOP_SUSPENDED');
      const target = published ? 'ACTIVE' : 'DRAFT';
      if (current.status === target) return current;
      if (published) {
        const channels = await tx.messengerChannel.count({
          where: { shopId: access.shopId, enabled: true },
        });
        if (channels === 0) throw new DomainError('SHOP_NO_CHANNEL');
      }
      const updated = await tx.shop.update({
        where: { id: access.shopId },
        data: { status: target },
        select: SHOP_SELECT,
      });
      await this.audit.record(
        {
          actorUserId: access.userId,
          shopId: access.shopId,
          action: published ? 'SHOP_PUBLISHED' : 'SHOP_UNPUBLISHED',
          targetType: 'Shop',
          targetId: access.shopId,
        },
        tx,
      );
      return updated;
    });
    return this.view(shop, access.role);
  }

  async setLogo(access: ShopAccess, bytes: Buffer): Promise<ShopView> {
    const key = await this.media.putShopLogo(access.shopId, bytes);
    return this.replaceLogo(access, key);
  }

  async clearLogo(access: ShopAccess): Promise<ShopView> {
    return this.replaceLogo(access, null);
  }

  private async replaceLogo(access: ShopAccess, key: string | null): Promise<ShopView> {
    const before = await this.prisma.client.shop.findUnique({
      where: { id: access.shopId },
      select: { logoKey: true },
    });
    const shop = await this.prisma.client.shop.update({
      where: { id: access.shopId },
      data: { logoKey: key },
      select: SHOP_SELECT,
    });
    const old = before?.logoKey;
    if (old && old !== key) {
      // Best effort: an orphaned public object is harmless; the shop already points elsewhere.
      await this.media.deletePublic(old).catch((err: unknown) => {
        this.logger.warn({ err, shopId: access.shopId }, 'old logo not deleted');
      });
    }
    return this.view(shop, access.role);
  }
}
