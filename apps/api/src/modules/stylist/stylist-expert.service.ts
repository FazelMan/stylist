import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  PLATFORM_SHOP_ID,
  type StylistResponse,
  type StylistExpertAnswer,
  type StylistFeedbackBody,
  normalizeFa,
  scrubStylistText,
  slotForCategory,
  stylistExpertAnswerSchema,
} from '@stylist/contracts';
import { z } from 'zod';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { ENV, type Env } from '../../config/env';
import { SettingsService } from '../../infra/settings.service';
import { DomainError } from '../../common/domain-error';
import { AuditService } from '../audit';
import { CategoriesService } from '../catalog';
import { FeedbackService } from '../feedback';

import type { ExpertPurchase } from '../jobs';
import { JobsDoneListener, JobsService } from '../jobs';
import { StorefrontService } from '../storefront';

const CONFIG_KEY = 'stylist.expert';
/**
 * [پیکربندی] ADR 0061. Off until the expert's own routing is APPROVED by its EvalRun and a worker
 * with WORKER_SCOPE=media_stylist runs; the owner turns it on from the console. `waitMs`: how
 * long a shopper waits for the expert before the rules answer alone.
 */
const configSchema = z.object({
  enabled: z.boolean(),
  waitMs: z.number().int().min(500).max(15_000),
  cacheHours: z.number().int().min(0).max(168),
});
const CONFIG_DEFAULT: z.infer<typeof configSchema> = {
  enabled: false,
  waitMs: 7_000,
  cacheHours: 24,
};
/** [پیکربندی] Feedback sends per IP and hour. */
const FEEDBACK_PER_HOUR = 20;
/** Backup check while waiting, for a missed jobs_done notification. */
const POLL_MS = 400;
/** A job claimed but not finished within the wait still fills the cache when it ends. */
const LATE_CACHE_MS = 30_000;
const cachedSchema = z.object({ jobId: z.string(), answer: stylistExpertAnswerSchema });

export interface ExpertReading {
  jobId: string;
  answer: StylistExpertAnswer;
}

/**
 * The stylist expert (ADR 0061): what a shopper wrote, read by an APInex text model through the
 * Model Router (rule 1: the API never calls a provider; it queues a STYLIST_PARSE job in the
 * platform's tenant and waits for it). The same text (normalized) is answered from Redis. Any
 * failure, slowness or the switch off gives null: the rules answer alone, never an error.
 */
@Injectable()
export class StylistExpertService {
  private readonly logger = new Logger('StylistExpert');

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(JobsDoneListener) private readonly listener: JobsDoneListener,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
    @Inject(StorefrontService) private readonly storefront: StorefrontService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /**
   * «درست فهمیدیم؟» (rule 11): coded reasons, tied to the expert's job when it read the request.
   * Ids and codes only; the comment is scrubbed by FeedbackService.
   */
  async recordFeedback(body: StylistFeedbackBody, ip: string): Promise<void> {
    await this.storefront.rateLimit(ip, 'stylist-feedback', FEEDBACK_PER_HOUR, 3600);
    const jobId = body.expertJobId;
    if (jobId && !(await this.jobs.stylistParseAnswer(jobId))) {
      throw new DomainError('FEEDBACK_INVALID');
    }
    await this.feedback.record({
      actor: 'SHOPPER',
      target: 'STYLIST',
      ...(jobId ? { shopId: PLATFORM_SHOP_ID, jobId } : {}),
      reasons: body.reasons,
      comment: body.comment ?? null,
      meta: { helpful: body.helpful, expert: jobId !== null },
    });
  }

  /**
   * The owner's switch (SUPER_ADMIN, CLI `stylist:expert`, audited): on only once the expert's
   * routing is APPROVED and a media_stylist worker runs. Other config values are kept.
   */
  async setEnabled(on: boolean, actorUserId: string, reason: string): Promise<void> {
    const before = await this.config();
    const after = { ...before, enabled: on };
    await this.settings.set(CONFIG_KEY, after);
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'SETTINGS_CHANGED',
      targetType: 'Setting',
      targetId: CONFIG_KEY,
      meta: { before, after, reason, via: 'cli' },
    });
  }

  private config() {
    // An explicit switch in the database always takes precedence over local defaults.
    return this.settings.get(CONFIG_KEY, configSchema, {
      ...CONFIG_DEFAULT,
      enabled: this.env.NODE_ENV === 'development' && this.env.STYLIST_LOCAL_EXPERT,
    });
  }

  async quote() {
    const { enabled } = await this.config();
    return {
      enabled: enabled && this.env.WORKER_SCOPE !== 'media',
      credits: await this.jobs.expertCost(),
    };
  }

  async paid(purchase: ExpertPurchase, run: () => Promise<StylistResponse>) {
    const quote = await this.quote();
    if (!quote.enabled || quote.credits !== purchase.credits)
      throw new DomainError('VALIDATION_FAILED', { fields: ['credits'] });
    try {
      const result = await run();
      const delivered =
        !!purchase.jobId && result.expert?.jobId === purchase.jobId && result.outfits.length > 0;
      if (purchase.jobId) await this.jobs.settleExpert(purchase.jobId, delivered);
      return { result, charged: delivered ? purchase.credits : 0 };
    } catch (err) {
      if (purchase.jobId) await this.jobs.settleExpert(purchase.jobId, false);
      throw err;
    }
  }

  async read(text: string, purchase?: ExpertPurchase): Promise<ExpertReading | null> {
    const config = await this.config();
    if (
      this.env.WORKER_SCOPE === 'media' ||
      !config.enabled ||
      (!purchase && (await this.jobs.expertCost()) > 0)
    )
      return null;
    const clean = scrubStylistText(text);
    if (!clean) return null;
    const key = `stylist:expert:v2:${createHash('sha256').update(normalizeFa(clean)).digest('hex')}`;
    try {
      const hit = await this.redis.get(key);
      const cached = hit ? cachedSchema.safeParse(JSON.parse(hit)) : null;
      if (cached?.success) return cached.data;
      const categories = (await this.categories.all())
        // Leaf categories only («top» alone is no piece).
        .filter((c) => c.id.includes('.') && slotForCategory(c.id) !== null)
        .map((c) => ({ id: c.id, name: c.nameFa }));
      const jobId = await this.jobs.enqueueStylistParse({ text: clean, categories }, purchase);
      if (purchase) purchase.jobId = jobId;
      const wait =
        this.env.APINEX_PAID_FALLBACK && !this.env.DEMO_MODE
          ? Math.max(25_000, config.waitMs)
          : config.waitMs;
      const reading = await this.wait(jobId, wait);
      if (reading) {
        await this.remember(key, reading, config.cacheHours);
        return reading;
      }
      await this.jobs.dropLateStylistParse(jobId);
      // Claimed but slow: its answer still serves the next shopper with the same words.
      void this.wait(jobId, LATE_CACHE_MS)
        .then((late) => (late ? this.remember(key, late, config.cacheHours) : undefined))
        .catch(() => undefined);
      return null;
    } catch (err) {
      if (err instanceof DomainError) throw err;
      // Never a broken page: the rules answer alone (no text in the log).
      this.logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'expert failed');
      return null;
    }
  }

  /** The finished job's answer, or null when it failed or did not finish within `ms`. */
  private async wait(jobId: string, ms: number): Promise<ExpertReading | null> {
    const deadline = Date.now() + ms;
    let wake: () => void = () => undefined;
    const off = this.listener.subscribe(jobId, () => {
      wake();
    });
    try {
      while (Date.now() < deadline) {
        const row = await this.jobs.stylistParseAnswer(jobId);
        if (!row) return null;
        if (row.status === 'SUCCEEDED') {
          const answer = stylistExpertAnswerSchema.safeParse(row.answer);
          return answer.success ? { jobId, answer: answer.data } : null;
        }
        if (row.status === 'FAILED' || row.status === 'NEEDS_REVIEW') return null;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, Math.min(POLL_MS, Math.max(0, deadline - Date.now())));
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
      return null;
    } finally {
      off();
    }
  }

  private async remember(key: string, reading: ExpertReading, hours: number): Promise<void> {
    if (hours <= 0) return;
    await this.redis.set(key, JSON.stringify(reading), 'EX', hours * 3600);
  }
}
