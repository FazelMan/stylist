import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  MARKETS,
  type Market,
  type MarketFeature,
  type ShopRoleName,
  marketAllows,
  type ShopView,
  checkSlug,
  slugCandidates,
  type slugAvailabilityResponse,
  type updateShopBody,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { AnalyticsService } from '../analytics';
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
  tryOnEnabled: boolean;
  tryOnMonthlyCap: number;
  tryOnShowCount: boolean;
  checkoutEnabled: boolean;
  imageAbTest: boolean;
  returnsConsent: boolean;
  adviceExperiment: boolean;
  whiteLabel: boolean;
  whiteLabelTermsUrl: string | null;
  whiteLabelPrivacyUrl: string | null;
  market: string;
}

/** The stored market (a CHECK constraint keeps it in the list). */
function asMarket(value: string): Market {
  return (MARKETS as readonly string[]).includes(value) ? (value as Market) : 'IR';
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
  tryOnEnabled: true,
  tryOnMonthlyCap: true,
  tryOnShowCount: true,
  checkoutEnabled: true,
  imageAbTest: true,
  returnsConsent: true,
  adviceExperiment: true,
  whiteLabel: true,
  whiteLabelTermsUrl: true,
  whiteLabelPrivacyUrl: true,
  market: true,
} as const;

const ADMIN_SHOP_SELECT = {
  id: true,
  slug: true,
  name: true,
  city: true,
  status: true,
  tryOnEnabled: true,
  whiteLabel: true,
  whiteLabelTermsUrl: true,
  whiteLabelPrivacyUrl: true,
  slaTier: true,
  createdAt: true,
} as const;

export interface SearchShopProfile {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'SUSPENDED';
  createdAt: Date;
  market: Market;
}

export interface AdminShopRow {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'SUSPENDED';
  tryOnEnabled: boolean;
  whiteLabel: boolean;
  whiteLabelTermsUrl: string | null;
  whiteLabelPrivacyUrl: string | null;
  slaTier: 'NONE' | 'STANDARD' | 'PREMIUM';
  createdAt: string;
}

function adminShopRow(
  s: Omit<AdminShopRow, 'createdAt' | 'slaTier'> & { createdAt: Date; slaTier: string },
): AdminShopRow {
  const slaTier = s.slaTier === 'STANDARD' || s.slaTier === 'PREMIUM' ? s.slaTier : 'NONE';
  return { ...s, slaTier, createdAt: s.createdAt.toISOString() };
}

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
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
  ) {}

  private view(shop: ShopRow, role: ShopRoleName): ShopView {
    const { logoKey, market, ...rest } = shop;
    return { ...rest, market: asMarket(market), logoUrl: this.media.publicUrl(logoKey), role };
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
      await this.analytics.track('shop.created', { shopId: shop.id, userId }, {});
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

  // ---------- central console (M1.11; guarded by the admin module) ----------

  /** Shops by name, slug or id, newest first; cursor = last id. */
  async adminSearch(q: {
    q?: string | undefined;
    status?: 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | undefined;
    cursor?: string | undefined;
    limit?: number | undefined;
  }): Promise<{ items: AdminShopRow[]; nextCursor: string | null }> {
    const limit = Math.min(Math.max(q.limit ?? 50, 1), 100);
    const text = q.q?.trim();
    const rows = await this.prisma.client.shop.findMany({
      where: {
        ...(q.status ? { status: q.status } : {}),
        ...(text
          ? {
              OR: [
                { id: text },
                { slug: { contains: text.toLowerCase() } },
                { name: { contains: text, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: ADMIN_SHOP_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    return {
      items: page.map(adminShopRow),
      nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
    };
  }

  /** M4.3: the shop's SLA tier (Enterprise = STANDARD or PREMIUM). */
  async slaTierOf(shopId: string): Promise<'NONE' | 'STANDARD' | 'PREMIUM'> {
    const shop = await this.prisma.client.shop.findUnique({
      where: { id: shopId },
      select: { slaTier: true },
    });
    if (!shop) throw new DomainError('SHOP_NOT_FOUND');
    return shop.slaTier === 'STANDARD' || shop.slaTier === 'PREMIUM' ? shop.slaTier : 'NONE';
  }

  async adminGet(shopId: string): Promise<AdminShopRow> {
    const shop = await this.prisma.client.shop.findUnique({
      where: { id: shopId },
      select: ADMIN_SHOP_SELECT,
    });
    if (!shop) throw new DomainError('SHOP_NOT_FOUND');
    return adminShopRow(shop);
  }

  /** Name and slug of these shops. */
  async namesOf(ids: string[]): Promise<Map<string, { name: string; slug: string }>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.client.shop.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, slug: true },
    });
    return new Map(rows.map((r) => [r.id, { name: r.name, slug: r.slug }]));
  }

  /** What the public search shows and scores of these shops (M2.1). */
  async searchProfiles(ids: string[]): Promise<Map<string, SearchShopProfile>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.client.shop.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        slug: true,
        name: true,
        city: true,
        status: true,
        createdAt: true,
        market: true,
      },
    });
    return new Map(rows.map((r) => [r.id, { ...r, market: asMarket(r.market) }]));
  }

  /** ACTIVE shops (full search reindex). */
  async activeIds(): Promise<string[]> {
    const rows = await this.prisma.client.shop.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => r.id);
  }

  /** Shop id of each slug that exists (CSV batch rows). */
  async idsBySlugs(slugs: string[]): Promise<Map<string, string>> {
    if (slugs.length === 0) return new Map();
    const rows = await this.prisma.client.shop.findMany({
      where: { slug: { in: slugs } },
      select: { id: true, slug: true },
    });
    return new Map(rows.map((r) => [r.slug, r.id]));
  }

  /** Shops for a batch grant filter (not suspended). */
  async idsForBatch(f: { createdFrom?: Date; createdTo?: Date }): Promise<string[]> {
    const rows = await this.prisma.client.shop.findMany({
      where: {
        status: { not: 'SUSPENDED' },
        ...(f.createdFrom || f.createdTo
          ? {
              createdAt: {
                ...(f.createdFrom ? { gte: f.createdFrom } : {}),
                ...(f.createdTo ? { lt: f.createdTo } : {}),
              },
            }
          : {}),
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => r.id);
  }

  /**
   * Suspends or reinstates a shop (Q143, SUPER_ADMIN only). The storefront shows the suspension
   * notice at once. Reinstating restores the status the shop had before (kept in the audit
   * entry), so a shop that was live goes live again.
   */
  /** M3.5 (ADR 0033): White Label and SLA tier of a shop, set from the console and audited. */
  async setWhiteLabel(
    shopId: string,
    v: {
      whiteLabel: boolean;
      termsUrl: string | null;
      privacyUrl: string | null;
      slaTier: 'NONE' | 'STANDARD' | 'PREMIUM';
      reason: string;
    },
    actorUserId: string,
    request: Record<string, string>,
  ): Promise<AdminShopRow> {
    const shop = await this.prisma.forShop(shopId, async (tx) => {
      const current = await tx.shop.findUnique({
        where: { id: shopId },
        select: ADMIN_SHOP_SELECT,
      });
      if (!current) throw new DomainError('SHOP_NOT_FOUND');
      const updated = await tx.shop.update({
        where: { id: shopId },
        data: {
          whiteLabel: v.whiteLabel,
          whiteLabelTermsUrl: v.termsUrl,
          whiteLabelPrivacyUrl: v.privacyUrl,
          slaTier: v.slaTier,
        },
        select: ADMIN_SHOP_SELECT,
      });
      await this.audit.record(
        {
          actorUserId,
          shopId,
          action: 'SHOP_WHITE_LABEL_CHANGED',
          targetType: 'Shop',
          targetId: shopId,
          meta: {
            before: { whiteLabel: current.whiteLabel, slaTier: current.slaTier },
            after: { whiteLabel: v.whiteLabel, slaTier: v.slaTier },
            reason: v.reason,
            request,
          },
        },
        tx,
      );
      return updated;
    });
    return adminShopRow(shop);
  }

  /** M3.7: refuses a feature the shop's market does not have yet (MARKET_FEATURE_UNAVAILABLE). */
  private async assertMarketAllows(
    tx: TenantTx,
    shopId: string,
    features: readonly MarketFeature[],
  ): Promise<void> {
    const row = await tx.shop.findUnique({ where: { id: shopId }, select: { market: true } });
    if (!row) throw new DomainError('SHOP_NOT_FOUND');
    const market = asMarket(row.market);
    if (features.some((f) => !marketAllows(market, f))) {
      throw new DomainError('MARKET_FEATURE_UNAVAILABLE');
    }
  }

  /** M3.7: shops outside Iran (kept out of the Iran trend index, M3.6). */
  async idsOutsideIran(): Promise<Set<string>> {
    const rows = await this.prisma.client.shop.findMany({
      where: { market: { not: 'IR' } },
      select: { id: true },
    });
    return new Set(rows.map((r) => r.id));
  }

  /** M3.7: the market of a shop (its currency and language). */
  async marketOf(shopId: string): Promise<Market> {
    const row = await this.prisma.client.shop.findUnique({
      where: { id: shopId },
      select: { market: true },
    });
    if (!row) throw new DomainError('SHOP_NOT_FOUND');
    return asMarket(row.market);
  }

  /**
   * M3.7 (ADR 0035): moves a shop to another market (platform console, audited). The caller has
   * checked that the market is enabled and that the shop has no product yet (its amounts are in
   * the market's currency). Features the new market does not have yet are switched off.
   */
  async setMarket(
    shopId: string,
    market: Market,
    actorUserId: string,
    reason: string,
  ): Promise<{ before: Market; after: Market; switchedOff: string[] }> {
    return this.prisma.forShop(shopId, async (tx) => {
      const current = await tx.shop.findUnique({
        where: { id: shopId },
        select: {
          market: true,
          checkoutEnabled: true,
          tryOnEnabled: true,
          feedExportEnabled: true,
        },
      });
      if (!current) throw new DomainError('SHOP_NOT_FOUND');
      const before = asMarket(current.market);
      const switchedOff = [
        ...(current.checkoutEnabled && !marketAllows(market, 'CHECKOUT')
          ? ['checkoutEnabled']
          : []),
        ...(current.tryOnEnabled && !marketAllows(market, 'CONSUMER_TRYON')
          ? ['tryOnEnabled']
          : []),
        ...(current.feedExportEnabled && !marketAllows(market, 'FEEDS')
          ? ['feedExportEnabled']
          : []),
      ];
      await tx.shop.update({
        where: { id: shopId },
        data: {
          market,
          ...Object.fromEntries(switchedOff.map((f) => [f, false])),
        },
      });
      await this.audit.record(
        {
          actorUserId,
          shopId,
          action: 'SHOP_MARKET_CHANGED',
          targetType: 'Shop',
          targetId: shopId,
          meta: { before, after: market, switchedOff, reason },
        },
        tx,
      );
      return { before, after: market, switchedOff };
    });
  }

  /**
   * M4.1 (ADR 0036): records or withdraws the training permission of the seller's contract
   * (platform operator, audited). `ref` names the signed contract.
   */
  async setTrainingConsent(
    shopId: string,
    on: boolean,
    ref: string | null,
    actorUserId: string,
    reason: string,
  ): Promise<{ before: boolean; after: boolean }> {
    if (on && !ref?.trim()) throw new DomainError('VALIDATION_FAILED');
    return this.prisma.forShop(shopId, async (tx) => {
      const current = await tx.shop.findUnique({
        where: { id: shopId },
        select: { trainingConsent: true },
      });
      if (!current) throw new DomainError('SHOP_NOT_FOUND');
      await tx.shop.update({
        where: { id: shopId },
        data: on
          ? {
              trainingConsent: true,
              trainingConsentAt: new Date(),
              trainingConsentRef: ref?.trim() ?? null,
            }
          : { trainingConsent: false, trainingConsentAt: null, trainingConsentRef: null },
      });
      await this.audit.record(
        {
          actorUserId,
          shopId,
          action: 'SHOP_TRAINING_CONSENT_CHANGED',
          targetType: 'Shop',
          targetId: shopId,
          meta: {
            before: current.trainingConsent,
            after: on,
            ref: on ? ref?.trim() : null,
            reason,
          },
        },
        tx,
      );
      return { before: current.trainingConsent, after: on };
    });
  }

  /** M4.1: shops whose contract permits training (system path: ids only). */
  async trainingConsentedIds(): Promise<string[]> {
    const rows = await this.prisma.client.shop.findMany({
      where: { trainingConsent: true },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => r.id);
  }

  async setSuspended(
    shopId: string,
    suspended: boolean,
    reason: string,
    actorUserId: string,
    request: Record<string, string>,
  ): Promise<AdminShopRow> {
    const shop = await this.prisma.forShop(shopId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM shops WHERE id = ${shopId} FOR UPDATE`;
      const current = await tx.shop.findUnique({
        where: { id: shopId },
        select: ADMIN_SHOP_SELECT,
      });
      if (!current) throw new DomainError('SHOP_NOT_FOUND');
      if ((current.status === 'SUSPENDED') === suspended) return current;
      let target: 'DRAFT' | 'ACTIVE' | 'SUSPENDED' = 'SUSPENDED';
      if (!suspended) {
        const last = await this.audit.latestMeta('SHOP_SUSPENDED', shopId, shopId, tx);
        const before = (last as { before?: unknown } | null)?.before;
        target = before === 'ACTIVE' ? 'ACTIVE' : 'DRAFT';
      }
      const updated = await tx.shop.update({
        where: { id: shopId },
        data: { status: target },
        select: ADMIN_SHOP_SELECT,
      });
      await this.audit.record(
        {
          actorUserId,
          shopId,
          action: suspended ? 'SHOP_SUSPENDED' : 'SHOP_UNSUSPENDED',
          targetType: 'Shop',
          targetId: shopId,
          meta: { before: current.status, after: target, reason, request },
        },
        tx,
      );
      return updated;
    });
    return adminShopRow(shop);
  }

  /** Public data of a shop for the storefront (M1.4); null when no shop has this slug. */
  async findBySlug(slug: string): Promise<Omit<ShopView, 'role'> | null> {
    const shop = await this.prisma.client.shop.findUnique({ where: { slug }, select: SHOP_SELECT });
    if (!shop) return null;
    const { logoKey, market, ...rest } = shop;
    return { ...rest, market: asMarket(market), logoUrl: this.media.publicUrl(logoKey) };
  }

  /** ACTIVE shops for the public directory (M2.6): newest first, optional city; no paid order. */
  async activeDirectory(q: {
    city?: string | undefined;
    cursor?: string | undefined;
    take: number;
  }): Promise<
    {
      id: string;
      slug: string;
      name: string;
      logoUrl: string | null;
      city: string | null;
      bio: string | null;
    }[]
  > {
    const rows = await this.prisma.client.shop.findMany({
      where: { status: 'ACTIVE', ...(q.city ? { city: q.city } : {}) },
      select: { id: true, slug: true, name: true, logoKey: true, city: true, bio: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.take,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    return rows.map(({ logoKey, ...r }) => ({ ...r, logoUrl: this.media.publicUrl(logoKey) }));
  }

  async createdAt(shopId: string): Promise<Date> {
    const s = await this.prisma.client.shop.findUnique({
      where: { id: shopId },
      select: { createdAt: true },
    });
    if (!s) throw new DomainError('SHOP_NOT_FOUND');
    return s.createdAt;
  }

  /** M2.7 (ADR 0026): whether the shop publishes its product feeds. */
  async feedExportEnabled(shopId: string): Promise<boolean> {
    const s = await this.prisma.client.shop.findUnique({
      where: { id: shopId },
      select: { feedExportEnabled: true },
    });
    if (!s) throw new DomainError('SHOP_NOT_FOUND');
    return s.feedExportEnabled;
  }

  /** M2.7: the OWNER turns the public product feeds on or off (audited). */
  async setFeedExport(access: ShopAccess, enabled: boolean): Promise<void> {
    await this.prisma.client.$transaction(async (tx) => {
      if (enabled) await this.assertMarketAllows(tx, access.shopId, ['FEEDS']);
      await tx.shop.update({ where: { id: access.shopId }, data: { feedExportEnabled: enabled } });
      await this.audit.record(
        {
          actorUserId: access.userId,
          shopId: access.shopId,
          action: 'FEED_EXPORT_CHANGED',
          targetType: 'Shop',
          targetId: access.shopId,
          meta: { enabled },
        },
        tx,
      );
    });
  }

  /** M2.7: a visible shop whose public feeds are on (by its slug), else null. */
  async feedExportShop(slug: string): Promise<{ id: string; slug: string; name: string } | null> {
    const s = await this.prisma.client.shop.findUnique({
      where: { slug },
      select: {
        id: true,
        slug: true,
        name: true,
        status: true,
        feedExportEnabled: true,
        market: true,
      },
    });
    if (
      !s ||
      s.status !== 'ACTIVE' ||
      !s.feedExportEnabled ||
      !marketAllows(asMarket(s.market), 'FEEDS')
    )
      return null;
    return { id: s.id, slug: s.slug, name: s.name };
  }

  /** A shop by id, without the caller's role (the try-on settings of the seller, M1.9). */
  async byId(shopId: string): Promise<Omit<ShopView, 'role'>> {
    const shop = await this.prisma.client.shop.findUnique({
      where: { id: shopId },
      select: SHOP_SELECT,
    });
    if (!shop) throw new DomainError('SHOP_NOT_FOUND');
    const { logoKey, market, ...rest } = shop;
    return { ...rest, market: asMarket(market), logoUrl: this.media.publicUrl(logoKey) };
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
        // M3.7: payment and buyer try-on wait for the market's legal and payment review.
        const needs: MarketFeature[] = [
          ...(input.checkoutEnabled === true ? (['CHECKOUT'] as const) : []),
          ...(input.tryOnEnabled === true ? (['CONSUMER_TRYON'] as const) : []),
        ];
        if (needs.length > 0) await this.assertMarketAllows(tx, access.shopId, needs);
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
