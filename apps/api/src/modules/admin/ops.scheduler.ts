import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { t } from '@stylist/i18n';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { SettingsService } from '../../infra/settings.service';
import { AnalyticsService } from '../analytics';
import { AuditService } from '../audit';
import { FeedbackService } from '../feedback';
import { WooSyncService } from '../integrations/woocommerce';
import { JobsService } from '../jobs';
import { ProductMediaService } from '../media';
import { NotificationsService } from '../notifications';
import { TryonRetentionService } from '../tryon';
import { type Alert, alertThresholdsSchema, evaluateAlerts } from './alerts';

/** Advisory lock keys: one run across API instances (same scheme as Q119). */
const RETENTION_LOCK = 61_101;
const ALERTS_LOCK = 61_102;
const DAY_MS = 86_400_000;
const ALERT_DEDUPE_SECONDS = 86_400;

/**
 * Platform operations of M1.13 in the API process: daily retention (try-on outputs and shopper
 * photos, docs/04, docs/06 §4, Q161) with the analytics partitions, and hourly quality alerts
 * (docs/06 §9, Q160).
 */
@Injectable()
export class OpsScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('OpsScheduler');
  private readonly timers: NodeJS.Timeout[] = [];

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(ProductMediaService) private readonly media: ProductMediaService,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
    @Inject(TryonRetentionService) private readonly tryon: TryonRetentionService,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(WooSyncService) private readonly woo: WooSyncService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.OPS_SCHEDULER) return;
    this.timers.push(
      setInterval(() => {
        void this.locked(RETENTION_LOCK, () => this.retention().then(() => undefined));
      }, this.env.RETENTION_INTERVAL_MS),
      setInterval(() => {
        void this.locked(ALERTS_LOCK, () => this.alerts().then(() => undefined));
      }, this.env.ALERTS_INTERVAL_MS),
    );
  }

  onApplicationShutdown(): void {
    for (const timer of this.timers) clearInterval(timer);
  }

  /**
   * Deletes shopper try-on results after 30 days, or after a year when the shopper allowed
   * keeping them (Feedback.retainConsent), and expired shopper photos. The text trace and QC
   * scores stay. Each deletion is audited without the file key.
   */
  async retention(now: Date = new Date()): Promise<{ outputs: number; photos: number }> {
    const plain = new Date(now.getTime() - this.env.TRYON_OUTPUT_RETENTION_DAYS * DAY_MS);
    const consented = new Date(
      now.getTime() - this.env.TRYON_OUTPUT_RETENTION_CONSENT_DAYS * DAY_MS,
    );
    const due = await this.jobs.tryonOutputsDue(plain);
    const keep = await this.feedback.retainConsented(due.map((j) => j.id));
    let outputs = 0;
    for (const job of due) {
      if (keep.has(job.id) && job.finishedAt >= consented) continue;
      await this.media.purgeJobOutputs(job.shopId, job.id); // results made before M1.9
      await this.tryon.purgeJobOutputs(job.id);
      await this.jobs.markOutputsPurged(job.shopId, job.id);
      await this.audit.record({
        actorUserId: null,
        shopId: job.shopId,
        action: 'TRYON_OUTPUT_PURGED',
        targetType: 'Job',
        targetId: job.id,
        meta: { consent: keep.has(job.id) },
      });
      outputs += 1;
    }
    const photos = await this.tryon.purgeExpiredPhotos(now);
    for (const p of photos) {
      await this.audit.record({
        actorUserId: null,
        shopId: p.shopId,
        action: 'SHOPPER_PHOTO_PURGED',
        targetType: 'ShopperPhoto',
        targetId: p.id,
      });
    }
    await this.analytics.ensurePartitions();
    if (outputs + photos.length > 0) {
      this.logger.log({ outputs, photos: photos.length }, 'retention done');
    }
    return { outputs, photos: photos.length };
  }

  /** Evaluates the rules of docs/06 §9; each rule and subject alerts at most once a day. */
  async alerts(now: Date = new Date()): Promise<Alert[]> {
    const thresholds = await this.settings.get(
      'alerts.thresholds',
      alertThresholdsSchema,
      alertThresholdsSchema.parse({}),
    );
    const [adapters, fallbacks, feedbackReasons, costPerApproved, tryonRating, queue, wooSync] =
      await Promise.all([
        this.jobs.adapterAcceptance(now),
        this.jobs.fallbackReasonCounts(now),
        this.feedback.reasonCounts(now),
        this.jobs.costPerApproved(now),
        this.feedback.tryonRating(new Date(now.getTime() - DAY_MS)),
        this.jobs.queueState(now),
        this.woo.failureStats(new Date(now.getTime() - DAY_MS)),
      ]);
    const fired = evaluateAlerts(
      {
        adapters,
        reasons: [...fallbacks, ...feedbackReasons],
        costPerApproved,
        tryonRating,
        queue,
        wooSync,
      },
      thresholds,
    );
    const sent: Alert[] = [];
    for (const alert of fired) {
      const first = await this.redis.set(
        `alert:${alert.rule}:${alert.key}`,
        '1',
        'EX',
        ALERT_DEDUPE_SECONDS,
        'NX',
      );
      if (first === null) continue;
      this.logger.warn({ rule: alert.rule, key: alert.key, ...alert.values }, 'alert.fired');
      await this.notifications.notifyConsole({
        kind: `ALERT_${alert.rule}`,
        titleFa: t(`alerts.${alert.rule}.title`),
        bodyFa: t(`alerts.${alert.rule}.body`, alert.values),
        link: '/admin/quality',
      });
      sent.push(alert);
    }
    return sent;
  }

  private async locked(key: number, fn: () => Promise<void>): Promise<void> {
    const db = this.prisma.unscoped('ops scheduler advisory lock');
    try {
      await db.$transaction(
        async (tx) => {
          const rows = await tx.$queryRaw<
            { ok: boolean }[]
          >`SELECT pg_try_advisory_xact_lock(${key}) AS ok`;
          if (rows[0]?.ok) await fn();
        },
        { timeout: 10 * 60_000 },
      );
    } catch (err) {
      this.logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'ops job failed',
      );
    }
  }
}
