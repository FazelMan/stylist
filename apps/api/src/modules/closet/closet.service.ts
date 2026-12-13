import { Inject, Injectable } from '@nestjs/common';
import {
  CLOSET_MAX_ITEMS,
  type CapsuleBody,
  type CapsuleResponse,
  type ClosetItem,
  type ClosetResponse,
  type ClosetSource,
  STYLIST_SLOTS,
  type StylistSlot,
  parseProductLink,
  planCapsule,
  slotOfCategory,
} from '@stylist/contracts';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { AuditService } from '../audit';
import { UsersService } from '../auth';
import { CategoriesService, PublicCatalogService } from '../catalog';
import { VisualSearchService } from '../search';
import { ShopsService } from '../shops';
import { OrdersService, StorefrontService } from '../storefront';

export const CLOSET_ENABLED_KEY = 'closet.enabled';

/** The continue-or-stop metric of the phase file: monthly return, closet users vs the others. */
export interface ClosetMetric {
  month: string;
  closetUsers: number;
  closetReturned: number;
  otherUsers: number;
  otherReturned: number;
  /** return rate of closet users / return rate of the others (null: a side is empty). */
  ratio: number | null;
  /** The phase file's rule: continue only with ratio >= 2; too few closet users decide nothing. */
  verdict: 'CONTINUE' | 'STOP' | 'TOO_FEW';
}
/** [پیکربندی] Closet users needed before the metric decides anything. */
export const CLOSET_METRIC_MIN_USERS = 30;

type Row = {
  id: string;
  source: string;
  categoryId: string;
  slot: string | null;
  colorName: string;
  title: string;
  shopSlug: string | null;
  productId: string | null;
  createdAt: Date;
};

/**
 * M4.2 (ADR 0037, SCP-0018): the buyer's digital closet. Reads other modules only through their
 * public services: delivered order lines (storefront), product facts (catalog, storefront), the
 * visual search's detected category (search). Every query names the caller's own user id.
 */
@Injectable()
export class ClosetService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(StorefrontService) private readonly storefront: StorefrontService,
    @Inject(PublicCatalogService) private readonly catalog: PublicCatalogService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(VisualSearchService) private readonly visual: VisualSearchService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async enabled(): Promise<boolean> {
    return (await this.settings.raw(CLOSET_ENABLED_KEY)) !== false;
  }

  private async assertEnabled(): Promise<void> {
    if (!(await this.enabled())) throw new DomainError('CLOSET_DISABLED');
  }

  /** For the family links (M4.6): they live and stop with the closet switch. */
  async assertOn(): Promise<void> {
    await this.assertEnabled();
  }

  /** M4.6: a closet as it is, read only (no purchase sync): for a family member's looks. */
  async itemsOf(userId: string): Promise<ClosetResponse> {
    await this.assertEnabled();
    const rows = await this.db.closetItem.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: CLOSET_MAX_ITEMS,
    });
    const items = await this.views(rows);
    const owned = new Set(items.flatMap((i) => (i.slot ? [i.slot] : [])));
    return { items, ownedSlots: STYLIST_SLOTS.filter((s) => owned.has(s)) };
  }

  /** The closet, after recording newly delivered purchases (automatic, idempotent). */
  async list(userId: string): Promise<ClosetResponse> {
    await this.assertEnabled();
    await this.syncPurchases(userId);
    const rows = await this.db.closetItem.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: CLOSET_MAX_ITEMS,
    });
    const items = await this.views(rows);
    const owned = new Set(items.flatMap((i) => (i.slot ? [i.slot] : [])));
    return { items, ownedSlots: STYLIST_SLOTS.filter((s) => owned.has(s)) };
  }

  async syncPurchases(userId: string): Promise<number> {
    const lines = await this.orders.deliveredLines(userId);
    if (lines.length === 0) return 0;
    const known = new Set(
      (
        await this.db.closetItem.findMany({
          where: { userId, orderItemId: { in: lines.map((l) => l.orderItemId) } },
          select: { orderItemId: true },
        })
      ).flatMap((r) => (r.orderItemId ? [r.orderItemId] : [])),
    );
    const fresh = lines.filter((l) => !known.has(l.orderItemId));
    if (fresh.length === 0) return 0;
    const byShop = new Map<string, string[]>();
    for (const l of fresh) byShop.set(l.shopId, [...(byShop.get(l.shopId) ?? []), l.productId]);
    const category = new Map<string, string>();
    for (const [shopId, ids] of byShop) {
      const found = await this.prisma.forShop(shopId, (tx) =>
        this.catalog.categoriesOf(tx, shopId, ids),
      );
      for (const [id, c] of found) category.set(id, c);
    }
    const room = CLOSET_MAX_ITEMS - (await this.db.closetItem.count({ where: { userId } }));
    const data = fresh.slice(0, Math.max(0, room)).flatMap((l) => {
      const categoryId = category.get(l.productId);
      if (!categoryId) return [];
      return [
        {
          userId,
          source: 'PURCHASE' as const,
          categoryId,
          slot: slotOfCategory(categoryId),
          colorName: l.colorName,
          title: l.title,
          shopSlug: l.shopSlug,
          productId: l.productId,
          orderItemId: l.orderItemId,
        },
      ];
    });
    // skipDuplicates: two tabs opening the closet at once record a line once (unique index).
    const res = await this.db.closetItem.createMany({ data, skipDuplicates: true });
    return res.count;
  }

  /** A product page of a platform storefront (no other site is ever read, rule 9). */
  async addLink(userId: string, url: string, colorName?: string): Promise<ClosetItem> {
    await this.assertEnabled();
    const link = parseProductLink(url);
    if (!link) throw new DomainError('CLOSET_LINK_INVALID');
    const product = await this.storefront.product(link.shopSlug, link.productId).catch(() => {
      throw new DomainError('CLOSET_LINK_INVALID');
    });
    const color =
      colorName && product.colors.includes(colorName) ? colorName : (product.colors[0] ?? '—');
    return this.add(userId, {
      source: 'LINK',
      categoryId: product.categoryId,
      colorName: color,
      title: product.title,
      shopSlug: link.shopSlug,
      productId: product.id,
    });
  }

  /** From a visual search: its detected category and the colour the buyer picked; no photo. */
  async addPhoto(
    userId: string,
    body: {
      visualSearchId: string;
      garment: number;
      colorName: string;
      title?: string | undefined;
    },
  ): Promise<ClosetItem> {
    await this.assertEnabled();
    const search = await this.visual.get(body.visualSearchId);
    if (search.status !== 'DONE') throw new DomainError('VISUAL_SEARCH_NOT_READY');
    const categoryId = search.garments[body.garment]?.category ?? null;
    if (!categoryId) throw new DomainError('CLOSET_CATEGORY_UNKNOWN');
    const name = (await this.categories.find(categoryId))?.nameFa ?? categoryId;
    return this.add(userId, {
      source: 'PHOTO',
      categoryId,
      colorName: body.colorName,
      title: body.title ?? `${name} ${body.colorName}`,
      shopSlug: null,
      productId: null,
    });
  }

  private async add(
    userId: string,
    item: {
      source: Exclude<ClosetSource, 'PURCHASE'>;
      categoryId: string;
      colorName: string;
      title: string;
      shopSlug: string | null;
      productId: string | null;
    },
  ): Promise<ClosetItem> {
    if ((await this.db.closetItem.count({ where: { userId } })) >= CLOSET_MAX_ITEMS) {
      throw new DomainError('CLOSET_FULL');
    }
    const row = await this.db.closetItem.create({
      data: { userId, ...item, slot: slotOfCategory(item.categoryId) },
    });
    const [view] = await this.views([row]);
    if (!view) throw new DomainError('INTERNAL_ERROR');
    return view;
  }

  async remove(userId: string, itemId: string): Promise<void> {
    await this.assertEnabled();
    const res = await this.db.closetItem.deleteMany({ where: { id: itemId, userId } });
    if (res.count === 0) throw new DomainError('CLOSET_ITEM_NOT_FOUND');
  }

  async capsule(userId: string, body: CapsuleBody): Promise<CapsuleResponse> {
    await this.assertEnabled();
    const rows = await this.db.closetItem.findMany({
      where: { userId },
      select: { id: true, slot: true, categoryId: true, colorName: true },
      take: CLOSET_MAX_ITEMS,
    });
    return planCapsule(
      rows.map((r) => ({ ...r, slot: asSlot(r.slot) })),
      body,
    );
  }

  /** Images of linked products (public images of active products; none for a photo item). */
  private async views(rows: Row[]): Promise<ClosetItem[]> {
    const bySlug = new Map<string, string[]>();
    for (const r of rows) {
      if (r.shopSlug && r.productId) {
        bySlug.set(r.shopSlug, [...(bySlug.get(r.shopSlug) ?? []), r.productId]);
      }
    }
    const images = new Map<string, ClosetItem['image']>();
    for (const [slug, ids] of bySlug) {
      const shop = await this.shops.findBySlug(slug);
      if (!shop || shop.status !== 'ACTIVE') continue;
      const cards = await this.prisma.forShop(shop.id, (tx) =>
        this.catalog.cardsByIds(tx, shop.id, ids),
      );
      for (const [id, c] of cards) images.set(id, c.image);
    }
    return rows.map((r) => ({
      id: r.id,
      source: z.enum(['PURCHASE', 'LINK', 'PHOTO']).parse(r.source),
      categoryId: r.categoryId,
      slot: asSlot(r.slot),
      colorName: r.colorName,
      title: r.title,
      productId: r.productId,
      shopSlug: r.shopSlug,
      image: r.productId ? (images.get(r.productId) ?? null) : null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  // ---------- operator ----------

  async setEnabled(on: boolean, actorUserId: string, reason: string): Promise<void> {
    const before = await this.enabled();
    await this.settings.set(CLOSET_ENABLED_KEY, on);
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'SETTINGS_CHANGED',
      targetType: 'Setting',
      targetId: CLOSET_ENABLED_KEY,
      meta: { before, after: on, reason, via: 'cli' },
    });
  }

  /**
   * Users active in `month` (YYYY-MM, UTC) and whether they came back the next month; closet
   * users are those with an item recorded before the month ended.
   */
  async metric(month: string): Promise<ClosetMetric> {
    const m = /^(\d{4})-(\d{2})$/.exec(month);
    if (!m) throw new DomainError('VALIDATION_FAILED');
    const start = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
    const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
    const next = new Date(Date.UTC(Number(m[1]), Number(m[2]) + 1, 1));
    const [active, later] = await Promise.all([
      this.users.activeUserIds(start, end),
      this.users.activeUserIds(end, next),
    ]);
    const owners = new Set(
      (
        await this.db.closetItem.findMany({
          where: { createdAt: { lt: end }, userId: { in: [...active] } },
          select: { userId: true },
          distinct: ['userId'],
        })
      ).map((r) => r.userId),
    );
    let closetReturned = 0;
    let otherReturned = 0;
    for (const u of active) {
      if (!later.has(u)) continue;
      if (owners.has(u)) closetReturned += 1;
      else otherReturned += 1;
    }
    const closetUsers = owners.size;
    const otherUsers = active.size - closetUsers;
    const otherRate = otherUsers > 0 ? otherReturned / otherUsers : 0;
    const ratio =
      closetUsers > 0 && otherUsers > 0 && otherRate > 0
        ? closetReturned / closetUsers / otherRate
        : null;
    const verdict =
      closetUsers < CLOSET_METRIC_MIN_USERS
        ? 'TOO_FEW'
        : ratio !== null && ratio >= 2
          ? 'CONTINUE'
          : 'STOP';
    return { month, closetUsers, closetReturned, otherUsers, otherReturned, ratio, verdict };
  }
}

function asSlot(slot: string | null): StylistSlot | null {
  return STYLIST_SLOTS.find((s) => s === slot) ?? null;
}
