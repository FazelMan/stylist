import { createHmac, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ShopSiteView, WidgetV2Target } from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import { DomainError } from '../../../common/domain-error';
import { checkUrl } from '../../../common/safe-fetch';
import { ENV, type Env } from '../../../config/env';
import { PrismaService } from '../../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../../infra/redis.service';
import { AuditService } from '../../audit';
import { ExternalProductsService, ProductsService } from '../../catalog';
import { type ShopAccess, ShopsService } from '../../shops';
import { TryonService } from '../../tryon';

const MAX_SITES = 10;

function view(s: Prisma.ShopSiteGetPayload<object>): ShopSiteView {
  return {
    id: s.id,
    origin: s.origin,
    publicKey: s.publicKey,
    createdAt: s.createdAt.toISOString(),
  };
}

/** `https://Shop.example.com/x?y` → `https://shop.example.com`; null when not a web origin. */
export function normalizeOrigin(raw: string, allowPrivate: boolean): string | null {
  try {
    const url = checkUrl(raw, { allowPrivate });
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * The seller's own sites for widget v2 (M2.7, ADR 0026): each registered origin gets a public
 * `pk_` key. The widget asks `target` with that key and the page's product reference; the answer
 * is given only to a registered origin and says which buttons to show. The embed pages may be
 * framed by those origins only (frame-ancestors).
 */
@Injectable()
export class SitesService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(ExternalProductsService) private readonly external: ExternalProductsService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(TryonService) private readonly tryon: TryonService,
  ) {}

  async list(shopId: string): Promise<ShopSiteView[]> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.shopSite.findMany({ where: { shopId }, orderBy: { createdAt: 'asc' } }),
    );
    return rows.map(view);
  }

  async create(access: ShopAccess, rawOrigin: string): Promise<ShopSiteView> {
    const origin = normalizeOrigin(rawOrigin, this.env.INTEGRATIONS_ALLOW_PRIVATE);
    if (!origin) throw new DomainError('SITE_INVALID');
    const row = await this.prisma.forShop(access.shopId, async (tx) => {
      const existing = await tx.shopSite.findMany({ where: { shopId: access.shopId } });
      if (existing.some((s) => s.origin === origin)) throw new DomainError('SITE_TAKEN');
      if (existing.length >= MAX_SITES) throw new DomainError('SITE_INVALID');
      const created = await tx.shopSite.create({
        data: {
          shopId: access.shopId,
          origin,
          publicKey: `pk_${randomBytes(16).toString('base64url')}`,
        },
      });
      await this.audit.record(
        {
          actorUserId: access.userId,
          shopId: access.shopId,
          action: 'SITE_ADDED',
          targetType: 'ShopSite',
          targetId: created.id,
          meta: { origin },
        },
        tx,
      );
      return created;
    });
    return view(row);
  }

  async remove(access: ShopAccess, siteId: string): Promise<void> {
    await this.prisma.forShop(access.shopId, async (tx) => {
      const s = await tx.shopSite.findFirst({ where: { id: siteId, shopId: access.shopId } });
      if (!s) throw new DomainError('SITE_NOT_FOUND');
      await tx.shopSite.delete({ where: { id: siteId, shopId: access.shopId } });
      await this.audit.record(
        {
          actorUserId: access.userId,
          shopId: access.shopId,
          action: 'SITE_REMOVED',
          targetType: 'ShopSite',
          targetId: siteId,
          meta: { origin: s.origin },
        },
        tx,
      );
    });
  }

  private async limit(bucket: string, max: number): Promise<void> {
    const minute = Math.floor(Date.now() / 60_000);
    const key = `widget2:rl:${bucket}:${String(minute)}`;
    const used = await this.redis.incr(key);
    if (used === 1) await this.redis.expire(key, 70);
    if (used > max) {
      throw new DomainError('RATE_LIMITED', {
        retryAfterSeconds: 60 - (Math.floor(Date.now() / 1000) % 60),
      });
    }
  }

  /**
   * What the widget shows for `ref` (externalId, product id or SKU) on a site.
   * `origin` is the Origin header of the browser request, or — for the embed pages, rendered by
   * our web server — null, where the frame-ancestors header does the same job.
   */
  async target(
    publicKey: string,
    ref: string,
    origin: string | null,
    ip: string | null,
  ): Promise<WidgetV2Target> {
    if (
      !publicKey.startsWith('pk_') ||
      publicKey.length > 64 ||
      ref.length === 0 ||
      ref.length > 100
    ) {
      throw new DomainError('WIDGET_PRODUCT_NOT_FOUND');
    }
    // One key serves every shopper of a shop's site: a wider bucket than one address gets.
    await this.limit(`key:${publicKey}`, this.env.WIDGET_RATE_LIMIT * 10);
    // A browser call (with Origin) is limited per address too. The embed pages are rendered by
    // our web server, whose one address would share a bucket across all shops; they skip it.
    if (ip && origin !== null) {
      // The IP only as a keyed hash, never in Redis in the clear (no personal data).
      const h = createHmac('sha256', this.env.OTP_HMAC_SECRET).update(`w2:${ip}`).digest('hex');
      await this.limit(`ip:${h.slice(0, 32)}`, this.env.WIDGET_RATE_LIMIT);
    }
    const site = await this.prisma
      .unscoped('a public widget key names its shop; the shop is not known before the read')
      .shopSite.findUnique({ where: { publicKey } });
    if (!site) throw new DomainError('WIDGET_ORIGIN_DENIED');
    const origins = await this.prisma.forShop(site.shopId, (tx) =>
      tx.shopSite.findMany({ where: { shopId: site.shopId }, select: { origin: true } }),
    );
    const allowed = origins.map((o) => o.origin);
    if (origin !== null && !allowed.includes(origin.toLowerCase())) {
      throw new DomainError('WIDGET_ORIGIN_DENIED');
    }
    const shop = await this.shops.byId(site.shopId);
    if (shop.status !== 'ACTIVE') throw new DomainError('WIDGET_PRODUCT_NOT_FOUND');
    const productId = await this.external.resolveRef(site.shopId, ref);
    if (!productId) throw new DomainError('WIDGET_PRODUCT_NOT_FOUND');
    const product = await this.products.get(site.shopId, productId).catch(() => null);
    if (!product || product.status !== 'ACTIVE') throw new DomainError('WIDGET_PRODUCT_NOT_FOUND');
    // Forbidden categories and kids products never get a try-on button (CLAUDE.md prohibitions).
    const tryOn = (await this.tryon.availability(shop.slug, productId)).available;
    return {
      shopSlug: shop.slug,
      productId,
      sizeChart: product.measurements.length > 0,
      tryOn,
      origins: allowed,
    };
  }
}
