import type { ExpertPurchase } from '../jobs';
import { Inject, Injectable } from '@nestjs/common';
import {
  DEFAULT_PLAN,
  EMPTY_NEED,
  OCCASION_FALLBACK,
  type FreshVariant,
  type OutfitTemplate,
  type PlanOptions,
  type PlannedOutfit,
  type PublicImage,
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
  mergeExpertNeed,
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
import { RadarService } from '../radar';
import { SearchService } from '../search';
import { ShopsService } from '../shops';
import { StorefrontService } from '../storefront';
import { childRequest, parseStylistText } from './parse';
import { preferredSize } from './sizes';
import { type ExpertReading, StylistExpertService } from './stylist-expert.service';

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

/**
 * [پیکربندی] Other names shops use for a piece the shopper named (any one may match): Iranian shops
 * mostly call joggers «شلوار اسلش»; a hoodie is a «سویشرت کلاه‌دار» (the search synonyms already
 * join هودی and سویشرت). Owner, 1405/09/24.
 */
const STYLE_ALSO: Record<string, string> = {
  جاگر: 'اسلش گرمکن',
  اسلش: 'جاگر گرمکن',
  گرمکن: 'اسلش جاگر',
  هودی: 'کلاه‌دار',
};

/** No budget given: no price limit (1,000 billion rial; the plan needs a number). */
const NO_BUDGET_RIAL = 10n ** 12n;
/** No occasion given or understood: everyday outfits. */
const DEFAULT_OCCASION = 'CASUAL' as const;
/** Outfits shown at most (one plan gives up to three; an unknown gender may give two plans). */
const MAX_OUTFITS = 3;

/** The named pieces stay required; every other slot is added only where the budget allows. */
function onlyItemRequired(template: OutfitTemplate, items: readonly string[]): OutfitTemplate {
  return template.map((spec) => {
    const only = spec.categories.length === 1 ? spec.categories[0] : undefined;
    return only && items.includes(only) ? spec : { ...spec, required: false };
  });
}

interface ColorOffer {
  image: PublicImage | null;
  sizes: string[];
  choices: { variantId: string; size: string; priceRial: string }[];
}
interface Offer {
  hit: SearchHit;
  shopId: string;
  rank: number;
  /** Per color of a platform product: its photo (if the shop tagged one) and orderable sizes. */
  colors?: Map<string, ColorOffer>;
}

/** [پیکربندی] A piece over this many times the slot's median price loses `PRICEY_LOSS` quality. */
const PRICEY_TIMES = 2.5;
const PRICEY_LOSS = 0.35;

/**
 * ADR 0058: the shop key of a radar brand in an outfit. Not a platform shop id (no tenant, never
 * ordered); one brand still counts as one shop for shipping and for «one shop» outfits.
 */
const RADAR_SHOP = 'radar:';
const isRadar = (shopId: string) => shopId.startsWith(RADAR_SHOP);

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
    @Inject(RadarService) private readonly radar: RadarService,
    @Inject(StylistExpertService) private readonly expert: StylistExpertService,
  ) {}

  /** The need from the text and the form (form fields win), validated. */
  async need(body: StylistRequestBody): Promise<StylistNeed> {
    return (await this.understand(body)).need;
  }

  /**
   * The need from the rules, the stylist expert's reading of any wording (ADR 0061, when it is
   * on and answers in time) and the form; form fields win, then what the rules read for sure.
   */
  async understand(
    body: StylistRequestBody,
    askExpert = true,
    purchase?: ExpertPurchase,
  ): Promise<{ need: StylistNeed; expert: ExpertReading | null }> {
    const all = await this.categories.all();
    const parsed = parseStylistText(body.text, all);
    const rules = stylistNeedSchema.parse({ ...EMPTY_NEED, ...parsed });
    const expert =
      askExpert && body.text.trim() ? await this.expert.read(body.text, purchase) : null;
    const read = expert
      ? mergeExpertNeed(rules, expert.answer, new Set(all.map((c) => c.id)))
      : rules;
    const defined = Object.fromEntries(
      // A null from the form (cleared field) does not override what the text said.
      Object.entries(body.need).filter(([, v]) => (v as unknown) != null),
    );
    // Named pieces add up: the form's (an empty list by default) and the text's.
    const items = [
      ...new Set([...((defined.items as string[] | undefined) ?? []), ...read.items]),
    ].slice(0, 3);
    return { need: stylistNeedSchema.parse({ ...read, ...defined, items }), expert };
  }

  /** `shopIds` (M3.5): a platform-API key that embeds its own catalog only. */
  async plan(
    body: StylistRequestBody,
    ip: string,
    scope: { shopIds?: string[]; purchase?: ExpertPurchase } = {},
  ): Promise<StylistResponse> {
    const config = await this.settings.get(CONFIG_KEY, configSchema, CONFIG_DEFAULT);
    await this.storefront.rateLimit(ip, 'stylist', config.perMinutePerIp, 60);
    // A child's clothes, read by the rules: no outfit, and no expert request spent on it.
    const child = childRequest(body.text);
    const { need, expert } = await this.understand(body, !child, scope.purchase);
    const base = {
      need,
      outfits: [],
      fallback: null,
      itemNames: [],
      graphVersion: STYLIST_GRAPH_VERSION,
      expert: expert
        ? {
            jobId: expert.jobId,
            vibe: expert.answer.vibe,
            forChild: expert.answer.forChild,
          }
        : null,
    };
    // Owner, 1405/09/22: the text is the only required field. Budget, occasion and gender come
    // from the text or the form; what is still missing gets a default instead of a question.
    if (!body.text.trim()) return { ...base, question: 'TEXT', empty: null };
    // ADR 0061: the stylist dresses adults only (CLAUDE.md: no try-on or styling of children).
    if (child || expert?.answer.forChild) return { ...base, question: null, empty: 'FOR_CHILD' };
    const occasion = need.occasion ?? DEFAULT_OCCASION;
    // Gender unknown: women's outfits first, then men's.
    const genders = need.gender ? [need.gender] : (['FEMALE', 'MALE'] as const);
    const opts: PlanOptions = {
      budgetRial: need.budgetRial ? BigInt(need.budgetRial) : NO_BUDGET_RIAL,
      shippingRial: BigInt(config.shippingRial),
      sizes: need.sizes,
      lambda: config.lambda,
      perSlot: DEFAULT_PLAN.perSlot,
    };
    const strictColor = /(?:^|\s)(?:فقط|حتما|صرفا|only)(?:\s|$)/u.test(normalizeFa(body.text));
    const offers = new Map<string, Offer>();
    const outfits: StylistOutfit[] = [];
    let anyTemplate = false;
    let anyCandidate = false;
    // Named items («یه شال میخوام») some shop actually has.
    const itemsFound = new Set<string>();
    // Slot candidates per gender, shared by every template, occasion and pass.
    const caches = new Map<string, Map<string, Promise<StylistCandidate[]>>>();
    // Owner, 1405/09/23: an ordinary request must not come back empty when something close exists.
    // First as asked; then the nearest occasions (no men's shirt for the office in any shop); then,
    // when a piece was named with a budget («تیشرت زیر یک میلیون»), the budget for that piece.
    const occasions = [occasion, ...OCCASION_FALLBACK[occasion]];
    const passes = need.items.length > 0 && need.budgetRial !== null ? [false, true] : [false];
    let fallback: StylistResponse['fallback'] = null;
    search: for (const itemOnly of passes) {
      for (const occ of occasions) {
        for (const gender of genders) {
          const forGender: StylistNeed = { ...need, occasion: occ, gender };
          const templates = templatesForNeed(forGender).map((t) =>
            itemOnly ? onlyItemRequired(t, need.items) : t,
          );
          anyTemplate ||= templates.length > 0;
          const cache = caches.get(gender) ?? new Map<string, Promise<StylistCandidate[]>>();
          caches.set(gender, cache);
          for (const template of templates) {
            if (need.anchor && !template.some((x) => x.slot === need.anchor?.slot)) continue;
            // The slots of a template are retrieved in parallel; a later template reuses them.
            const slots: SlotCandidates[] = await Promise.all(
              template.map(async (spec) => {
                const key = `${spec.slot}:${spec.categories.join(',')}`;
                let list = cache.get(key);
                if (!list) {
                  list = this.candidates(
                    spec,
                    forGender,
                    opts,
                    config.retrieve,
                    offers,
                    strictColor,
                    scope.shopIds,
                  );
                  cache.set(key, list);
                }
                return {
                  slot: spec.slot,
                  required: spec.required || need.anchor?.slot === spec.slot,
                  candidates: await list,
                };
              }),
            );
            anyCandidate ||= slots.some((sl) => sl.candidates.length > 0);
            template.forEach((spec, i) => {
              const only = spec.categories.length === 1 ? spec.categories[0] : undefined;
              if (only && need.items.includes(only) && (slots[i]?.candidates.length ?? 0) > 0) {
                itemsFound.add(only);
              }
            });
            const valid = await this.checked(planOutfits(slots, opts), template, opts);
            if (valid.length > 0) {
              outfits.push(...valid.map((o) => this.view(o, need, offers)));
              break;
            }
          }
          if (outfits.length >= MAX_OUTFITS) break;
        }
        if (outfits.length > 0) {
          if (occ !== occasion || itemOnly) {
            fallback = { occasion: occ !== occasion ? occ : null, itemOnly };
          }
          break search;
        }
      }
    }
    const names = new Map((await this.categories.all()).map((c) => [c.id, c.nameFa] as const));
    const itemNames = need.items.map((c) => names.get(c) ?? c);
    if (outfits.length > 0) {
      return {
        ...base,
        question: null,
        empty: null,
        fallback,
        itemNames,
        outfits: outfits.slice(0, MAX_OUTFITS),
      };
    }
    // NO_PRODUCTS only when no limit of the shopper hid them: budget and size filter the search.
    const limited = need.budgetRial !== null || Object.keys(need.sizes).length > 0;
    // A named item no shop has (in any template tried) is «no products», not «nothing fits».
    const itemMissing = need.items.some((c) => !itemsFound.has(c));
    const empty = !anyTemplate
      ? 'NO_TEMPLATE'
      : (!anyCandidate || itemMissing) && !limited
        ? 'NO_PRODUCTS'
        : 'NOTHING_FITS';
    return { ...base, question: null, empty, fallback: null, itemNames };
  }

  /** Candidates of one slot: search hits, then each shop's orderable variants. */
  private async candidates(
    spec: OutfitTemplate[number],
    need: StylistNeed,
    opts: PlanOptions,
    limit: number,
    offers: Map<string, Offer>,
    strictColor: boolean,
    shopIds?: string[],
  ): Promise<StylistCandidate[]> {
    const group = SLOT_SIZE_GROUP[spec.slot];
    const size = group ? (need.sizes[group] ?? null) : null;
    const query = (text?: string) =>
      this.search.stylistCandidates({
        categories: spec.categories,
        ...(need.anchor?.slot === spec.slot ? { productId: need.anchor.productId } : {}),
        gender: need.gender ?? 'UNISEX',
        size,
        maxRial: opts.budgetRial,
        limit,
        ...(shopIds ? { shopIds } : {}),
        // ADR 0058: radar brands too, except for a platform-API key's own catalog.
        external: !shopIds,
        ...(text ? { text } : {}),
      });
    // The shopper's word for this piece («جاگر»): pieces with it first; none at all, then the
    // category alone (owner, 1405/09/24).
    const only = spec.categories.length === 1 ? spec.categories[0] : undefined;
    const style = only ? need.styles[only] : undefined;
    // ADR 0061: the expert's words shops use for the piece; the fixed list when it gave none.
    const also = (only ? need.also[only] : undefined) ?? [];
    const words = style ? [style, ...(also.length > 0 ? also : [STYLE_ALSO[style] ?? ''])] : also;
    let found = words.length > 0 ? await query([...new Set(words)].join(' ').trim()) : [];
    if (found.length === 0) found = await query();
    const hits = found.filter((h) => !need.exclude.includes(h.productId));
    const byShop = new Map<string, { hit: SearchHit; rank: number }[]>();
    // A color asked for this piece only («هودی مشکی») wins over the outfit's colors (ADR 0061).
    const pieceColor = only ? need.pieceColors[only] : undefined;
    const liked = (pieceColor ? [pieceColor] : need.colors).map(normalizeFa);
    const avoided = need.avoidColors.map(normalizeFa);
    const out: StylistCandidate[] = [];
    const preferred = need.taste?.prefer.map(normalizeFa) ?? [];
    const discouraged = need.taste?.avoid.map(normalizeFa) ?? [];
    const score = (color: string, rank: number) => {
      const title =
        normalizeFa(hits[rank]?.title ?? '') +
        (pieceColor || liked.length || avoided.length ? '' : ' ' + normalizeFa(color));
      const name = normalizeFa(color);
      let quality = 1 - (0.6 * rank) / Math.max(1, hits.length);
      if (preferred.some((word) => word && title.includes(word))) quality += 0.18;
      if (discouraged.some((word) => word && title.includes(word))) quality -= 0.22;
      if (liked.some((c) => name.includes(c))) quality += 0.25;
      if (avoided.some((c) => name.includes(c))) quality -= 0.6;
      return Math.max(0, Math.min(1, quality));
    };
    hits.forEach((hit, rank) => {
      if (hit.kind !== 'EXTERNAL') {
        byShop.set(hit.shopSlug, [...(byShop.get(hit.shopSlug) ?? []), { hit, rank }]);
        return;
      }
      // ADR 0058: a radar item has no variants here: one piece per colour it is sold in (the
      // search already kept only items in the shopper's size when one was given).
      const shopId = `${RADAR_SHOP}${hit.shopSlug}`;
      offers.set(hit.productId, { hit, shopId, rank });
      const colors = hit.colors.length > 0 ? hit.colors : [''];
      colors.forEach((color, i) => {
        out.push({
          productId: hit.productId,
          variantId: `${hit.productId}:${String(i)}`,
          shopId,
          priceRial: BigInt(hit.minPriceRial),
          available: true,
          size: size ?? '',
          color,
          colorHex: null,
          quality: score(color, rank),
        });
      });
    });
    // Shops in parallel (one tenant transaction each), not one after another.
    const loaded = await Promise.all(
      [...byShop].map(async ([slug, list]) => {
        const shop = await this.shops.findBySlug(slug);
        if (!shop || shop.status !== 'ACTIVE') return null;
        const ids = list.map((l) => l.hit.productId);
        const [variants, images] = await this.prisma.forShop(shop.id, (tx) =>
          Promise.all([
            this.catalog.stylistVariants(tx, shop.id, ids),
            this.catalog.stylistImages(tx, shop.id, ids),
          ]),
        );
        return { shop, list, variants, images };
      }),
    );
    for (const entry of loaded) {
      if (!entry) continue;
      const { shop, list, variants, images } = entry;
      for (const { hit, rank } of list) {
        const own = variants.filter((v) => v.productId === hit.productId && v.available);
        const photos = images.get(hit.productId) ?? [];
        const colors = new Map<string, ColorOffer>();
        for (const color of new Set(own.map((v) => v.colorName))) {
          const choices = own
            .filter((v) => v.colorName === color)
            .map((v) => ({
              variantId: v.variantId,
              size: v.size,
              priceRial: v.priceRial.toString(),
            }));
          colors.set(color, {
            choices,
            image: photos.find((p) => p.colorName === color) ?? null,
            sizes: [...new Set(choices.map((v) => v.size))],
          });
        }
        offers.set(hit.productId, { hit, shopId: shop.id, rank, colors });
        // One variant per color: in the shopper's size, or (none given) in the middle size of
        // that color; the cheapest of those.
        const best = new Map<string, (typeof variants)[number]>();
        for (const v of own) {
          const want = size ?? preferredSize(colors.get(v.colorName)?.sizes ?? []);
          if (v.size !== want) continue;
          const prev = best.get(v.colorName);
          if (!prev || v.priceRial < prev.priceRial) best.set(v.colorName, v);
        }
        for (const v of best.values()) {
          if (
            need.anchor?.slot === spec.slot &&
            need.anchor.color &&
            v.colorName !== need.anchor.color
          )
            continue;
          out.push({
            productId: v.productId,
            variantId: v.variantId,
            shopId: shop.id,
            priceRial: v.priceRial,
            available: v.available,
            size: v.size,
            color: v.colorName,
            colorHex: v.colorHex,
            quality: score(v.colorName, rank),
          });
        }
      }
    }
    // A piece far pricier than the others of its slot (a 26.8-million shoe next to a 5-million
    // hoodie, with no budget given) is kept only when nothing else fits.
    if (out.length > 2) {
      const prices = out.map((c) => c.priceRial).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const median = prices[Math.floor(prices.length / 2)] ?? 0n;
      const limit = (median * BigInt(Math.round(PRICEY_TIMES * 10))) / 10n;
      for (const c of out) {
        if (median > 0n && c.priceRial > limit) c.quality = Math.max(0, c.quality - PRICEY_LOSS);
      }
    }
    // «شلوار سفید»: the named piece comes in the color asked for whenever a shop has it in that
    // color (owner, 1405/09/23: a blue pair was offered next to the white one).
    const named = spec.categories.length === 1 && need.items.includes(spec.categories[0] ?? '');
    if (named && liked.length > 0) {
      const inColor = out.filter((c) => liked.some((l) => normalizeFa(c.color).includes(l)));
      if (inColor.length > 0 || (strictColor && (pieceColor || need.items.length === 1)))
        return inColor;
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
    const radarPieces: StylistCandidate[] = [];
    for (const o of outfits) {
      for (const it of o.items) {
        if (isRadar(it.candidate.shopId)) {
          radarPieces.push(it.candidate);
          continue;
        }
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
    // ADR 0058: a radar piece is valid only at its current price on the brand's site (read
    // again; an expired or vanished item makes the outfit invalid, as an out-of-stock variant).
    const prices = await this.radar.currentPrices([
      ...new Set(radarPieces.map((c) => c.productId)),
    ]);
    for (const c of radarPieces) {
      const price = prices.get(c.productId);
      if (price === undefined) continue;
      fresh.set(c.variantId, {
        priceRial: price,
        available: true,
        size: c.size,
        shopId: c.shopId,
        productId: c.productId,
      });
    }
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
      ...(need.budgetRial
        ? [
            {
              code: 'WITHIN_BUDGET' as const,
              params: { totalRial: o.totalRial.toString(), budgetRial: need.budgetRial },
            },
          ]
        : []),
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
    const sizes = [
      ...new Set(
        o.items.flatMap(({ slot, candidate }) => {
          const group = SLOT_SIZE_GROUP[slot];
          const requested = group && need.sizes[group];
          return requested && !isRadar(candidate.shopId) ? [requested] : [];
        }),
      ),
    ];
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
          sizes: offer?.colors?.get(i.candidate.color)?.sizes ?? [],
          choices: offer?.colors?.get(i.candidate.color)?.choices ?? [],
          priceRial: i.candidate.priceRial.toString(),
          // The photo of the color offered when the shop tagged one, else the product's first.
          image: offer?.colors?.get(i.candidate.color)?.image ?? offer?.hit.image ?? null,
          external:
            isRadar(i.candidate.shopId) && offer?.hit.externalUrl
              ? { goUrl: offer.hit.externalUrl, priceAt: offer.hit.priceAt }
              : null,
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
