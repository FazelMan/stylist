import { randomBytes } from 'node:crypto';
import { FeaturesService } from '../../infra/features.service';
import { Inject, Injectable } from '@nestjs/common';
import {
  type TryonPersona,
  type AiJobInput,
  type CreateTryonJobBody,
  type PhotoRejectReason,
  type ProductView,
  type ShopperPhotoView,
  type TRYON_LABELS,
  type TryonAvailability,
  type TryonJobMeta,
  type TryonJobView,
  type TryonSessionView,
  type TryonUsage,
  type tryonFeedbackBody,
  type tryonUploadBody,
  type tryonUploadResponse,
  type LayeredStep,
  type StartFrom,
  ATTRIBUTE_ENUMS,
  TRYON_LAYER_RANK,
  aiJobInputSchema,
  hemPlan,
  photoRejectReasonSchema,
  tryonLayerOf,
  tryonMultiConfigSchema,
  tryonMultiOffered,
} from '@stylist/contracts';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { SettingsService } from '../../infra/settings.service';
import { CategoriesService, ProductsService, jalaliMonthStart } from '../catalog';
import { CreditsService } from '../credits';
import { FeedbackService } from '../feedback';
import { JobsService, type TryonJobRow, jobErrorMessage } from '../jobs';
import type { PrivateStorage } from '../media';
import { StudioMediaService, type StudioMediaRow } from '../media';
import { ShopsService } from '../shops';
import { GarmentSpecService, PersonaService, merchantValue } from '../studio';
import { SHOPPER_STORAGE } from './tryon-retention.service';

const DAY_MS = 86_400_000;
const limitSchema = z.number().int().min(0).max(1000);
const usableMedia = (r: StudioMediaRow | undefined): r is StudioMediaRow =>
  r !== undefined && r.kind === 'ORIGINAL' && (r.status === 'APPROVED' || r.status === 'PUBLISHED');

type Label = (typeof TRYON_LABELS)[number];
type Structured = AiJobInput['structured'];
type Piece = TryonJobMeta['pieces'][number];

const MULTI_KEY = 'tryon.multi';
/** M3.4 (ADR 0032): off until the owner lists research shops or the golden set passes. */
const MULTI_DEFAULT: z.output<typeof tryonMultiConfigSchema> = {
  mode: 'OFF',
  shopIds: [],
  goldenAcceptance: null,
  goldenVersion: null,
  goldenItems: null,
};
type ShopRow = NonNullable<Awaited<ReturnType<ShopsService['findBySlug']>>>;

/** docs/02: a kids product is `kids.*` or ageGroup KIDS (Decision Q22). */
export function isKidsProduct(p: Pick<ProductView, 'categoryId' | 'ageGroup'>): boolean {
  return p.ageGroup === 'KIDS' || p.categoryId.startsWith('kids');
}

/**
 * Shopper try-on (docs/phases/phase-1-mvp.md M1.9, docs/04 §4). The tryon module owns
 * `shopper_photos` and the shopper-private bucket; jobs, credits, catalog and feedback are used
 * through their public services (CLAUDE.md rule 2). No credit is used before the photo passed its
 * check; a result is charged only when the shopper first receives it (Q5).
 */
@Injectable()
export class TryonService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SHOPPER_STORAGE) private readonly storage: PrivateStorage,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(GarmentSpecService) private readonly specs: GarmentSpecService,
    @Inject(StudioMediaService) private readonly media: StudioMediaService,
    @Inject(PersonaService) private readonly personas: PersonaService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(FeaturesService) private readonly features: FeaturesService,
  ) {}

  private get ttl(): number {
    return this.env.SIGNED_URL_TTL_SECONDS; // at most 600 s (CLAUDE.md rule 7)
  }

  private async activeShop(slug: string): Promise<ShopRow> {
    const shop = await this.shops.findBySlug(slug.toLowerCase());
    if (!shop || shop.status !== 'ACTIVE') throw new DomainError('SHOP_NOT_FOUND');
    return shop;
  }

  // ---------- availability (tasks 1, 2, 5) ----------

  /**
   * Why a try-on of this product is not offered now, or null. Category and kids rules are
   * NOT_ALLOWED (docs/04 §4.2, Q22); the rest is UNAVAILABLE (the button is simply hidden).
   */
  private async blocker(
    tx: TenantTx,
    shop: ShopRow,
    product: ProductView,
    opts: { skipAi?: boolean; buyer?: boolean } = {},
  ): Promise<'TRYON_NOT_ALLOWED' | 'TRYON_UNAVAILABLE' | null> {
    const category = await this.categories.get(product.categoryId).catch(() => null);
    if (!category?.consumerTryOnAllowed || isKidsProduct(product)) return 'TRYON_NOT_ALLOWED';
    if (!shop.tryOnEnabled || product.status !== 'ACTIVE') return 'TRYON_UNAVAILABLE';
    // ADR 0074: the platform switch for this shop (off by default while try-on is NOT_READY).
    if (!(await this.features.enabled('tryon', { shopId: shop.id }, tx))) {
      return 'TRYON_UNAVAILABLE';
    }
    // M1.12: with AI down no try-on starts; the storefront and orders work as usual.
    if (!opts.skipAi && !(await this.jobs.aiStatus()).available) return 'TRYON_UNAVAILABLE';
    if ((await this.jobs.tryonsSince(tx, shop.id, jalaliMonthStart())) >= shop.tryOnMonthlyCap) {
      return 'TRYON_UNAVAILABLE';
    }
    if (opts.buyer) return null;
    const wallet = await this.credits.get(
      await this.credits.accountFor({ shopId: shop.id }, tx),
      tx,
    );
    const cost = await this.jobs.shopCost(tx, shop.id, 'CONSUMER_TRYON');
    if (wallet.frozen || wallet.balance - wallet.reserved < cost) return 'TRYON_UNAVAILABLE';
    return null;
  }

  async availability(slug: string, productId: string, buyer = false): Promise<TryonAvailability> {
    const shop = await this.shops.findBySlug(slug.toLowerCase());
    if (!shop || shop.status !== 'ACTIVE')
      return { available: false, count: null, aiDown: false, multi: false };
    return this.prisma.forShop(shop.id, async (tx) => {
      const product = await this.products.view(tx, shop.id, productId).catch(() => null);
      if (!product || product.status !== 'ACTIVE') {
        return { available: false, count: null, aiDown: false, multi: false };
      }
      const offered = (await this.blocker(tx, shop, product, { skipAi: true, buyer })) === null;
      const aiDown = offered && !(await this.jobs.aiStatus()).available;
      const available = offered && !aiDown;
      const count = shop.tryOnShowCount
        ? await this.jobs.tryonsOfProduct(tx, shop.id, product.id)
        : null;
      return {
        available,
        count,
        aiDown,
        ...(buyer ? { buyerUnitCredits: await this.jobs.tryonUnit(tx) } : {}),
        multi: available && (await this.multiOffered(shop.id)),
      };
    });
  }

  /** M3.4 item 3: layered try-on only for research shops until the golden set passes ≥ 70 %. */
  async multiOffered(shopId: string): Promise<boolean> {
    const config = await this.settings.get(MULTI_KEY, tryonMultiConfigSchema, MULTI_DEFAULT);
    return tryonMultiOffered(config, shopId);
  }

  async usage(shopId: string): Promise<TryonUsage> {
    const shop = await this.shops.byId(shopId);
    return this.prisma.forShop(shopId, async (tx) => ({
      enabled: shop.tryOnEnabled,
      monthlyCap: shop.tryOnMonthlyCap,
      showCount: shop.tryOnShowCount,
      usedThisMonth: await this.jobs.tryonsSince(tx, shopId, jalaliMonthStart()),
      costCredits: await this.jobs.shopCost(tx, shopId, 'CONSUMER_TRYON'),
    }));
  }

  /** «مدل شبیه من»: the public synthetic personas to pick by height and body shape. */
  personasForLookalike(): Promise<TryonPersona[]> {
    return this.personas.publicLookalikes();
  }

  // ---------- session and photos (steps 1–3, task 4) ----------

  async session(
    sessionId: string,
    slug: string,
    consent: boolean,
    consented: boolean,
  ): Promise<TryonSessionView> {
    const shop = await this.activeShop(slug);
    const rows = await this.prisma.forShop(shop.id, (tx) =>
      tx.shopperPhoto.findMany({
        where: {
          shopId: shop.id,
          sessionId,
          deletedAt: null,
          expiresAt: { gt: new Date() },
          status: 'APPROVED',
        },
        orderBy: { consentAt: 'desc' },
        take: 5,
      }),
    );
    return {
      consented: consented || consent,
      photos: await Promise.all(rows.map((r) => this.photoView(r))),
    };
  }

  async uploadUrl(
    sessionId: string,
    body: z.output<typeof tryonUploadBody>,
  ): Promise<z.input<typeof tryonUploadResponse>> {
    const shop = await this.activeShop(body.shopSlug);
    const days = await this.settings.get('tryon.photoRetentionDays', limitSchema, 30);
    // Random file name, no shop or person data in the key (docs/04 §3).
    const storageKey = `p/${randomBytes(16).toString('hex')}`;
    const now = new Date();
    const photo = await this.prisma.forShop(shop.id, (tx) =>
      tx.shopperPhoto.create({
        data: {
          sessionId,
          shopId: shop.id,
          storageKey,
          consentAt: now,
          expiresAt: new Date(now.getTime() + days * DAY_MS),
          bytes: body.bytes,
          contentType: body.contentType,
        },
        select: { id: true },
      }),
    );
    const signed = await this.storage.presignPut(
      storageKey,
      body.contentType,
      body.bytes,
      this.ttl,
    );
    return {
      photoId: photo.id,
      uploadUrl: signed.url,
      method: 'PUT',
      headers: signed.headers,
      expiresAt: new Date(now.getTime() + this.ttl * 1000).toISOString(),
    };
  }

  /** A photo of this session (any shop); deleted photos are not found. */
  private async ownPhoto(sessionId: string, photoId: string) {
    const row = await this.prisma
      .unscoped('a shopper photo of the caller’s own session (M1.9)')
      .shopperPhoto.findFirst({ where: { id: photoId, sessionId, deletedAt: null } });
    if (!row) throw new DomainError('TRYON_PHOTO_NOT_FOUND');
    return row;
  }

  private async photoView(row: {
    id: string;
    status: ShopperPhotoView['status'];
    rejectReason: string | null;
    storageKey: string;
    expiresAt: Date;
  }): Promise<ShopperPhotoView> {
    const reason = photoRejectReasonSchema.safeParse(row.rejectReason);
    return {
      id: row.id,
      status: row.status,
      rejectReason: reason.success ? reason.data : null,
      previewUrl:
        row.status === 'APPROVED' ? await this.storage.presignGet(row.storageKey, this.ttl) : null,
      expiresAt: row.expiresAt.toISOString(),
    };
  }

  /**
   * Step 3: the first call after the upload queues the free check job; later calls report the
   * state (the client polls). Nothing here uses a credit.
   */
  async check(sessionId: string, photoId: string): Promise<ShopperPhotoView> {
    const row = await this.ownPhoto(sessionId, photoId);
    if (row.status !== 'UPLOADING') return this.photoView(row);
    const size = await this.storage.size(row.storageKey);
    if (size === null) throw new DomainError('TRYON_PHOTO_NOT_UPLOADED');
    const reject = (reason: PhotoRejectReason) =>
      this.prisma.forShop(row.shopId, (tx) =>
        tx.shopperPhoto.update({
          where: { id: row.id, shopId: row.shopId },
          data: { status: 'REJECTED', rejectReason: reason, checkedAt: new Date() },
        }),
      );
    if (size > row.bytes) {
      await this.storage.deletePrefix(row.storageKey);
      return this.photoView(await reject('TOO_LARGE'));
    }
    const updated = await this.prisma.forShop(row.shopId, async (tx) => {
      const claimed = await tx.shopperPhoto.updateMany({
        where: { id: row.id, shopId: row.shopId, status: 'UPLOADING' },
        data: { status: 'CHECKING' },
      });
      if (claimed.count === 1) {
        await this.jobs.enqueuePhotoCheck(tx, row.shopId, row.id, sessionId);
      }
      return tx.shopperPhoto.findUniqueOrThrow({ where: { id: row.id, shopId: row.shopId } });
    });
    return this.photoView(updated);
  }

  /**
   * «حذف عکس من»: the file and every try-on result made with it leave S3 now (well under 60 s,
   * M1.9 acceptance 3); the row keeps only `deletedAt`.
   */
  async deletePhoto(sessionId: string, photoId: string): Promise<void> {
    const row = await this.ownPhoto(sessionId, photoId);
    await this.storage.deletePrefix(row.storageKey);
    const jobIds = await this.prisma.forShop(row.shopId, async (tx) => {
      await tx.shopperPhoto.update({
        where: { id: row.id, shopId: row.shopId },
        data: { deletedAt: new Date() },
      });
      return this.jobs.tryonsOfPhoto(tx, row.shopId, row.id);
    });
    const checkKeys = await this.prisma.forShop(row.shopId, (tx) =>
      this.jobs.photoCheckOutputs(tx, row.shopId, row.id),
    );
    for (const jobId of jobIds) {
      await this.storage.deletePrefix(`tryon/${jobId}/`);
      await this.jobs.markOutputsPurged(row.shopId, jobId);
    }
    // The check job's stored model answer (no image, but about this photo) goes too.
    for (const key of checkKeys) await this.storage.deletePrefix(key);
  }

  // ---------- jobs (steps 4–5) ----------

  async create(
    sessionId: string,
    userId: string | undefined,
    body: CreateTryonJobBody,
    idempotencyKey: string | undefined,
  ): Promise<TryonJobView> {
    const shop = await this.activeShop(body.shopSlug);
    const buyer = body.buyerMaxCredits !== undefined;
    if (buyer && !userId) throw new DomainError('TRYON_LOGIN_REQUIRED');
    // ADR 0074: a user switch can turn try-on off for one buyer; the shop must still offer it
    // (its own switch, checked in the blocker).
    if (userId && !(await this.features.enabled('tryon', { shopId: shop.id, userId }))) {
      throw new DomainError('FEATURE_DISABLED', { feature: 'tryon' });
    }
    if (buyer && !idempotencyKey)
      throw new DomainError('VALIDATION_FAILED', { fields: ['Idempotency-Key'] });
    const perSession = await this.settings.get('tryon.dailyPerSession', limitSchema, 10);
    const perProduct = await this.settings.get('tryon.dailyPerProduct', limitSchema, 3);
    // One create per session at a time (a Redis lock: waiting holds no database connection): the
    // daily limits are counted inside it, so simultaneous requests cannot pass them together.
    const jobId = await this.withSessionLock(sessionId, async () => {
      if ((await this.jobs.tryonsToday(sessionId)) >= perSession) {
        throw new DomainError('TRYON_RATE_LIMITED');
      }
      if ((await this.jobs.tryonsToday(sessionId, body.productId)) >= perProduct) {
        throw new DomainError('TRYON_RATE_LIMITED');
      }
      // Resolve through the supplying tenant before taking the principal tenant's connection.
      // The client never chooses media or tenant ids. Personal photos stay in their own session.
      const foreign = new Map<string, { product: ProductView; mediaId: string; shopId: string }>();
      for (const x of body.extra) {
        if (!x.shopSlug || x.shopSlug === body.shopSlug) continue;
        if (!buyer) throw new DomainError('TRYON_NOT_ALLOWED');
        const source = await this.activeShop(x.shopSlug);
        if (!(await this.multiOffered(source.id))) throw new DomainError('TRYON_MULTI_UNAVAILABLE');
        await this.prisma.forShop(source.id, async (scoped) => {
          const item = await this.products.view(scoped, source.id, x.productId).catch(() => null);
          if (!item) throw new DomainError('PRODUCT_NOT_FOUND');
          const denied = await this.blocker(scoped, source, item, { buyer: true });
          if (denied) throw new DomainError(denied);
          const image = await this.garmentImage(
            scoped,
            source.id,
            item,
            colorOf(item, x.colorName),
          );
          if (!image) throw new DomainError('TRYON_UNAVAILABLE');
          foreign.set(x.productId, { product: item, mediaId: image.id, shopId: source.id });
        });
      }
      return this.prisma.forShop(shop.id, async (tx) => {
        const product = await this.products.view(tx, shop.id, body.productId).catch(() => null);
        if (!product || product.status !== 'ACTIVE') throw new DomainError('PRODUCT_NOT_FOUND');
        const blocked = await this.blocker(tx, shop, product, { buyer });
        if (blocked) throw new DomainError(blocked);
        const { input, units } = await this.jobInput(
          tx,
          shop.id,
          sessionId,
          product,
          body,
          foreign,
        );
        const created = await this.jobs.createAiJob(tx, shop.id, {
          type: 'CONSUMER_TRYON',
          input,
          units,
          buyerMaxCredits: body.buyerMaxCredits,
          userId,
          shopperSessionId: sessionId,
          idempotencyKey: idempotencyKey ? `tryon:${sessionId}:${idempotencyKey}` : undefined,
        });
        return created.id;
      });
    });
    return this.get(sessionId, jobId);
  }

  private async withSessionLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    const key = `tryon-create-lock:${sessionId}`;
    const token = randomBytes(8).toString('hex');
    const end = Date.now() + 10_000;
    while ((await this.redis.set(key, token, 'EX', 15, 'NX')) === null) {
      if (Date.now() > end) throw new DomainError('TRYON_RATE_LIMITED');
      await new Promise((r) => setTimeout(r, 50));
    }
    try {
      return await fn();
    } finally {
      if ((await this.redis.get(key)) === token) await this.redis.del(key);
    }
  }

  /** Garment image, structured input and the person (photo or public persona) → job input. */
  private async jobInput(
    tx: TenantTx,
    shopId: string,
    sessionId: string,
    product: ProductView,
    body: CreateTryonJobBody,
    foreign: Map<string, { product: ProductView; mediaId: string; shopId: string }>,
  ): Promise<{ input: AiJobInput; units: number }> {
    const colorName = colorOf(product, body.colorName);
    const refs: AiJobInput['refs'] = [];
    let persona: AiJobInput['persona'] = null;
    let personaHeight: number | null = null;
    if (body.photoId !== null) {
      const photo = await tx.shopperPhoto.findFirst({
        where: { id: body.photoId, shopId, sessionId, deletedAt: null },
      });
      if (!photo) throw new DomainError('TRYON_PHOTO_NOT_FOUND');
      if (photo.status !== 'APPROVED' || photo.expiresAt <= new Date()) {
        throw new DomainError('TRYON_PHOTO_NOT_READY');
      }
      refs.push({ mediaId: photo.id, role: 'PERSON' });
    } else {
      // «مدل شبیه من»: a public synthetic persona only, never a shop's own (real) model.
      const p = await this.personas.forJob(tx, shopId, body.personaId ?? '');
      if (!p?.public || !p.description) throw new DomainError('PERSONA_NOT_FOUND');
      persona = p.description;
      personaHeight = p.heightCm;
    }
    // M3.4: every extra piece obeys the try-on category rules (docs/04 §4.2, kids, restricted),
    // checked before anything else about the pieces.
    const extras: ProductView[] = [];
    for (const extra of body.extra) {
      const other =
        foreign.get(extra.productId)?.product ??
        (await this.products.view(tx, shopId, extra.productId).catch(() => null));
      if (!other || other.status !== 'ACTIVE') throw new DomainError('PRODUCT_NOT_FOUND');
      const category = await this.categories.get(other.categoryId).catch(() => null);
      if (!category?.consumerTryOnAllowed || isKidsProduct(other)) {
        throw new DomainError('TRYON_NOT_ALLOWED');
      }
      extras.push(other);
    }
    // After the person check: a shopper with an unusable photo learns that first.
    const image = await this.garmentImage(tx, shopId, product, colorName);
    if (!image) throw new DomainError('TRYON_UNAVAILABLE');

    // M3.2 (ADR 0030): the size tried (the shopper's choice, else the model's) gives the real
    // length; the shopper's height (or the persona's) places the hem.
    const shopperHeight = body.photoId !== null ? body.heightCm : null;
    const main = await this.piece(product, body.size, shopperHeight ?? personaHeight);
    const plan = hemPlan(
      main.structured.garmentKind,
      { length: main.structured.lengthCm, inseam: main.structured.inseamCm },
      shopperHeight,
    );
    const meta: TryonJobMeta = {
      productId: product.id,
      colorName,
      photoId: body.photoId,
      personaId: body.personaId,
      lengthUnknown: main.lengthUnknown,
      // «طول بر اساس اندازه واقعی» only when the merchant measured it and the shopper typed a
      // height (docs/phases M3.2 item 3); a persona's height is not the shopper's.
      lengthFromMeasurements: main.lengthSource === 'MERCHANT_MEASURED' && plan !== null,
      size: main.size,
      pieces: [],
    };
    const common = { details: null, persona, tryon: meta };
    if (body.extra.length === 0) {
      refs.push({ mediaId: image.id, role: 'GARMENT' });
      return {
        input: aiJobInputSchema.parse({ refs, structured: main.structured, ...common }),
        units: 1,
      };
    }

    // M3.4 (ADR 0032): a layered try-on of the main piece and the extra ones, lowest layer first.
    if (!(await this.multiOffered(shopId))) throw new DomainError('TRYON_MULTI_UNAVAILABLE');
    const pieces: (Piece & { mediaId: string; structured: Structured })[] = [];
    const add = (
      p: ProductView,
      color: string | null,
      mediaId: string,
      built: { structured: Structured; size: string | null },
    ) => {
      const layer = tryonLayerOf(p.categoryId, built.structured.garmentKind);
      if (layer === null) throw new DomainError('TRYON_MULTI_INVALID');
      pieces.push({ productId: p.id, colorName: color, layer, mediaId, ...built });
    };
    add(product, colorName, image.id, main);
    for (const [i, other] of extras.entries()) {
      if (pieces.some((p) => p.productId === other.id)) {
        throw new DomainError('TRYON_MULTI_INVALID');
      }
      const extra = body.extra[i];
      const color = colorOf(other, extra?.colorName ?? null);
      const remote = foreign.get(other.id);
      const img = remote
        ? { id: remote.mediaId }
        : await this.garmentImage(tx, shopId, other, color);
      if (!img) throw new DomainError('TRYON_UNAVAILABLE');
      add(other, color, img.id, await this.piece(other, extra?.size ?? null, shopperHeight));
    }
    pieces.sort((a, b) => TRYON_LAYER_RANK[a.layer] - TRYON_LAYER_RANK[b.layer]);
    for (let i = 1; i < pieces.length; i++) {
      // One piece per layer: two tops (or a dress and a shirt) are not layered on each other.
      if (pieces[i - 1]?.layer === pieces[i]?.layer) throw new DomainError('TRYON_MULTI_INVALID');
    }
    for (const p of pieces) {
      const supply = foreign.get(p.productId);
      refs.push({
        mediaId: p.mediaId,
        role: 'GARMENT',
        ...(supply ? { garmentShopId: supply.shopId } : {}),
      });
    }
    const layers: LayeredStep[] = pieces.map((p, i) => ({
      garment: i,
      layer: p.layer,
      structured: p.structured,
    }));
    meta.pieces = pieces.map((p) => ({
      productId: p.productId,
      colorName: p.colorName,
      size: p.size,
      layer: p.layer,
    }));
    const startFrom = await this.lockedStart(sessionId, body, meta.pieces, layers);
    return {
      input: aiJobInputSchema.parse({
        refs,
        structured: layers[0]?.structured ?? main.structured,
        ...common,
        layers,
        startFrom,
      }),
      // Each piece made is paid; the locked pieces are not made again.
      units: layers.length - (startFrom?.step ?? 0),
    };
  }

  /** One piece's structured input: the size tried, its measurements and the garment kind. */
  private async piece(
    product: ProductView,
    wanted: string | null,
    heightCm: number | null,
  ): Promise<{
    structured: Structured;
    size: string | null;
    lengthUnknown: boolean;
    lengthSource: string | null;
  }> {
    const sizes = new Set(product.variants.map((v) => v.size));
    const size = wanted !== null && sizes.has(wanted) ? wanted : product.modelWearsSize;
    const measured = (key: string) =>
      product.measurements.find((m) => m.key === key && (size === null || m.size === size));
    const details = Object.fromEntries(
      (['neckline', 'sleeve_type', 'pattern', 'pockets', 'closure'] as const).flatMap((key) => {
        const value = merchantValue(product, key);
        const allowed: readonly string[] = ATTRIBUTE_ENUMS[key];
        return value && allowed.includes(value) && value !== 'OTHER' ? [[key, value]] : [];
      }),
    );
    const length = measured('length');
    const inseam = measured('inseam');
    const category = await this.categories.find(product.categoryId);
    return {
      size,
      lengthUnknown: length === undefined && inseam === undefined,
      lengthSource: length?.source ?? inseam?.source ?? null,
      structured: {
        category: product.categoryId,
        ...(Object.keys(details).length ? { garmentDetails: details } : {}),
        lengthClass: merchantValue(product, 'length_class'),
        fit: merchantValue(product, 'fit'),
        legShape: merchantValue(product, 'leg_shape'),
        lengthCm: length?.valueCm ?? null,
        modelHeightCm: heightCm,
        garmentKind: category?.garmentKind ?? null,
        inseamCm: inseam?.valueCm ?? null,
        sleeveCm: measured('sleeve_length')?.valueCm ?? null,
        legOpeningCm: measured('leg_opening_flat')?.valueCm ?? null,
        // ADR 0079 is the studio's; a try-on keeps the shopper's own body (never re-shaped).
        wornFit: null,
      },
    };
  }

  /**
   * M3.4 item 1: swapping one piece keeps the pieces under it. The earlier layered try-on of this
   * session (same photo) shares its lowest pieces with the new one; the new job starts from the
   * stored image of the last shared step, so those pieces are not generated again.
   */
  private async lockedStart(
    sessionId: string,
    body: CreateTryonJobBody,
    pieces: Piece[],
    layers: LayeredStep[],
  ): Promise<StartFrom | null> {
    if (body.startFromJobId === null) return null;
    const base = await this.jobs.tryonJob(sessionId, body.startFromJobId);
    if (!base) throw new DomainError('TRYON_JOB_NOT_FOUND');
    const meta = aiJobInputSchema.safeParse(base.input).data?.tryon ?? null;
    // A purged or failed job has nothing to start from: everything is made again.
    if (base.status !== 'SUCCEEDED' || base.outputKeys.length === 0) return null;
    if (!meta || meta.photoId !== body.photoId) return null;
    const baseLayers = aiJobInputSchema.safeParse(base.input).data?.layers ?? [];
    // A step is shared only if the piece and everything drawn with it (size, length, the
    // shopper's height) are the same.
    let shared = 0;
    while (
      shared < pieces.length - 1 &&
      shared < meta.pieces.length &&
      samePiece(meta.pieces[shared], pieces[shared]) &&
      JSON.stringify(baseLayers[shared]?.structured) === JSON.stringify(layers[shared]?.structured)
    ) {
      shared++;
    }
    const steps =
      z
        .object({ steps: z.array(z.object({ step: z.number(), key: z.string() })).default([]) })
        .safeParse(base.qc ?? {}).data?.steps ?? [];
    // The deepest shared step still stored (a job started from a lock keeps only its locked and
    // made steps).
    for (let k = shared; k >= 1; k--) {
      const key = steps.find((s) => s.step === k - 1)?.key;
      if (key && base.outputKeys.includes(key)) return { jobId: base.id, step: k, key };
    }
    return null;
  }

  /** The product's front photo of the colour, else its best approved image. */
  private async garmentImage(
    tx: TenantTx,
    shopId: string,
    product: ProductView,
    colorName: string | null,
  ): Promise<StudioMediaRow | undefined> {
    const photos = await this.specs.photosOf(tx, shopId, product.id);
    const fronts = photos.filter((p) => p.role === 'FRONT' && p.usable);
    const front =
      fronts.find((p) => p.colorName === colorName) ??
      fronts.find((p) => p.colorName === null) ??
      fronts[0];
    const candidates = front
      ? [front.mediaId]
      : product.media
          .filter((m) => m.status === 'APPROVED' || m.status === 'PUBLISHED')
          .sort(
            (a, b) =>
              Number(b.colorName === colorName) - Number(a.colorName === colorName) ||
              a.position - b.position,
          )
          .map((m) => m.id);
    const rows = await this.media.rows(tx, shopId, candidates);
    const byId = new Map(rows.map((r) => [r.id, r]));
    return candidates.map((id) => byId.get(id)).find(usableMedia);
  }

  private async ownJob(sessionId: string, jobId: string): Promise<TryonJobRow> {
    const job = await this.jobs.tryonJob(sessionId, jobId);
    if (!job) throw new DomainError('TRYON_JOB_NOT_FOUND');
    return job;
  }

  /**
   * Step 4–5 view. The first result URL given is the delivery: `markDelivered` captures the
   * credits then, once (Q5); later calls (download again) are free.
   */
  async get(sessionId: string, jobId: string): Promise<TryonJobView> {
    const job = await this.ownJob(sessionId, jobId);
    const meta = aiJobInputSchema.safeParse(job.input).data?.tryon ?? null;
    const status: TryonJobView['status'] =
      job.status === 'NEEDS_REVIEW' || job.status === 'CANCELED' ? 'FAILED' : job.status;
    const outputKey = job.outputKeys[0];
    let resultUrl: string | null = null;
    let beforeUrl: string | null = null;
    if (status === 'SUCCEEDED' && outputKey) {
      await this.prisma.forShop(job.shopId, (tx) =>
        this.jobs.markDelivered(tx, job.shopId, job.id),
      );
      resultUrl = await this.storage.presignGet(outputKey, this.ttl);
      beforeUrl = await this.beforeUrl(job.shopId, sessionId, meta);
    }
    const labels: Label[] = ['PREVIEW_ONLY'];
    if (meta?.lengthUnknown) labels.push('LENGTH_UNKNOWN');
    else if (meta?.lengthFromMeasurements) labels.push('LENGTH_FROM_MEASUREMENTS');
    if (borderline(job.qc)) labels.push('DETAILS_MAY_DIFFER');
    let etaSeconds: number | null = null;
    if (status === 'QUEUED' || status === 'RUNNING') {
      const median = (await this.jobs.tryonMedianSeconds()) ?? 60;
      const elapsed = Math.round((Date.now() - job.createdAt.getTime()) / 1000);
      etaSeconds = Math.max(5, median - elapsed);
    }
    const errorCode =
      status === 'FAILED' ? (job.status === 'NEEDS_REVIEW' ? 'QC_FAILED' : job.errorCode) : null;
    return {
      id: job.id,
      status,
      productId: meta?.productId ?? '',
      colorName: meta?.colorName ?? null,
      etaSeconds,
      resultUrl,
      beforeUrl,
      labels,
      size: meta?.size ?? null,
      pieces: meta?.pieces.map((p) => p.productId) ?? [],
      errorCode,
      errorMessage: jobErrorMessage(errorCode),
      feedbackGiven: await this.feedback.exists(job.shopId, job.id, 'TRYON_RESULT'),
      createdAt: job.createdAt.toISOString(),
    };
  }

  /** The shopper's own photo, or the garment image for a persona try-on (before/after). */
  private async beforeUrl(
    shopId: string,
    sessionId: string,
    meta: TryonJobMeta | null,
  ): Promise<string | null> {
    if (!meta) return null;
    return this.prisma.forShop(shopId, async (tx) => {
      if (meta.photoId) {
        const photo = await tx.shopperPhoto.findFirst({
          where: { id: meta.photoId, shopId, sessionId, deletedAt: null },
          select: { storageKey: true },
        });
        return photo ? this.storage.presignGet(photo.storageKey, this.ttl) : null;
      }
      const product = await this.products.view(tx, shopId, meta.productId).catch(() => null);
      const image = product
        ? await this.garmentImage(tx, shopId, product, meta.colorName)
        : undefined;
      return image ? this.media.imageUrl(image) : null;
    });
  }

  /** Step 5 survey, once per result, only after it was delivered (never on the result). */
  async feedbackFor(
    sessionId: string,
    jobId: string,
    body: z.output<typeof tryonFeedbackBody>,
  ): Promise<void> {
    const job = await this.ownJob(sessionId, jobId);
    if (job.deliveredAt === null) throw new DomainError('TRYON_NOT_DELIVERED');
    if (await this.feedback.exists(job.shopId, job.id, 'TRYON_RESULT')) {
      throw new DomainError('TRYON_FEEDBACK_DONE');
    }
    const meta = aiJobInputSchema.safeParse(job.input).data?.tryon ?? null;
    await this.feedback.record({
      actor: 'SHOPPER',
      target: 'TRYON_RESULT',
      shopId: job.shopId,
      jobId: job.id,
      productId: meta?.productId ?? null,
      rating: body.rating,
      reasons: body.reasons,
      comment: body.comment,
      retainConsent: body.retainConsent,
    });
  }

  /** The shop of a reported try-on result of this session (abuse report, Q146/Q152). */
  async reportTarget(sessionId: string | null, slug: string, jobId: string): Promise<string> {
    if (!sessionId) throw new DomainError('REPORT_TARGET_INVALID');
    const job = await this.jobs.tryonJob(sessionId, jobId);
    const shop = await this.shops.findBySlug(slug.toLowerCase());
    if (!job || !shop || job.shopId !== shop.id) throw new DomainError('REPORT_TARGET_INVALID');
    return shop.id;
  }
}

function colorOf(product: ProductView, wanted: string | null): string | null {
  const colors = [...new Set(product.variants.map((v) => v.colorName))];
  return wanted !== null && colors.includes(wanted) ? wanted : (colors[0] ?? null);
}

function samePiece(a: Piece | undefined, b: Piece | undefined): boolean {
  return (
    a !== undefined &&
    b !== undefined &&
    a.productId === b.productId &&
    a.colorName === b.colorName &&
    a.size === b.size &&
    a.layer === b.layer
  );
}

/** A soft QC check was borderline: «جزئیات ممکن است دقیق نباشد» (docs/03 §4). */
function borderline(qc: unknown): boolean {
  const parsed = z
    .object({ checks: z.array(z.object({ verdict: z.string() })).default([]) })
    .safeParse(qc ?? {});
  return parsed.success && parsed.data.checks.some((c) => c.verdict === 'BORDERLINE');
}
