import { createHmac } from 'node:crypto';
import { Inject, Injectable, forwardRef } from '@nestjs/common';
import {
  type PublicProduct,
  type PublicShop,
  type ResponseOf,
  type StorefrontProductsQuery,
  type ClientEventsBody,
  type SizeFitAnswer,
  type PublicOutfit,
  type outfitFeedbackBody,
  buildOutfits,
  type orderIntentBody,
  type storefrontEndpoints,
  MARKETS_CONFIG_DEFAULT,
  MARKETS_CONFIG_KEY,
  MARKET_INFO,
  type Market,
  displayCurrencies,
  marketsConfigSchema,
} from '@stylist/contracts';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
// Direct file import: the storefront and catalog modules import each other (forwardRef).
import { AnalyticsService } from '../analytics';
import { ReferralsService } from '../billing';
import { FeedbackService } from '../feedback';
import { PublicCatalogService } from '../catalog';
import { ChannelsService, ShopsService } from '../shops';
import { OrderIntentsService } from './order-intents.service';
import { OrdersService } from './orders.service';
import { SettingsService } from '../../infra/settings.service';

type LiveShop = NonNullable<Awaited<ReturnType<ShopsService['findBySlug']>>>;

/**
 * Public storefront (phase-1 M1.4, docs/01 module `storefront`). A shop is found by slug, then
 * every read runs in that shop's tenant transaction. DRAFT shops are not public (Decision Q72).
 */
// The catalog and storefront modules import each other (Decision Q68). Decorator metadata would
// read the class as soon as this file loads, before the other module has finished loading (it
// crashes under tsx), so the parameter is typed through an alias and the class itself is read only
// lazily, inside forwardRef.
type PublicCatalog = InstanceType<typeof PublicCatalogService>;

@Injectable()
export class StorefrontService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(ChannelsService) private readonly channels: ChannelsService,
    // See the note above the class.
    @Inject(forwardRef(() => PublicCatalogService)) private readonly catalog: PublicCatalog,
    @Inject(OrderIntentsService) private readonly orderIntents: OrderIntentsService,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(ReferralsService) private readonly referrals: ReferralsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  /** ACTIVE or SUSPENDED shop; anything else is SHOP_NOT_FOUND. */
  private async visible(slug: string): Promise<LiveShop> {
    const shop = await this.shops.findBySlug(slug.toLowerCase());
    if (!shop || shop.status === 'DRAFT') throw new DomainError('SHOP_NOT_FOUND');
    return shop;
  }

  /** ACTIVE shop only: a suspended shop shows no products and takes no orders. */
  private async active(slug: string): Promise<LiveShop> {
    const shop = await this.visible(slug);
    if (shop.status !== 'ACTIVE') throw new DomainError('SHOP_NOT_FOUND');
    return shop;
  }

  async shop(slug: string): Promise<PublicShop> {
    const shop = await this.visible(slug);
    const base = {
      slug: shop.slug,
      name: shop.name,
      logoUrl: shop.logoUrl,
      brandColor: shop.brandColor,
      bio: shop.bio,
      city: shop.city,
      checkout: {
        enabled: shop.status === 'ACTIVE' && shop.checkoutEnabled,
        onlinePayment:
          shop.status === 'ACTIVE' && shop.checkoutEnabled && this.orders.onlinePayment,
      },
      // M3.5 (ADR 0033): the brand's own legal pages, and no platform name.
      whiteLabel:
        shop.whiteLabel && shop.whiteLabelTermsUrl && shop.whiteLabelPrivacyUrl
          ? { termsUrl: shop.whiteLabelTermsUrl, privacyUrl: shop.whiteLabelPrivacyUrl }
          : null,
      ...(await this.marketView(shop.market)),
    };
    if (shop.status === 'SUSPENDED') {
      return { ...base, status: 'SUSPENDED', channels: [], categories: [], colors: [], sizes: [] };
    }
    const channels = (await this.channels.list(shop.id))
      .filter((c) => c.enabled)
      .map((c) => ({ type: c.type, value: c.value, link: c.link }));
    const facets = await this.prisma.forShop(shop.id, (tx) => this.catalog.facets(tx, shop.id));
    return { ...base, status: 'ACTIVE', channels, ...facets };
  }

  /** M3.7 (ADR 0035): language, currency and the currencies a visitor may see prices in. */
  private async marketView(market: Market) {
    const config = await this.settings.get(
      MARKETS_CONFIG_KEY,
      marketsConfigSchema,
      MARKETS_CONFIG_DEFAULT,
    );
    const { locale, currency } = MARKET_INFO[market];
    const currencies = displayCurrencies(currency, config);
    const rates = Object.fromEntries(
      currencies.flatMap((c) => {
        const r = config.rates[c];
        return r ? [[c, r]] : [];
      }),
    );
    return { market, locale, currency, display: { currencies, rates } };
  }

  async products(
    slug: string,
    query: StorefrontProductsQuery,
  ): Promise<ResponseOf<typeof storefrontEndpoints.products>> {
    const shop = await this.active(slug);
    return this.prisma.forShop(shop.id, (tx) => this.catalog.list(tx, shop.id, query));
  }

  async product(slug: string, productId: string): Promise<PublicProduct> {
    const shop = await this.active(slug);
    return this.prisma.forShop(shop.id, (tx) =>
      this.catalog.get(
        tx,
        shop.id,
        productId,
        shop.showAiBadgeOnProductPhotos,
        shop.imageAbTest,
        shop.adviceExperiment,
      ),
    );
  }

  async sitemap(slug: string): Promise<ResponseOf<typeof storefrontEndpoints.sitemap>> {
    const shop = await this.active(slug);
    return {
      products: await this.prisma.forShop(shop.id, (tx) => this.catalog.sitemap(tx, shop.id)),
    };
  }

  /**
   * «با چی ست کنم؟» (M2.4): 2–3 outfits around an ACTIVE product from the same shop's available
   * products (deterministic engine in contracts). Only available colors and sizes take part.
   */
  async outfits(
    slug: string,
    productId: string,
    color: string | null,
  ): Promise<{ outfits: PublicOutfit[] }> {
    const shop = await this.active(slug);
    const candidates = await this.prisma.forShop(shop.id, (tx) =>
      this.catalog.outfitCandidates(tx, shop.id, productId),
    );
    const anchor = candidates.find((c) => c.id === productId);
    if (!anchor) {
      // An ACTIVE product with nothing available has no outfits; anything else is not found.
      await this.product(slug, productId);
      return { outfits: [] };
    }
    const byId = new Map(candidates.map((c) => [c.id, c]));
    const outfits = buildOutfits(anchor, color, candidates).map((o) => {
      const items = o.items.map((i) => {
        const p = byId.get(i.productId);
        if (!p) throw new Error('outfit item outside the candidates');
        return {
          productId: p.id,
          title: p.title,
          categoryName: p.categoryName,
          color: i.color,
          sizes: i.sizes,
          minPriceRial: i.minPriceRial,
          image: p.images.find((img) => img.colorName === i.color) ?? p.images[0] ?? null,
        };
      });
      const total = items.reduce((sum, i) => sum + BigInt(i.minPriceRial), 0n);
      return { items, facts: o.facts, totalRial: total.toString() };
    });
    return { outfits };
  }

  /** 👍/👎 on an outfit (M2.4): Feedback{target=STYLIST} with coded reasons; ids only. */
  async outfitFeedback(input: z.output<typeof outfitFeedbackBody>, ip: string): Promise<void> {
    await this.rateLimit(ip, 'outfit-feedback');
    const shop = await this.active(input.shopSlug);
    // Only this shop's ACTIVE products: feedback on unknown ids would pollute the evaluation data.
    const ids = [...new Set([input.productId, ...input.itemIds])];
    const known = await this.prisma.forShop(shop.id, (tx) =>
      this.catalog.countActive(tx, shop.id, ids),
    );
    if (known !== ids.length || !input.itemIds.includes(input.productId)) {
      throw new DomainError('PRODUCT_NOT_FOUND');
    }
    await this.feedback.record({
      actor: 'SHOPPER',
      target: 'STYLIST',
      shopId: shop.id,
      productId: input.productId,
      reasons: input.helpful ? [] : input.reasons,
      meta: { helpful: input.helpful, items: input.itemIds.join(',') },
    });
  }

  /**
   * Records an order-button click (task 2). No personal data: the IP is used only for a rate
   * limit, as an HMAC in the Redis key, and is never stored (Decision Q78).
   */
  async orderIntent(
    input: z.output<typeof orderIntentBody>,
    ip: string,
    sessionId: string | null = null,
  ): Promise<{ id: string }> {
    await this.rateLimit(ip);
    const shop = await this.active(input.shopSlug);
    const channels = await this.channels.list(shop.id);
    if (!channels.some((c) => c.enabled && c.type === input.channel)) {
      throw new DomainError('ORDER_CHANNEL_UNAVAILABLE');
    }
    // M2.9 (ADR 0028): a click from public search is counted (and, under a price model, charged)
    // only when the search module confirms the search; anything else is an ordinary click.
    const searchLogId = await this.referrals.checkRef(input.searchLogId);
    const intent = await this.prisma.forShop(shop.id, async (tx) => {
      const { priceRial } = await this.catalog.assertOrderable(
        tx,
        shop.id,
        input.productId,
        input.variantId,
      );
      const created = await this.orderIntents.create(tx, shop.id, {
        productId: input.productId,
        variantId: input.variantId,
        channel: input.channel,
        afterTryOn: input.afterTryOn,
        fitToken: input.fitToken,
        sessionId,
        sizeAdvice: input.sizeAdvice,
        imageArm: input.imageArm,
        searchLogId,
      });
      if (searchLogId !== null) {
        await this.referrals.accrue(tx, {
          shopId: shop.id,
          orderIntentId: created.id,
          productId: input.productId,
          searchLogId,
          priceRial,
        });
      }
      return created;
    });
    await this.analytics.track(
      'order_intent.clicked',
      { shopId: shop.id },
      {
        productId: input.productId,
        channel: input.channel,
        ...(input.imageArm ? { arm: input.imageArm } : {}),
      },
    );
    return intent;
  }

  /**
   * «سایز مناسب بود؟» from the link in the order text (M1.9 task 8): Feedback{target=SIZE_FIT},
   * once per order. The token is random; nothing personal is asked or stored.
   */
  async sizeFit(token: string, fit: SizeFitAnswer, ip: string): Promise<void> {
    await this.rateLimit(ip, 'order-fit');
    const intent = await this.orderIntents.answerFit(token);
    if (!intent) throw new DomainError('ORDER_FIT_NOT_FOUND');
    await this.feedback.record({
      actor: 'SHOPPER',
      target: 'SIZE_FIT',
      shopId: intent.shopId,
      productId: intent.productId,
      reasons: [],
      // M2.3: ordered size and the advisor's suggestion, to measure the advice against real fit.
      meta: {
        fit,
        variantId: intent.variantId,
        size: intent.size,
        adviceSize: intent.adviceSize,
        adviceConfidence: intent.adviceConfidence,
      },
    });
  }

  /**
   * Browser analytics of a storefront (docs/06 §6, M1.13): rate limited per IP (HMAC, Q151),
   * recorded only for a visible shop. Unknown shops are ignored without revealing anything.
   */
  async clientEvents(body: ClientEventsBody, ip: string): Promise<void> {
    await this.rateLimit(
      ip,
      'events',
      this.env.EVENTS_LIMIT_PER_IP,
      this.env.EVENTS_WINDOW_SECONDS,
    );
    const bySlug = new Map<string, ClientEventsBody['events']>();
    for (const e of body.events) bySlug.set(e.shopSlug, [...(bySlug.get(e.shopSlug) ?? []), e]);
    for (const [slug, events] of bySlug) {
      const shop = await this.visible(slug).catch(() => null);
      if (shop) await this.analytics.trackClient(shop.id, { sessionId: body.sessionId, events });
    }
  }

  /**
   * The shop of a public abuse report target (Q146): a shop, product or product image the
   * storefront shows. Anything not publicly visible is REPORT_TARGET_INVALID.
   */
  async reportTarget(t: {
    shopSlug: string;
    targetType: 'PRODUCT' | 'MEDIA' | 'SHOP';
    targetId: string;
    productId?: string | undefined;
  }): Promise<string> {
    try {
      const shop = await this.visible(t.shopSlug);
      if (t.targetType === 'SHOP') {
        if (t.targetId !== shop.id && t.targetId !== shop.slug)
          throw new DomainError('REPORT_TARGET_INVALID');
        return shop.id;
      }
      const product = await this.product(
        t.shopSlug,
        t.targetType === 'PRODUCT' ? t.targetId : (t.productId ?? ''),
      );
      if (t.targetType === 'MEDIA' && !product.images.some((i) => i.id === t.targetId)) {
        throw new DomainError('REPORT_TARGET_INVALID');
      }
      return shop.id;
    } catch (err) {
      if (err instanceof DomainError) throw new DomainError('REPORT_TARGET_INVALID');
      throw err;
    }
  }

  /** Per-IP limit of public writes (order clicks, abuse reports); the IP is kept only as an HMAC. */
  async rateLimit(
    ip: string,
    scope = 'order-intent',
    limit = this.env.ORDER_INTENT_LIMIT_PER_IP,
    window = this.env.ORDER_INTENT_WINDOW_SECONDS,
  ): Promise<void> {
    const id = createHmac('sha256', this.env.OTP_HMAC_SECRET).update(`ip:${ip}`).digest('hex');
    const key = `${scope}:ip:${id}`;
    const count = await this.redis.incr(key);
    await this.redis.expire(key, window, 'NX');
    if (count > limit) {
      const ttl = await this.redis.ttl(key);
      throw new DomainError('RATE_LIMITED', { retryAfterSeconds: ttl > 0 ? ttl : window });
    }
  }
}
