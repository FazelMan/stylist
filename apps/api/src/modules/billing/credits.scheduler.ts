import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { AuditService } from '../audit';
import { CreditsService } from '../credits';
import { JobsService } from '../jobs';
import { BillingService } from './billing.service';

/** Advisory lock keys: one run across API instances (Q119). */
const EXPIRE_LOCK = 61_001;
const RECONCILE_LOCK = 61_002;
/** Expiry notice window (docs/07 §3: warn 7 days before). */
const NOTICE_DAYS = 7;
/** A finished job's reservation still open after this long was missed by the listener. */
const STALE_RESERVATION_MS = 15 * 60 * 1000;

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
   * credit that expires within 7 days (Q118; in-app and SMS notices come in M1.11).
   */
  async expire(now: Date = new Date()): Promise<void> {
    await this.credits.expireLots(now);
    await this.billing.expireSubscriptions(now);
    const settled = await this.jobs.settleStaleReservations(
      new Date(now.getTime() - STALE_RESERVATION_MS),
    );
    if (settled > 0) this.logger.warn({ count: settled }, 'settled stale reservations');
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
    }
  }

  /** Nightly ledger check (docs/07 §1.5); a mismatch is an ERROR log and an AuditLog row. */
  async reconcile(): Promise<void> {
    const mismatches = await this.credits.reconcile();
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
