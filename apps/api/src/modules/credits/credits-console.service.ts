import { Inject, Injectable } from '@nestjs/common';
import type { AdminGrantRow, AutoGrantRuleView, CreditFlow } from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { AuditService } from '../audit';
import { type AdminRequestMeta, CreditsService, auditRequest } from './credits.service';

export interface AccountSearch {
  /** Restrict to these owners (resolved by the caller from a phone, name or slug). */
  shopIds?: string[] | undefined;
  userIds?: string[] | undefined;
  accountIds?: string[] | undefined;
  ownerType?: 'SHOP' | 'USER' | undefined;
  frozen?: boolean | undefined;
  lowBalance?: boolean | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

export interface AccountRowData {
  id: string;
  ownerType: 'SHOP' | 'USER';
  shopId: string | null;
  userId: string | null;
  balance: number;
  reserved: number;
  frozen: boolean;
  lowBalanceAt: number;
}

export interface LedgerExportRow {
  id: string;
  createdAt: Date;
  accountId: string;
  ownerType: 'SHOP' | 'USER';
  shopId: string | null;
  userId: string | null;
  kind: string;
  amount: number;
  balanceAfter: number;
  reservedAfter: number;
  jobId: string | null;
  paymentId: string | null;
  grantId: string | null;
  batchId: string | null;
  actorUserId: string | null;
  noteFa: string | null;
}

export interface BatchRow {
  id: string;
  name: string;
  status: 'DRAFT' | 'PREVIEWED' | 'RUNNING' | 'DONE' | 'FAILED' | 'REVERSED';
  selector: unknown;
  reasonCode: string;
  reasonText: string;
  recipientNote: string | null;
  expiresAt: Date | null;
  previewCount: number | null;
  previewTotal: number | null;
  doneCount: number;
  actorUserId: string;
  createdAt: Date;
}

const ACCOUNT_SELECT = {
  id: true,
  ownerType: true,
  shopId: true,
  userId: true,
  balance: true,
  reserved: true,
  frozen: true,
  lowBalanceAt: true,
} as const;

const EXPORT_PAGE = 1000;

/**
 * Read side of the central credits console (docs/07 §5.1–5.2, M1.11) plus the batch reversal and
 * the auto-grant rules. Reads only credit tables; names of shops and users, provider costs and
 * job states come from their own modules through the admin module (CLAUDE.md rule 2).
 */
@Injectable()
export class CreditsConsoleService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Platform liability: what all wallets hold. */
  async liability(): Promise<{ balance: number; reserved: number; wallets: number }> {
    const agg = await this.raw('liability').creditAccount.aggregate({
      _sum: { balance: true, reserved: true },
      _count: { _all: true },
    });
    return {
      balance: agg._sum.balance ?? 0,
      reserved: agg._sum.reserved ?? 0,
      wallets: agg._count._all,
    };
  }

  /** Credits in and out of all wallets in [from, to). */
  async flow(from: Date, to: Date): Promise<CreditFlow> {
    const rows = await this.raw('flow totals').creditLedger.groupBy({
      by: ['kind'],
      where: { createdAt: { gte: from, lt: to } },
      _sum: { amount: true },
    });
    const sum = (kind: string) => rows.find((r) => r.kind === kind)?._sum.amount ?? 0;
    return {
      manualGranted: sum('ADMIN_GRANT'),
      manualDeducted: sum('ADMIN_DEDUCT'),
      purchased: sum('PURCHASE'),
      planMonthly: sum('PLAN_MONTHLY'),
      autoGranted: sum('AUTO_GRANT'),
      consumed: sum('CAPTURE'),
      expired: sum('EXPIRE'),
      reversed: sum('REVERSAL'),
      refunded: sum('REFUND'),
    };
  }

  /** Wallets that used the most credits in [from, to). */
  async topConsumers(
    from: Date,
    to: Date,
    limit = 20,
  ): Promise<(AccountRowData & { consumed: number })[]> {
    const rows = await this.raw('top consumers').creditLedger.groupBy({
      by: ['accountId'],
      where: { kind: 'CAPTURE', createdAt: { gte: from, lt: to } },
      _sum: { amount: true },
      orderBy: { _sum: { amount: 'desc' } },
      take: limit,
    });
    const accounts = await this.accounts(rows.map((r) => r.accountId));
    return rows.flatMap((r) => {
      const a = accounts.get(r.accountId);
      return a ? [{ ...a, consumed: r._sum.amount ?? 0 }] : [];
    });
  }

  /** Job ids charged (CAPTURE) in [from, to), optionally for one wallet. */
  async capturedJobIds(opts: { accountId?: string; from?: Date; to?: Date }): Promise<string[]> {
    const rows = await this.raw('captured jobs').creditLedger.findMany({
      where: {
        kind: 'CAPTURE',
        jobId: { not: null },
        ...(opts.accountId ? { accountId: opts.accountId } : {}),
        ...(opts.from || opts.to
          ? {
              createdAt: {
                ...(opts.from ? { gte: opts.from } : {}),
                ...(opts.to ? { lt: opts.to } : {}),
              },
            }
          : {}),
      },
      select: { jobId: true },
    });
    return rows.flatMap((r) => (r.jobId ? [r.jobId] : []));
  }

  /** Jobs of a wallet with a reservation that was neither captured nor released yet. */
  async openReservationJobIds(accountId: string): Promise<string[]> {
    const rows = await this.raw('running jobs of a wallet').creditLedger.findMany({
      where: { accountId, jobId: { not: null }, kind: { in: ['RESERVE', 'CAPTURE', 'RELEASE'] } },
      select: { jobId: true, kind: true },
    });
    const settled = new Set(rows.filter((r) => r.kind !== 'RESERVE').map((r) => r.jobId));
    return [
      ...new Set(
        rows.flatMap((r) =>
          r.kind === 'RESERVE' && r.jobId && !settled.has(r.jobId) ? [r.jobId] : [],
        ),
      ),
    ];
  }

  /**
   * Wallet search (docs/07 §5.1 item 2). Owner lists come from the caller; an empty list means
   * "no match". Ordered by id; cursor = last id.
   */
  async search(q: AccountSearch): Promise<{ items: AccountRowData[]; nextCursor: string | null }> {
    const limit = Math.min(Math.max(q.limit ?? 50, 1), 100);
    const ownerFilters: Prisma.CreditAccountWhereInput[] = [];
    if (q.shopIds) ownerFilters.push({ shopId: { in: q.shopIds } });
    if (q.userIds) ownerFilters.push({ userId: { in: q.userIds } });
    if (q.accountIds) ownerFilters.push({ id: { in: q.accountIds } });
    const where: Prisma.CreditAccountWhereInput = {
      ...(ownerFilters.length > 0 ? { OR: ownerFilters } : {}),
      ...(q.ownerType ? { ownerType: q.ownerType } : {}),
      ...(q.frozen !== undefined ? { frozen: q.frozen } : {}),
    };
    let rows: AccountRowData[];
    if (q.lowBalance) {
      // balance - reserved < lowBalanceAt compares two columns: SQL over the filtered ids.
      const candidates = await this.raw('wallet search').creditAccount.findMany({
        where,
        select: ACCOUNT_SELECT,
        orderBy: { id: 'asc' },
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      });
      rows = candidates.filter((a) => a.balance - a.reserved < a.lowBalanceAt).slice(0, limit + 1);
    } else {
      rows = await this.raw('wallet search').creditAccount.findMany({
        where,
        select: ACCOUNT_SELECT,
        orderBy: { id: 'asc' },
        take: limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      });
    }
    const page = rows.slice(0, limit);
    return {
      items: page,
      nextCursor: rows.length > limit ? (page[page.length - 1]?.id ?? null) : null,
    };
  }

  async accounts(ids: string[]): Promise<Map<string, AccountRowData>> {
    if (ids.length === 0) return new Map();
    const rows = await this.raw('wallets by id').creditAccount.findMany({
      where: { id: { in: ids } },
      select: ACCOUNT_SELECT,
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Manual grants and deducts of a wallet, newest first, with what is left of each lot. */
  async grants(accountId: string): Promise<AdminGrantRow[]> {
    await this.credits.get(accountId);
    const db = this.raw('grants of a wallet');
    const grants = await db.adminGrant.findMany({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const lots = await db.creditLot.findMany({
      where: { grantId: { in: grants.map((g) => g.id) } },
      select: { grantId: true, remaining: true },
    });
    const left = new Map(lots.map((l) => [l.grantId, l.remaining]));
    return grants.map((g) => ({
      id: g.id,
      direction: g.direction === 'DEDUCT' ? 'DEDUCT' : 'GRANT',
      amount: g.amount,
      remaining: left.get(g.id) ?? null,
      reasonCode: g.reasonCode,
      reasonText: g.reasonText,
      recipientNote: g.recipientNote,
      expiresAt: g.expiresAt?.toISOString() ?? null,
      batchId: g.batchId,
      actorUserId: g.actorUserId,
      reversedAt: g.reversedAt?.toISOString() ?? null,
      createdAt: g.createdAt.toISOString(),
    }));
  }

  async batch(batchId: string): Promise<BatchRow> {
    const batch = await this.prisma.client.grantBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new DomainError('BATCH_NOT_FOUND');
    return batch;
  }

  async batches(cursor?: string): Promise<{ items: BatchRow[]; nextCursor: string | null }> {
    const limit = 50;
    const rows = await this.prisma.client.grantBatch.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    return { items: page, nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null };
  }

  /** Batches left RUNNING (the API stopped mid-run); the runner resumes them. */
  async runningBatchIds(): Promise<string[]> {
    const rows = await this.prisma.client.grantBatch.findMany({
      where: { status: 'RUNNING' },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  /**
   * Marks a previewed (or failed) batch RUNNING so the background runner takes it (Q140).
   * Returns false when it is already running.
   */
  async markRunning(batchId: string): Promise<boolean> {
    const batch = await this.batch(batchId);
    if (batch.status === 'RUNNING') return false;
    if (!['PREVIEWED', 'FAILED'].includes(batch.status))
      throw new DomainError('BATCH_STATE_INVALID');
    await this.prisma.client.grantBatch.update({
      where: { id: batchId },
      data: { status: 'RUNNING' },
    });
    return true;
  }

  /**
   * Reverses every grant of a finished batch (docs/07 §5.1 item 5): only the unused part of each
   * comes back. Grants already reversed one by one are skipped. Safe to repeat after a stop.
   */
  async reverseBatch(
    batchId: string,
    reasonText: string,
    actorUserId: string,
    requestMeta?: AdminRequestMeta,
  ): Promise<{ grants: number; reversed: number; notReturned: number }> {
    const batch = await this.batch(batchId);
    if (batch.status !== 'DONE' && batch.status !== 'FAILED') {
      throw new DomainError('BATCH_STATE_INVALID');
    }
    const grants = await this.prisma.client.adminGrant.findMany({
      where: { batchId, direction: 'GRANT', reversedAt: null },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    let reversed = 0;
    let notReturned = 0;
    for (const g of grants) {
      try {
        const r = await this.credits.reverseGrant(g.id, reasonText, actorUserId, requestMeta);
        reversed += r.reversed;
        notReturned += r.notReturned;
      } catch (err) {
        // Reversed meanwhile (a single reversal, or a second run): nothing to return.
        if (!(err instanceof DomainError && err.code === 'GRANT_ALREADY_REVERSED')) throw err;
      }
    }
    await this.prisma.client.grantBatch.update({
      where: { id: batchId },
      data: { status: 'REVERSED' },
    });
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'CREDITS_BATCH_REVERSED',
      targetType: 'GrantBatch',
      targetId: batchId,
      meta: {
        grants: grants.length,
        reversed,
        notReturned,
        reasonText,
        ...(requestMeta ? { request: auditRequest(requestMeta) } : {}),
      },
    });
    return { grants: grants.length, reversed, notReturned };
  }

  /** Ledger rows in [from, to), oldest first, a page at a time (CSV export). */
  async *exportLedger(from: Date, to: Date, kind?: string): AsyncGenerator<LedgerExportRow[]> {
    const db = this.raw('ledger export');
    let cursor: string | undefined;
    for (;;) {
      const rows = await db.creditLedger.findMany({
        where: {
          createdAt: { gte: from, lt: to },
          ...(kind ? { kind: kind as Prisma.EnumLedgerKindFilter['equals'] } : {}),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: EXPORT_PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: { account: { select: { ownerType: true, shopId: true, userId: true } } },
      });
      if (rows.length === 0) return;
      yield rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        accountId: r.accountId,
        ownerType: r.account.ownerType,
        shopId: r.account.shopId,
        userId: r.account.userId,
        kind: r.kind,
        amount: r.amount,
        balanceAfter: r.balanceAfter,
        reservedAfter: r.reservedAfter,
        jobId: r.jobId,
        paymentId: r.paymentId,
        grantId: r.grantId,
        batchId: r.batchId,
        actorUserId: r.actorUserId,
        noteFa: r.noteFa,
      }));
      if (rows.length < EXPORT_PAGE) return;
      cursor = rows[rows.length - 1]?.id;
    }
  }

  async autoGrantRules(): Promise<AutoGrantRuleView[]> {
    const rows = await this.prisma.client.autoGrantRule.findMany({ orderBy: { id: 'asc' } });
    return rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() }));
  }

  /** Edits one auto-grant rule (docs/07 §5.1 item 8); AuditLog keeps before and after. */
  async updateAutoGrantRule(
    id: string,
    patch: { amount: number; expiresInDays: number | null; active: boolean },
    actorUserId: string,
    requestMeta?: AdminRequestMeta,
  ): Promise<AutoGrantRuleView> {
    return this.prisma.client.$transaction(async (tx) => {
      const before = await tx.autoGrantRule.findUnique({ where: { id } });
      if (!before) throw new DomainError('NOT_FOUND');
      const after = await tx.autoGrantRule.update({
        where: { id },
        data: { ...patch, updatedBy: actorUserId },
      });
      await this.audit.record(
        {
          actorUserId,
          shopId: null,
          action: 'CREDITS_AUTO_GRANT_CHANGED',
          targetType: 'AutoGrantRule',
          targetId: id,
          meta: {
            before: {
              amount: before.amount,
              expiresInDays: before.expiresInDays,
              active: before.active,
            },
            after: patch,
            ...(requestMeta ? { request: auditRequest(requestMeta) } : {}),
          },
        },
        tx,
      );
      return { ...after, updatedAt: after.updatedAt.toISOString() };
    });
  }

  private raw(reason: string) {
    return this.prisma.unscoped(`credits console: ${reason} (wallet tables have no RLS, Q127)`);
  }
}
