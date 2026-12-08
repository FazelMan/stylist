import { Inject, Injectable } from '@nestjs/common';
import {
  DEFAULT_PLAN,
  EMPTY_NEED,
  type FreshVariant,
  type OutfitTemplate,
  type PlanOptions,
  type PlannedOutfit,
  SLOT_SIZE_GROUP,
  STYLIST_GRAPH_VERSION,
  type SearchHit,
  type SlotCandidates,
  type StylistCandidate,
  type StylistNeed,
  type StylistOutfit,
  type StylistRequestBody,
  type StylistResponse,
  colorClass,
  normalizeFa,
  planOutfits,
  stylistNeedSchema,
  templatesForNeed,
  validateOutfit,
} from '@stylist/contracts';
import { z } from 'zod';
import { PrismaService } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { CategoriesService, PublicCatalogService } from '../catalog';
import { SearchService } from '../search';
import { ShopsService } from '../shops';
import { StorefrontService } from '../storefront';
import { parseStylistText } from './parse';

const CONFIG_KEY = 'stylist.config';
/** [پیکربندی] Shipping estimate per shop, λ per extra shop, candidates per slot, rate limit. */
const configSchema = z.object({
  shippingRial: z.string().regex(/^\d{1,12}$/),
  lambda: z.number().min(0).max(5),
  retrieve: z.number().int().min(10).max(50),
  perMinutePerIp: z.number().int().min(1).max(600),
});
const CONFIG_DEFAULT: z.infer<typeof configSchema> = {
  shippingRial: DEFAULT_PLAN.shippingRial.toString(),
  lambda: DEFAULT_PLAN.lambda,
  retrieve: 30,
  perMinutePerIp: 30,
};

interface Offer {
  hit: SearchHit;
  shopId: string;
  rank: number;
}

/**
 * Multi-shop stylist (phase-3 M3.1, ADR 0029). Reads only through public services: search for
 * candidates (organic ranking), catalog for variants in each shop's tenant transaction, shops for
 * ids. No AI call: the explanation is built from coded facts of the re-checked outfit.
 */
@Injectable()
export class StylistService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SearchService) private readonly search: SearchService,
    @Inject(PublicCatalogService) private readonly catalog: PublicCatalogService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(StorefrontService) private readonly storefront: StorefrontService,
  ) {}

  /** The need from the text and the form (form fields win), validated. */
  async need(body: StylistRequestBody): Promise<StylistNeed> {
    const parsed = parseStylistText(body.text, await this.categories.all());
    const defined = Object.fromEntries(
      // A null from the form (cleared field) does not override what the text said.
      Object.entries(body.need).filter(([, v]) => (v as unknown) != null),
    );
    return stylistNeedSchema.parse({ ...EMPTY_NEED, ...parsed, ...defined });
  }

  /** `shopIds` (M3.5): a platform-API key that embeds its own catalog only. */
  async plan(
    body: StylistRequestBody,
    ip: string,
    scope: { shopIds?: string[] } = {},
  ): Promise<StylistResponse> {
    const config = await this.settings.get(CONFIG_KEY, configSchema, CONFIG_DEFAULT);
    await this.storefront.rateLimit(ip, 'stylist', config.perMinutePerIp, 60);
    const need = await this.need(body);
    const base = { need, outfits: [], graphVersion: STYLIST_GRAPH_VERSION };
    const question = !need.budgetRial
      ? 'BUDGET'
      : !need.occasion
        ? 'OCCASION'
        : !need.gender
          ? 'GENDER'
          : null;
    if (question) return { ...base, question, empty: null };
    const templates = templatesForNeed(need);
    if (templates.length === 0) return { ...base, question: null, empty: 'NO_TEMPLATE' };

    const opts: PlanOptions = {
      budgetRial: BigInt(need.budgetRial ?? '0'),
      shippingRial: BigInt(config.shippingRial),
      sizes: need.sizes,
      lambda: config.lambda,
      perSlot: DEFAULT_PLAN.perSlot,
    };
    const offers = new Map<string, Offer>();
    const cache = new Map<string, Promise<StylistCandidate[]>>();
    for (const template of templates) {
      // The slots of a template are retrieved in parallel; a later template reuses them.
      const slots: SlotCandidates[] = await Promise.all(
        template.map(async (spec) => {
          const key = `${spec.slot}:${spec.categories.join(',')}`;
          let list = cache.get(key);
          if (!list) {
            list = this.candidates(spec, need, opts, config.retrieve, offers, scope.shopIds);
            cache.set(key, list);
          }
          return { slot: spec.slot, required: spec.required, candidates: await list };
        }),
      );
      const valid = await this.checked(planOutfits(slots, opts), template, opts);
      if (valid.length > 0) {
        return {
          ...base,
          question: null,
          empty: null,
          outfits: valid.map((o) => this.view(o, need, offers)),
        };
      }
    }
    return { ...base, question: null, empty: 'NOTHING_FITS' };
  }

  /** Candidates of one slot: search hits, then each shop's orderable variants. */
  private async candidates(
    spec: OutfitTemplate[number],
    need: StylistNeed,
    opts: PlanOptions,
    limit: number,
    offers: Map<string, Offer>,
    shopIds?: string[],
  ): Promise<StylistCandidate[]> {
    const group = SLOT_SIZE_GROUP[spec.slot];
    const size = group ? (need.sizes[group] ?? null) : null;
    const hits = (
      await this.search.stylistCandidates({
        categories: spec.categories,
        gender: need.gender ?? 'UNISEX',
        size,
        maxRial: opts.budgetRial,
        limit,
        ...(shopIds ? { shopIds } : {}),
      })
    ).filter((h) => !need.exclude.includes(h.productId));
    const byShop = new Map<string, { hit: SearchHit; rank: number }[]>();
    hits.forEach((hit, rank) => {
      byShop.set(hit.shopSlug, [...(byShop.get(hit.shopSlug) ?? []), { hit, rank }]);
    });
    const liked = need.colors.map(normalizeFa);
    const avoided = need.avoidColors.map(normalizeFa);
    const out: StylistCandidate[] = [];
    // Shops in parallel (one tenant transaction each), not one after another.
    const loaded = await Promise.all(
      [...byShop].map(async ([slug, list]) => {
        const shop = await this.shops.findBySlug(slug);
        if (!shop || shop.status !== 'ACTIVE') return null;
        const variants = await this.prisma.forShop(shop.id, (tx) =>
          this.catalog.stylistVariants(
            tx,
            shop.id,
            list.map((l) => l.hit.productId),
          ),
        );
        return { shop, list, variants };
      }),
    );
    for (const entry of loaded) {
      if (!entry) continue;
      const { shop, list, variants } = entry;
      for (const { hit, rank } of list) {
        offers.set(hit.productId, { hit, shopId: shop.id, rank });
        // One variant per color (the cheapest in the shopper's size, or in any size).
        const best = new Map<string, (typeof variants)[number]>();
        for (const v of variants) {
          if (v.productId !== hit.productId || !v.available) continue;
          if (size !== null && v.size !== size) continue;
          const prev = best.get(v.colorName);
          if (!prev || v.priceRial < prev.priceRial) best.set(v.colorName, v);
        }
        for (const v of best.values()) {
          const name = normalizeFa(v.colorName);
          let quality = 1 - (0.6 * rank) / Math.max(1, hits.length);
          if (liked.some((c) => name.includes(c))) quality += 0.25;
          if (avoided.some((c) => name.includes(c))) quality -= 0.6;
          out.push({
            productId: v.productId,
            variantId: v.variantId,
            shopId: shop.id,
            priceRial: v.priceRial,
            available: v.available,
            size: v.size,
            color: v.colorName,
            colorHex: v.colorHex,
            quality: Math.max(0, Math.min(1, quality)),
          });
        }
      }
    }
    return out;
  }

  /** Step 7: read price and stock again and keep only outfits without any violation. */
  private async checked(
    outfits: PlannedOutfit[],
    template: OutfitTemplate,
    opts: PlanOptions,
  ): Promise<PlannedOutfit[]> {
    const byShop = new Map<string, { productIds: Set<string>; variantIds: Set<string> }>();
    for (const o of outfits) {
      for (const it of o.items) {
        const e = byShop.get(it.candidate.shopId) ?? {
          productIds: new Set(),
          variantIds: new Set(),
        };
        e.productIds.add(it.candidate.productId);
        e.variantIds.add(it.candidate.variantId);
        byShop.set(it.candidate.shopId, e);
      }
    }
    const fresh = new Map<string, FreshVariant>();
    const read = await Promise.all(
      [...byShop].map(async ([shopId, e]) => ({
        shopId,
        rows: await this.prisma.forShop(shopId, (tx) =>
          this.catalog.stylistVariants(tx, shopId, [...e.productIds], [...e.variantIds]),
        ),
      })),
    );
    for (const { shopId, rows } of read) {
      for (const r of rows) {
        fresh.set(r.variantId, {
          priceRial: r.priceRial,
          available: r.available,
          size: r.size,
          shopId,
          productId: r.productId,
        });
      }
    }
    return outfits.filter((o) => validateOutfit(o, template, opts, fresh).length === 0);
  }

  private view(o: PlannedOutfit, need: StylistNeed, offers: Map<string, Offer>): StylistOutfit {
    const shops = new Set(o.items.map((i) => i.candidate.shopId));
    const facts: StylistOutfit['facts'] = [
      {
        code: 'WITHIN_BUDGET',
        params: { totalRial: o.totalRial.toString(), budgetRial: need.budgetRial ?? '0' },
      },
      shops.size === 1
        ? { code: 'ONE_SHOP', params: {} }
        : { code: 'SHOPS', params: { count: String(shops.size) } },
    ];
    if (o.kind === 'ECONOMY') facts.push({ code: 'CHEAPEST', params: {} });
    const neutral = o.items.some(
      (i) => colorClass(i.candidate.color, i.candidate.colorHex).kind === 'NEUTRAL',
    );
    if (o.items.length > 1 && neutral) facts.push({ code: 'NEUTRAL_BASE', params: {} });
    else if (o.items.length > 1 && o.harmony >= 0.75)
      facts.push({ code: 'COLORS_MATCH', params: {} });
    const sizes = Object.values(need.sizes).filter(Boolean);
    if (sizes.length > 0) facts.push({ code: 'YOUR_SIZE', params: { sizes: sizes.join('، ') } });
    if (need.owned.length > 0) {
      facts.push({ code: 'OWNED_SKIPPED', params: { slots: need.owned.join(',') } });
    }
    return {
      kind: o.kind,
      items: o.items.map((i) => {
        const offer = offers.get(i.candidate.productId);
        return {
          slot: i.slot,
          productId: i.candidate.productId,
          variantId: i.candidate.variantId,
          title: offer?.hit.title ?? '',
          shopSlug: offer?.hit.shopSlug ?? '',
          shopName: offer?.hit.shopName ?? '',
          color: i.candidate.color,
          size: i.candidate.size,
          priceRial: i.candidate.priceRial.toString(),
          image: offer?.hit.image ?? null,
        };
      }),
      itemsRial: o.itemsRial.toString(),
      shippingRial: o.shippingRial.toString(),
      totalRial: o.totalRial.toString(),
      shopCount: shops.size,
      facts,
    };
  }
}
