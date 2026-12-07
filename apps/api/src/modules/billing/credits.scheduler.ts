import { createHash } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { t } from '@stylist/i18n';
import { z } from 'zod';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { SettingsService } from '../../infra/settings.service';
import { AuditService } from '../audit';
import { CreditsConsoleService, CreditsService } from '../credits';
import { JobsService } from '../jobs';
import { NotificationsService } from '../notifications';
import { BillingService } from './billing.service';

/** Advisory lock keys: one run across API instances (Q119). */
const EXPIRE_LOCK = 61_001;
const RECONCILE_LOCK = 61_002;
/** Expiry notice window (docs/07 §3: warn 7 days before). */
const NOTICE_DAYS = 7;
/** A finished job's reservation still open after this long was missed by the listener. */
const STALE_RESERVATION_MS = 15 * 60 * 1000;
const DAY_MS = 86_400_000;

/** Written by tools/models-sync after each run (Q99). */
const modelsSyncStatusSchema = z.object({
  checkedAt: z.string(),
  problems: z.array(z.string()),
});

const faNumber = (n: number) => n.toLocaleString('fa-IR');
const faDate = (d: Date) =>
  new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'medium',
    timeZone: 'Asia/Tehran',
  }).format(d);

/** Hourly lot expiry and nightly reconciliation in the API process (Q118, Q119). */
@Injectable()
export class CreditsScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('CreditsScheduler');
  private readonly timers: NodeJS.Timeout[] = [];

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(CreditsConsoleService) private readonly creditsConsole: CreditsConsoleService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.CREDITS_SCHEDULER) return;
    this.timers.push(
      setInterval(() => {
        void this.locked(EXPIRE_LOCK, () => this.expire());
      }, this.env.CREDITS_EXPIRE_INTERVAL_MS),
      setInterval(() => {
        void this.locked(RECONCILE_LOCK, () => this.reconcile());
      }, this.env.CREDITS_RECONCILE_INTERVAL_MS),
    );
  }

  onApplicationShutdown(): void {
    for (const t of this.timers) clearInterval(t);
  }

  /**
   * Expires due lots, then records one CREDITS_EXPIRING notice per wallet and expiry date for
   * credit that expires within 7 days: AuditLog plus an in-app notification to the wallet's
   * owner (Q118, M1.11). Also raises the models-sync alert (Q99).
   */
  async expire(now: Date = new Date()): Promise<void> {
    await this.credits.expireLots(now);
    await this.billing.expireSubscriptions(now);
    const settled = await this.jobs.settleStaleReservations(
      new Date(now.getTime() - STALE_RESERVATION_MS),
    );
    if (settled > 0) this.logger.warn({ count: settled }, 'settled stale reservations');
    // M1.9 (Q5): a try-on result nobody received within a day is released, never charged.
    const undelivered = await this.jobs.releaseUndeliveredTryons(now);
    if (undelivered > 0) this.logger.log({ count: undelivered }, 'released undelivered try-ons');
    for (const soon of await this.credits.expiringSoon(now, NOTICE_DAYS)) {
      const day = soon.expiresAt.toISOString().slice(0, 10);
      const first = await this.redis.set(
        `credits-expiring:${soon.accountId}:${day}`,
        '1',
        'EX',
        (NOTICE_DAYS + 1) * 86_400,
        'NX',
      );
      if (first === null) continue;
      const wallet = await this.credits.get(soon.accountId);
      await this.audit.record({
        actorUserId: null,
        shopId: wallet.shopId,
        action: 'CREDITS_EXPIRING',
        targetType: 'CreditAccount',
        targetId: soon.accountId,
        meta: { amount: soon.amount, expiresAt: soon.expiresAt.toISOString() },
      });
      const unit = await this.settings.get(
        'credits.unitNameFa',
        z.string().min(1),
        t('credits.unitName'),
      );
      const input = {
        kind: 'CREDITS_EXPIRING',
        titleFa: t('notifications.creditsExpiring', {
          amount: faNumber(soon.amount),
          unit,
          date: faDate(soon.expiresAt),
        }),
        bodyFa: '',
        link: wallet.shopId ? '/dashboard/credits' : '/account/credits',
      };
      if (wallet.shopId) await this.notifications.notifyShop(wallet.shopId, input);
      else if (wallet.userId) await this.notifications.notify([wallet.userId], input);
    }
    await this.modelsSyncAlert();
  }

  /** New routed-model problems from the last models-sync run go to every SUPER_ADMIN (Q99). */
  async modelsSyncAlert(): Promise<void> {
    const status = await this.settings.get('ai.modelsSync.status', modelsSyncStatusSchema, {
      checkedAt: '',
      problems: [],
    });
    if (status.problems.length === 0) return;
    const first = await this.redis.set(
      // Once per set of problems: a problem that persists across runs is not sent again.
      `models-sync-alerted:${createHash('sha256')
        .update([...status.problems].sort().join('\n'))
        .digest('hex')}`,
      '1',
      'EX',
      30 * 86_400,
      'NX',
    );
    if (first === null) return;
    await this.notifications.notifySuperAdmins({
      kind: 'MODELS_SYNC_ALERT',
      titleFa: t('notifications.modelsSyncAlert'),
      bodyFa: status.problems.slice(0, 20).join('\n'),
      link: '/admin/settings',
    });
  }

  /** Grants, deducts and reversals of the last day, to every SUPER_ADMIN (docs/07 §6). */
  async dailyReport(now: Date = new Date()): Promise<void> {
    const flow = await this.creditsConsole.flow(new Date(now.getTime() - DAY_MS), now);
    if (flow.manualGranted + flow.manualDeducted + flow.reversed === 0) return;
    await this.notifications.notifySuperAdmins({
      kind: 'CREDITS_DAILY_REPORT',
      titleFa: t('notifications.dailyReportTitle'),
      bodyFa: t('notifications.dailyReportBody', {
        granted: faNumber(flow.manualGranted),
        deducted: faNumber(flow.manualDeducted),
        reversed: faNumber(flow.reversed),
      }),
      link: '/admin/credits',
    });
  }

  /**
   * Nightly ledger check (docs/07 §1.5): a mismatch is an ERROR log, an AuditLog row and an
   * in-app alert to every SUPER_ADMIN. The daily grants report goes out on the same tick.
   */
  async reconcile(): Promise<void> {
    await this.dailyReport();
    const mismatches = await this.credits.reconcile();
    if (mismatches.length > 0) {
      await this.notifications.notifySuperAdmins({
        kind: 'RECONCILE_MISMATCH',
        titleFa: t('notifications.reconcileMismatch', { count: faNumber(mismatches.length) }),
        bodyFa: mismatches
          .map((m) => m.accountId)
          .slice(0, 20)
          .join('\n'),
        link: '/admin/credits',
      });
    }
    for (const m of mismatches) {
      this.logger.error({ accountId: m.accountId }, 'credits reconcile mismatch');
      await this.audit.record({
        actorUserId: null,
        shopId: null,
        action: 'CREDITS_RECONCILE_MISMATCH',
        targetType: 'CreditAccount',
        targetId: m.accountId,
        meta: {
          balance: m.balance,
          reserved: m.reserved,
          ledgerBalance: m.ledgerBalance,
          ledgerReserved: m.ledgerReserved,
          lots: m.lots,
        },
      });
    }
  }

  private async locked(key: number, fn: () => Promise<void>): Promise<void> {
    const db = this.prisma.unscoped('credits scheduler advisory lock');
    try {
      await db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<
          { ok: boolean }[]
        >`SELECT pg_try_advisory_xact_lock(${key}) AS ok`;
        if (rows[0]?.ok) await fn();
      });
    } catch (err) {
      this.logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'credits job failed',
      );
    }
  }
}
