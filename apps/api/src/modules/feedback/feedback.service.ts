import { Inject, Injectable } from '@nestjs/common';
import {
  FEEDBACK_REASONS,
  FEEDBACK_TARGETS,
  type FeedbackTarget,
  type JobFeedback,
  type NpsBody,
} from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { scrubPii } from './pii';

export type FeedbackActorName = 'SHOPPER' | 'MERCHANT' | 'ADMIN';

export interface FeedbackInput {
  actor: FeedbackActorName;
  target: FeedbackTarget;
  shopId?: string | null;
  jobId?: string | null;
  productId?: string | null;
  rating?: number | null;
  reasons?: readonly string[];
  comment?: string | null;
  retainConsent?: boolean;
  /** Ids and codes only (e.g. {size:"M", fit:"SMALL"}, {userId}); never contact data. */
  meta?: Record<string, string | number | boolean | null>;
}

/** Rating scale per target (docs/06 §3): try-on 1–4, NPS 0–10, others 1–5. */
const RATING_RANGE: Partial<Record<FeedbackTarget, [number, number]>> = {
  TRYON_RESULT: [1, 4],
  NPS: [0, 10],
};
const REASONS = new Set<string>(FEEDBACK_REASONS);
const TARGETS = new Set<string>(FEEDBACK_TARGETS);
const NPS_LATER_SECONDS = 7 * 86_400;

/** Jalali year and month in Tehran, e.g. "1405-9" (Q157: NPS once per Jalali month). */
export function jalaliMonth(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
    year: 'numeric',
    month: 'numeric',
    timeZone: 'Asia/Tehran',
  }).formatToParts(d);
  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  return `${year}-${month}`;
}

/**
 * The only writer of `feedback` (ADR 0017). Comments are scrubbed of phones, emails and
 * addresses before they are stored (docs/06 §4); reasons are fixed codes (docs/06 §3).
 */
@Injectable()
export class FeedbackService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
  ) {}

  /**
   * M3.3 (ADR 0031): «سایز مناسب بود؟» answers of a shop, counted by product, size and answer.
   * Only codes and counts; nothing about the shopper.
   */
  async sizeFitCounts(
    shopId: string,
    productIds?: readonly string[],
  ): Promise<{ productId: string; size: string | null; fit: string; count: number }[]> {
    const only = productIds ? [...productIds] : null;
    const rows = await this.prisma.client.$queryRaw<
      { productId: string; size: string | null; fit: string; count: number }[]
    >`
      SELECT "productId", meta->>'size' AS size, meta->>'fit' AS fit, count(*)::int AS count
      FROM feedback
      WHERE "shopId" = ${shopId} AND target = 'SIZE_FIT' AND "productId" IS NOT NULL
        AND meta->>'fit' IS NOT NULL
        AND (${only}::text[] IS NULL OR "productId" = ANY(${only}::text[]))
      GROUP BY 1, 2, 3`;
    return rows;
  }

  async record(input: FeedbackInput): Promise<{ id: string }> {
    if (!TARGETS.has(input.target)) throw new DomainError('FEEDBACK_INVALID');
    const reasons = [...new Set(input.reasons ?? [])];
    if (reasons.some((r) => !REASONS.has(r))) throw new DomainError('FEEDBACK_INVALID');
    const rating = input.rating ?? null;
    if (rating !== null) {
      const [min, max] = RATING_RANGE[input.target] ?? [1, 5];
      if (!Number.isInteger(rating) || rating < min || rating > max) {
        throw new DomainError('FEEDBACK_INVALID');
      }
    }
    const data = {
      actor: input.actor,
      target: input.target,
      shopId: input.shopId ?? null,
      jobId: input.jobId ?? null,
      productId: input.productId ?? null,
      rating,
      reasons,
      comment: scrubPii(input.comment),
      retainConsent: input.retainConsent ?? false,
      ...(input.meta ? { meta: input.meta } : {}),
    };
    const shopId = input.shopId;
    if (shopId) {
      return this.prisma.forShop(shopId, (tx) =>
        tx.feedback.create({ data: { ...data, shopId }, select: { id: true } }),
      );
    }
    // Platform feedback without a shop (e.g. general NPS, Q85).
    return this.prisma
      .unscoped('feedback without a shop (Q85)')
      .feedback.create({ data, select: { id: true } });
  }

  // ---------- monthly seller NPS (M1.13 task 5, Q157) ----------

  async npsDue(shopId: string, userId: string, now: Date = new Date()): Promise<boolean> {
    if ((await this.redis.get(this.laterKey(shopId, userId))) !== null) return false;
    const recent = await this.prisma.forShop(shopId, (tx) =>
      tx.feedback.findMany({
        where: {
          shopId,
          target: 'NPS',
          createdAt: { gte: new Date(now.getTime() - 32 * 86_400_000) },
          meta: { path: ['userId'], equals: userId },
        },
        select: { createdAt: true },
      }),
    );
    const month = jalaliMonth(now);
    return !recent.some((r) => jalaliMonth(r.createdAt) === month);
  }

  async submitNps(shopId: string, userId: string, body: NpsBody, now = new Date()) {
    if (!(await this.npsDue(shopId, userId, now))) {
      // "Later" hides the card, it does not block an answer the member chose to give.
      const snoozed = (await this.redis.get(this.laterKey(shopId, userId))) !== null;
      if (!snoozed) throw new DomainError('NPS_NOT_DUE');
    }
    await this.record({
      actor: 'MERCHANT',
      target: 'NPS',
      shopId,
      rating: body.score,
      comment: body.comment ?? null,
      meta: { userId },
    });
    await this.redis.del(this.laterKey(shopId, userId));
  }

  async npsLater(shopId: string, userId: string): Promise<void> {
    await this.redis.set(this.laterKey(shopId, userId), '1', 'EX', NPS_LATER_SECONDS);
  }

  private laterKey(shopId: string, userId: string): string {
    return `nps-later:${shopId}:${userId}`;
  }

  // ---------- merchant decisions on AI suggestions (M1.8, Q172) ----------

  /**
   * Decisions already taken on a product's AI suggestions: `key` (attribute key, or title,
   * description, category), `outcome`, the suggested `value` (JSON text) and its job.
   */
  async attributeDecisions(
    shopId: string,
    productId: string,
  ): Promise<{ key: string; outcome: string; value: string | null; jobId: string | null }[]> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.feedback.findMany({
        where: { shopId, productId, target: 'ATTRIBUTE' },
        orderBy: { createdAt: 'desc' },
        select: { meta: true, jobId: true },
        take: 500,
      }),
    );
    return rows.flatMap((r) => {
      const meta = (r.meta ?? {}) as Record<string, unknown>;
      const key = meta.key;
      const outcome = meta.outcome;
      if (typeof key !== 'string' || typeof outcome !== 'string') return [];
      const value = typeof meta.aiValue === 'string' ? meta.aiValue : null;
      const jobId = r.jobId ?? (typeof meta.jobId === 'string' ? meta.jobId : null);
      return [{ key, outcome, value, jobId }];
    });
  }

  // ---------- reads for the console and the retention job ----------

  /** Feedback on the given jobs, newest first (console; comments are already scrubbed). */
  async forJobs(jobIds: readonly string[]): Promise<Map<string, JobFeedback[]>> {
    const out = new Map<string, JobFeedback[]>();
    if (jobIds.length === 0) return out;
    const rows = await this.prisma
      .unscoped('console: feedback of jobs across shops')
      .feedback.findMany({
        where: { jobId: { in: [...jobIds] } },
        orderBy: { createdAt: 'desc' },
      });
    for (const r of rows) {
      if (!r.jobId) continue;
      const list = out.get(r.jobId) ?? [];
      list.push({
        actor: r.actor,
        target: r.target,
        rating: r.rating,
        reasons: r.reasons,
        comment: r.comment,
        createdAt: r.createdAt.toISOString(),
      });
      out.set(r.jobId, list);
    }
    return out;
  }

  /** Jobs whose shopper allowed keeping the try-on result for quality (docs/06 §4). */
  /** Whether a job already has feedback of `target` (a try-on survey is given once, M1.9). */
  async exists(shopId: string, jobId: string, target: FeedbackTarget): Promise<boolean> {
    const row = await this.prisma.forShop(shopId, (tx) =>
      tx.feedback.findFirst({ where: { shopId, jobId, target }, select: { id: true } }),
    );
    return row !== null;
  }

  async retainConsented(jobIds: readonly string[]): Promise<Set<string>> {
    if (jobIds.length === 0) return new Set();
    const rows = await this.prisma
      .unscoped('retention: consent of try-on jobs across shops')
      .feedback.findMany({
        where: { jobId: { in: [...jobIds] }, retainConsent: true },
        select: { jobId: true },
      });
    return new Set(rows.flatMap((r) => (r.jobId ? [r.jobId] : [])));
  }

  /** Feedback reason codes seen since `since`, for the console filters. */
  async reasonCodes(since: Date): Promise<string[]> {
    const rows = await this.prisma.unscoped('console: feedback reason facets').$queryRaw<
      { reason: string }[]
    >`
        SELECT DISTINCT unnest("reasons") AS reason FROM feedback WHERE "createdAt" >= ${since}`;
    return rows.map((r) => r.reason).sort();
  }

  // ---------- alert metrics (docs/06 §9) ----------

  /** Mean shopper try-on rating and count since `since`. */
  async tryonRating(since: Date): Promise<{ mean: number | null; count: number }> {
    const agg = await this.prisma
      .unscoped('alerts: try-on rating across shops')
      .feedback.aggregate({
        where: { target: 'TRYON_RESULT', createdAt: { gte: since }, rating: { not: null } },
        _avg: { rating: true },
        _count: { rating: true },
      });
    return { mean: agg._avg.rating, count: agg._count.rating };
  }

  /** Feedback reason codes: count in the last day and in the seven days before it. */
  async reasonCounts(now: Date): Promise<{ reason: string; recent: number; base: number }[]> {
    const day = new Date(now.getTime() - 86_400_000);
    const week = new Date(day.getTime() - 7 * 86_400_000);
    const rows = await this.prisma.unscoped('alerts: feedback reasons').$queryRaw<
      { reason: string; recent: bigint; base: bigint }[]
    >`
      SELECT r AS reason,
        count(*) FILTER (WHERE f."createdAt" >= ${day}) AS recent,
        count(*) FILTER (WHERE f."createdAt" < ${day}) AS base
      FROM feedback f, unnest(f."reasons") AS r
      WHERE f."createdAt" >= ${week} AND f."createdAt" < ${now}
      GROUP BY r`;
    return rows.map((r) => ({ reason: r.reason, recent: Number(r.recent), base: Number(r.base) }));
  }
}
