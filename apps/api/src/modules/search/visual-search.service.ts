import { createHmac, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type SearchHit,
  type SimilarQuery,
  type SimilarResponse,
  VISUAL_K,
  VISUAL_PAGE_SIZE,
  VISUAL_PHOTO_MAX_BYTES,
  type VisualFeedbackBody,
  type VisualGarment,
  type VisualResults,
  type VisualResultsQuery,
  type VisualSearch,
  type VisualUploadBody,
  type VisualUploadResponse,
  publicImageSchema,
} from '@stylist/contracts';
import { type ErrorCode, errorMessage } from '@stylist/i18n';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { FeaturesService } from '../../infra/features.service';
import { PrismaService } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { CategoriesService } from '../catalog';
import { FeedbackService } from '../feedback';
import type { PrivateStorage } from '../media';
import { OpenSearchClient, OpenSearchError } from './opensearch.client';
import { buildKnnBody } from './ranking';
import { SearchIndexer } from './search-indexer.service';
import { externalFields } from './search.service';

/** Buyer photos of visual search: the `v/` prefix of shopper-private (ADR 0021, rule 7). */
export const VISUAL_STORAGE = Symbol('VISUAL_STORAGE');

const DAY_MS = 86_400_000;
const UPLOAD_TTL_SECONDS = 300;
// [پیکربندی] Photo searches per IP and hour (the IP is kept only as an HMAC in Redis, 1 hour).
const PER_IP_HOUR = 60;
// [پیکربندی] «همین را ارزان‌تر»: lowest Lucene score (= (1 + cosine) / 2) of «the same item».
// Calibrated on the M2.2 test set (SigLIP): at 0.93, 97% of same-item photo pairs pass and 1.4% of
// different same-category pairs do (0.90: 100% and 10.9%). See PROGRESS «M2.2 — گزارش».
export const CHEAPER_MIN_SCORE = 0.93;

const sourceSchema = z.object({
  productId: z.string(),
  shopSlug: z.string(),
  shopName: z.string(),
  title: z.string(),
  colors: z.array(z.string()),
  minPrice: z.number(),
  maxPrice: z.number(),
  image: publicImageSchema.nullable(),
  clusterId: z.string().nullable(),
});
const knnResult = z.object({
  hits: z.object({ hits: z.array(z.object({ _source: sourceSchema })) }),
});
const productDoc = z.object({
  found: z.boolean(),
  _source: sourceSchema
    .extend({
      categoryPath: z.array(z.string()),
      gender: z.enum(['FEMALE', 'MALE', 'UNISEX']),
      collapseKey: z.string(),
      imageVector: z.array(z.number()).optional(),
    })
    .optional(),
});
const storedGarments = z.array(
  z.object({
    box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    category: z.string().nullable(),
    confidence: z.number(),
    vector: z.array(z.number()),
  }),
);

/** Worker error codes shown to the shopper (a lost worker reads as a failed check). */
const WORKER_ERRORS: Record<string, ErrorCode> = {
  VISUAL_SEARCH_IMAGE_INVALID: 'VISUAL_SEARCH_IMAGE_INVALID',
  VISUAL_SEARCH_IMAGE_MISSING: 'VISUAL_SEARCH_IMAGE_MISSING',
};

/**
 * Search with a photo, «شبیه این» and «همین را ارزان‌تر» (M2.2, ADR 0021). The worker finds the
 * garments of the photo and their vectors (`visual_searches`, a platform table: no shop, no
 * person); the API runs k-NN over the product vectors in the search index. Results appear only
 * on the discovery pages, never on a seller's own storefront (ADR 0021 decision 7).
 */
@Injectable()
export class VisualSearchService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FeaturesService) private readonly features: FeaturesService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(OpenSearchClient) private readonly os: OpenSearchClient,
    @Inject(SearchIndexer) private readonly indexer: SearchIndexer,
    @Inject(VISUAL_STORAGE) private readonly storage: PrivateStorage,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
  ) {}

  private get db() {
    return this.prisma.unscoped('visual search: platform table without shop or person (M2.2)');
  }

  /** Public search on and a worker with an embedder; returns its model. */
  private async assertOn(): Promise<string> {
    if (!(await this.features.get()).publicSearch || !this.os.enabled) {
      throw new DomainError('SEARCH_DISABLED');
    }
    const model = await this.indexer.vectorModel();
    if (!model) throw new DomainError('VISUAL_SEARCH_UNAVAILABLE');
    return model;
  }

  private hmac(value: string): string {
    return createHmac('sha256', this.env.OTP_HMAC_SECRET).update(value).digest('hex');
  }

  /** Per IP and hour, per kind (photo searches, feedback); the IP only as an HMAC. */
  private async rateLimit(kind: 'upload' | 'feedback', ip: string): Promise<void> {
    const key = `visual:${kind}:${this.hmac(`visual:${ip}`)}`;
    const n = await this.redis.incr(key);
    await this.redis.expire(key, 3600, 'NX');
    if (n > PER_IP_HOUR) throw new DomainError('VISUAL_RATE_LIMITED');
  }

  /**
   * `idempotencyKey`: a retried request (lost answer) gets the same query and a fresh signed URL,
   * not a second row; counted once against the rate limit (CLAUDE.md, Idempotency).
   */
  async upload(
    body: VisualUploadBody,
    ip: string,
    idempotencyKey?: string,
  ): Promise<VisualUploadResponse> {
    await this.assertOn();
    const now = new Date();
    const idem = idempotencyKey ? `visual:idem:${this.hmac(`${ip}:${idempotencyKey}`)}` : null;
    const earlier = idem ? await this.redis.get(idem) : null;
    let row = earlier
      ? await this.db.visualSearch.findFirst({
          where: { id: earlier, status: 'UPLOADING', expiresAt: { gt: now } },
          select: { id: true, imageKey: true },
        })
      : null;
    if (!row?.imageKey) {
      await this.rateLimit('upload', ip);
      // Random key, nothing about the shopper in it (docs/04 §3).
      const imageKey = `v/${randomBytes(16).toString('hex')}`;
      row = await this.db.visualSearch.create({
        data: { imageKey, expiresAt: new Date(now.getTime() + DAY_MS) },
        select: { id: true, imageKey: true },
      });
      if (idem) await this.redis.set(idem, row.id, 'EX', UPLOAD_TTL_SECONDS);
    }
    const imageKey = row.imageKey ?? '';
    const signed = await this.storage.presignPut(
      imageKey,
      body.contentType,
      body.bytes,
      UPLOAD_TTL_SECONDS,
    );
    return {
      id: row.id,
      uploadUrl: signed.url,
      method: 'PUT',
      headers: signed.headers,
      expiresAt: new Date(now.getTime() + UPLOAD_TTL_SECONDS * 1000).toISOString(),
    };
  }

  private async row(id: string) {
    const row = await this.db.visualSearch.findUnique({ where: { id } });
    if (!row || row.expiresAt <= new Date()) throw new DomainError('VISUAL_SEARCH_NOT_FOUND');
    return row;
  }

  /** The photo is uploaded: queue it for the worker. Repeating it changes nothing. */
  async submit(id: string): Promise<VisualSearch> {
    await this.assertOn();
    const row = await this.row(id);
    if (row.status === 'UPLOADING' && row.imageKey) {
      const size = await this.storage.size(row.imageKey);
      if (size === null) throw new DomainError('VISUAL_PHOTO_NOT_UPLOADED');
      if (size > VISUAL_PHOTO_MAX_BYTES) {
        await this.storage.deletePrefix(row.imageKey);
        await this.db.visualSearch.delete({ where: { id } });
        throw new DomainError('VISUAL_PHOTO_TOO_LARGE');
      }
      await this.db.visualSearch.updateMany({
        where: { id, status: 'UPLOADING' },
        data: { status: 'QUEUED' },
      });
    }
    return this.get(id);
  }

  async get(id: string): Promise<VisualSearch> {
    const row = await this.row(id);
    const code = row.errorCode ? (WORKER_ERRORS[row.errorCode] ?? 'VISUAL_SEARCH_FAILED') : null;
    return {
      id: row.id,
      status: row.status,
      garments: row.status === 'DONE' ? await this.garments(row.garments) : [],
      errorCode: code,
      errorMessage: code ? errorMessage(code) : null,
    };
  }

  private async garments(raw: unknown): Promise<VisualGarment[]> {
    const parsed = storedGarments.safeParse(raw);
    if (!parsed.success) return [];
    const names = new Map((await this.categories.all()).map((c) => [c.id, c.nameFa]));
    return parsed.data.map((g, index) => ({
      index,
      box: g.box,
      category: g.category,
      categoryName: g.category ? (names.get(g.category) ?? null) : null,
      confidence: Math.min(1, Math.max(0, g.confidence)),
    }));
  }

  /** Nearest products of one garment of a finished visual search. */
  async results(id: string, q: VisualResultsQuery): Promise<VisualResults> {
    const model = await this.assertOn();
    const row = await this.row(id);
    if (row.status === 'FAILED') throw new DomainError('VISUAL_SEARCH_FAILED');
    if (row.status !== 'DONE') throw new DomainError('VISUAL_SEARCH_NOT_READY');
    // Vectors of another model are not comparable with the index (the model changed meanwhile).
    if (row.model !== model) throw new DomainError('VISUAL_SEARCH_NOT_FOUND');
    const parsed = storedGarments.safeParse(row.garments);
    const garment = parsed.success ? parsed.data[q.garment] : undefined;
    if (!garment) throw new DomainError('VISUAL_SEARCH_NOT_FOUND');
    // The estimated category filters at its top level (a «t-shirt» also finds tops the model
    // would call a shirt); the shopper may pick another category or none ('').
    const category =
      q.category === undefined ? (garment.category?.split('.')[0] ?? null) : q.category || null;
    const from = (q.page - 1) * VISUAL_PAGE_SIZE;
    const body = buildKnnBody(
      garment.vector,
      {
        category,
        color: q.color ?? null,
        size: q.size ?? null,
        minRial: q.min !== undefined ? BigInt(q.min) : null,
        maxRial: q.max !== undefined ? BigInt(q.max) : null,
      },
      { k: VISUAL_K, from, size: VISUAL_PAGE_SIZE + 1 },
    );
    const items = await this.knn(body);
    const categoryName = category
      ? ((await this.categories.all()).find((c) => c.id === category)?.nameFa ?? null)
      : null;
    return {
      items: items.slice(0, VISUAL_PAGE_SIZE),
      category,
      categoryName,
      page: q.page,
      hasMore: items.length > VISUAL_PAGE_SIZE && from + VISUAL_PAGE_SIZE < VISUAL_K,
    };
  }

  /** «شبیه این» and «همین را ارزان‌تر» of a public product. */
  async similar(productId: string, q: SimilarQuery): Promise<SimilarResponse> {
    await this.assertOn();
    const doc = await this.os
      .request(
        'GET',
        `/${this.os.alias}/_doc/${encodeURIComponent(productId)}`,
        productDoc,
        undefined,
        {
          allow404: true,
        },
      )
      .catch((err: unknown) => {
        if (err instanceof OpenSearchError) throw new DomainError('SEARCH_UNAVAILABLE');
        throw err;
      });
    const p = doc?.found ? doc._source : undefined;
    if (!p) throw new DomainError('PRODUCT_NOT_FOUND');
    const from = (q.page - 1) * VISUAL_PAGE_SIZE;
    let items: SearchHit[] = [];
    if (p.imageVector && p.imageVector.length > 0) {
      const cheaper = q.mode === 'cheaper';
      const body = buildKnnBody(
        p.imageVector,
        {
          category: p.categoryPath[0] ?? null,
          gender: p.gender,
          cheaperThan: cheaper ? BigInt(p.minPrice) : null,
          excludeCollapseKey: p.collapseKey,
        },
        {
          k: VISUAL_K,
          from,
          size: VISUAL_PAGE_SIZE + 1,
          ...(cheaper ? { minScore: CHEAPER_MIN_SCORE, sort: 'price_asc' as const } : {}),
        },
      );
      items = await this.knn(body);
    }
    return {
      product: {
        productId: p.productId,
        title: p.title,
        shopName: p.shopName,
        minPriceRial: String(p.minPrice),
        image: p.image,
      },
      mode: q.mode,
      items: items.slice(0, VISUAL_PAGE_SIZE),
      page: q.page,
      hasMore: items.length > VISUAL_PAGE_SIZE && from + VISUAL_PAGE_SIZE < VISUAL_K,
    };
  }

  private async knn(body: Record<string, unknown>): Promise<SearchHit[]> {
    try {
      const res = await this.os.request('POST', `/${this.os.alias}/_search`, knnResult, body);
      if (!res) throw new DomainError('SEARCH_UNAVAILABLE');
      return res.hits.hits.map(({ _source: s }) => ({
        productId: s.productId,
        clusterId: s.clusterId,
        offerCount: 1,
        title: s.title,
        shopSlug: s.shopSlug,
        shopName: s.shopName,
        minPriceRial: String(s.minPrice),
        priceVaries: s.minPrice !== s.maxPrice,
        image: s.image,
        colors: s.colors,
        alsoInColor: null,
        ...externalFields({}),
      }));
    } catch (err) {
      if (err instanceof OpenSearchError) throw new DomainError('SEARCH_UNAVAILABLE');
      throw err;
    }
  }

  /** Was this helpful, with coded reasons (rule 11). Ids and codes only. */
  async recordFeedback(body: VisualFeedbackBody, ip: string): Promise<void> {
    await this.rateLimit('feedback', ip);
    if (body.searchId) await this.row(body.searchId);
    await this.feedback.record({
      actor: 'SHOPPER',
      target: 'VISUAL_SEARCH',
      productId: body.productId ?? null,
      reasons: body.reasons,
      comment: body.comment ?? null,
      meta: {
        mode: body.mode,
        helpful: body.helpful,
        ...(body.searchId ? { searchId: body.searchId } : {}),
      },
    });
  }
}
