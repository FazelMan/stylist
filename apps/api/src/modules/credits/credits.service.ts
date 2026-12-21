import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { AuditService, type AuditAction } from '../audit';

/** The owner of a wallet: a shop or a user (docs/07 §1). */
export type WalletOwnerRef = { shopId: string } | { userId: string };
export type GrantReasonCode =
  'PROMO' | 'COMPENSATION' | 'PARTNERSHIP' | 'TEST' | 'CORRECTION' | 'OTHER';
type LotSourceName = 'PURCHASE' | 'PLAN_MONTHLY' | 'AUTO_GRANT' | 'ADMIN_GRANT' | 'REFUND';

/** Where an admin change came from, for the audit entry (docs/07 §6). */
export type LedgerKindName =
  | 'PURCHASE'
  | 'PLAN_MONTHLY'
  | 'AUTO_GRANT'
  | 'ADMIN_GRANT'
  | 'ADMIN_DEDUCT'
  | 'RESERVE'
  | 'CAPTURE'
  | 'RELEASE'
  | 'EXPIRE'
  | 'REVERSAL'
  | 'REFUND';

export interface AdminRequestMeta {
  ip?: string | undefined;
  userAgent?: string | undefined;
}

export interface AdminGrantRequest {
  owner: WalletOwnerRef;
  direction: 'GRANT' | 'DEDUCT';
  amount: number;
  reasonCode: GrantReasonCode;
  reasonText: string;
  recipientNote?: string | undefined;
  expiresAt?: Date | undefined;
  idempotencyKey: string;
  actorUserId: string;
  batchId?: string | undefined;
  requestMeta?: AdminRequestMeta | undefined;
}

export interface BatchRecipient {
  owner: WalletOwnerRef;
  amount: number;
}

export interface CreateBatch {
  name: string;
  recipients: BatchRecipient[];
  /** How the recipients were chosen (console display; M1.11). */
  source?:
    { kind: 'LIST' | 'FILTER' | 'CSV'; filter?: unknown; invalidRows?: unknown[] } | undefined;
  reasonCode: GrantReasonCode;
  reasonText: string;
  recipientNote?: string | undefined;
  expiresAt?: Date | undefined;
  actorUserId: string;
}

export interface WalletState {
  id: string;
  ownerType: 'SHOP' | 'USER';
  shopId: string | null;
  userId: string | null;
  balance: number;
  reserved: number;
  frozen: boolean;
  lowBalanceAt: number;
}

export interface Mismatch {
  accountId: string;
  balance: number;
  reserved: number;
  ledgerBalance: number;
  ledgerReserved: number;
  lots: number;
}

export interface LotAllocation {
  lotId: string;
  amount: number;
}

/** Plan discount of a wallet, in percent (provided by the billing module; Q27). */
export type DiscountLookup = (tx: TenantTx, accountId: string, at: Date) => Promise<number>;
/** Job type of each job id (provided by the jobs module, for usage by job type; Q120). */
export type JobTypeLookup = (jobIds: string[]) => Promise<Map<string, string>>;
/**
 * Which of these owners exist, as `ownerKey`s (provided by the admin module from the shops and
 * users services; credits does not read their tables).
 */
export type OwnerCheck = (owners: WalletOwnerRef[]) => Promise<Set<string>>;

/** Batches run in chunks of this size (docs/07 §5.2). */
const BATCH_CHUNK = 500;
const IN_KINDS = ['PURCHASE', 'PLAN_MONTHLY', 'AUTO_GRANT', 'ADMIN_GRANT', 'REFUND'];
const OUT_KINDS = ['ADMIN_DEDUCT', 'EXPIRE', 'REVERSAL'];

interface LockedAccount {
  id: string;
  balance: number;
  reserved: number;
  frozen: boolean;
}

const batchSelectorSchema = {
  parse(raw: unknown): BatchRecipient[] {
    const list = (raw as { recipients?: unknown } | null)?.recipients;
    if (!Array.isArray(list)) return [];
    return list.flatMap((r: unknown): BatchRecipient[] => {
      const o = r as { shopId?: unknown; userId?: unknown; amount?: unknown };
      if (typeof o.amount !== 'number') return [];
      if (typeof o.shopId === 'string') return [{ owner: { shopId: o.shopId }, amount: o.amount }];
      if (typeof o.userId === 'string') return [{ owner: { userId: o.userId }, amount: o.amount }];
      return [];
    });
  },
};

/** IP and User-Agent of an admin change, trimmed (docs/07 §6: audit "IP، User-Agent"). */
export function auditRequest(meta: AdminRequestMeta): Record<string, string> {
  return {
    ...(meta.ip ? { ip: meta.ip.slice(0, 64) } : {}),
    ...(meta.userAgent ? { userAgent: meta.userAgent.slice(0, 300) } : {}),
  };
}

export function ownerKey(owner: WalletOwnerRef): string {
  return 'shopId' in owner ? `shop:${owner.shopId}` : `user:${owner.userId}`;
}

/**
 * Credit wallets, lots and the ledger (CLAUDE.md rule 5, docs/07). The only code that changes a
 * balance. Every change locks the wallet row (`SELECT ... FOR UPDATE`), keeps `balance = sum of
 * lot remaining` and `reserved <= balance`, and writes one append-only ledger row with the
 * totals after it. Wallet rows are read and written with SQL: user wallets have no shopId, and
 * credit tables have no RLS (Decision Q127); access is checked by the callers' guards.
 */
@Injectable()
export class CreditsService {
  private readonly logger = new Logger('Credits');
  private discount: DiscountLookup = async () => Promise.resolve(0);
  private jobTypes: JobTypeLookup = async () => Promise.resolve(new Map<string, string>());
  private ownerCheck: OwnerCheck | null = null;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // Exclude simulated money without rewriting the append-only ledger or removing lots.
  private simulated = false;

  useSimulatedCredits(enabled: boolean) {
    this.simulated = enabled;
  }

  private eligibleLot() {
    return this.simulated
      ? Prisma.empty
      : Prisma.sql`
      AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.id=l."paymentId" AND p.gateway='fake')
      AND NOT EXISTS (SELECT 1 FROM admin_grants g WHERE g.id=l."grantId" AND g."reasonCode"='TEST')`;
  }

  private usableBalance() {
    return this.simulated
      ? Prisma.sql`a.balance`
      : Prisma.sql`
      (SELECT COALESCE(SUM(l.remaining),0)::int FROM credit_lots l
       WHERE l."accountId"=a.id AND l.remaining>0 ${this.eligibleLot()}) AS balance`;
  }

  // ---------- hooks (no import back: billing and jobs import credits) ----------

  provideDiscount(lookup: DiscountLookup): void {
    this.discount = lookup;
  }

  provideJobTypes(lookup: JobTypeLookup): void {
    this.jobTypes = lookup;
  }

  provideOwnerCheck(check: OwnerCheck): void {
    this.ownerCheck = check;
  }

  /** Owners (of `owners`) that do not exist; empty when no check is registered. */
  private async missingOwners(owners: WalletOwnerRef[]): Promise<WalletOwnerRef[]> {
    if (!this.ownerCheck || owners.length === 0) return [];
    const existing = await this.ownerCheck(owners);
    return owners.filter((o) => !existing.has(ownerKey(o)));
  }

  // ---------- wallets ----------

  /** The wallet id of a shop or user, created empty on first use. */
  async accountFor(owner: WalletOwnerRef, tx?: TenantTx): Promise<string> {
    return this.inTx(tx, async (db) => {
      const id = randomUUID();
      if ('shopId' in owner) {
        await db.$executeRaw`INSERT INTO credit_accounts (id, "ownerType", "shopId")
          VALUES (${id}, 'SHOP', ${owner.shopId}) ON CONFLICT DO NOTHING`;
        const rows = await db.$queryRaw<{ id: string }[]>`
          SELECT id FROM credit_accounts WHERE "shopId" = ${owner.shopId}`;
        return this.first(rows).id;
      }
      await db.$executeRaw`INSERT INTO credit_accounts (id, "ownerType", "userId")
        VALUES (${id}, 'USER', ${owner.userId}) ON CONFLICT DO NOTHING`;
      const rows = await db.$queryRaw<{ id: string }[]>`
        SELECT id FROM credit_accounts WHERE "userId" = ${owner.userId}`;
      return this.first(rows).id;
    });
  }

  /** The wallet of an owner, or null when it has none yet (reads never create one). */
  async find(owner: WalletOwnerRef): Promise<WalletState | null> {
    const db = this.raw('read a wallet by owner');
    const rows =
      'shopId' in owner
        ? await db.$queryRaw<
            WalletState[]
          >`SELECT id, "ownerType", "shopId", "userId", ${this.usableBalance()},
            reserved, frozen, "lowBalanceAt" FROM credit_accounts a WHERE "shopId" = ${owner.shopId}`
        : await db.$queryRaw<
            WalletState[]
          >`SELECT id, "ownerType", "shopId", "userId", ${this.usableBalance()},
            reserved, frozen, "lowBalanceAt" FROM credit_accounts a WHERE "userId" = ${owner.userId}`;
    return rows[0] ?? null;
  }

  /**
   * Inside a transaction pass `tx`: a read on the main pool while the caller holds a connection
   * waits for a free one, and under load (a WooCommerce sync) the caller's transaction expired
   * (studio precheck, 5 s).
   */
  async get(accountId: string, tx?: TenantTx): Promise<WalletState> {
    const db = tx ?? this.raw('read a wallet by id');
    const rows = await db.$queryRaw<WalletState[]>`
      SELECT id, "ownerType", "shopId", "userId", ${this.usableBalance()}, reserved, frozen, "lowBalanceAt"
      FROM credit_accounts a WHERE id = ${accountId}`;
    const row = rows[0];
    if (!row) throw new DomainError('CREDITS_ACCOUNT_NOT_FOUND');
    return row;
  }

  /** Job cost after the wallet's active plan discount: ceil(base × (100 − d) / 100) (Q27). */
  async costFor(tx: TenantTx, accountId: string, base: number): Promise<number> {
    if (base <= 0) return 0;
    const pct = Math.min(100, Math.max(0, await this.discount(tx, accountId, new Date())));
    return Math.ceil((base * (100 - pct)) / 100);
  }

  // ---------- job cycle: reserve → capture on delivery, release on failure ----------

  /** Reserves `amount` for a new job in the caller's transaction (docs/07 §3). */
  async reserve(tx: TenantTx, accountId: string, amount: number, jobId: string): Promise<void> {
    if (amount <= 0) return;
    const acc = await this.lock(tx, accountId);
    if (acc.frozen) throw new DomainError('CREDITS_FROZEN');
    const available = (await this.spendable(tx, acc)) - acc.reserved;
    if (available < amount) {
      throw new DomainError('CREDITS_INSUFFICIENT', { needed: amount, available });
    }
    await this.write(
      tx,
      acc,
      { reserved: acc.reserved + amount },
      {
        kind: 'RESERVE',
        amount,
        jobId,
      },
    );
  }

  /** Charges a job's reservation (delivery). Idempotent; no reservation → nothing. */
  async capture(jobId: string, tx?: TenantTx): Promise<void> {
    await this.settle(jobId, 'CAPTURE', tx);
  }

  /** Releases a job's reservation (failure, cancel). Idempotent; no reservation → nothing. */
  async release(jobId: string, tx?: TenantTx): Promise<void> {
    await this.settle(jobId, 'RELEASE', tx);
  }

  /**
   * Gives back `percent` % of what a job was charged (M1.7 ب reject rule, SCP-0010) as a new lot
   * without expiry. Once per job: a second call, or a job that was never charged, returns 0.
   */
  async refundJob(jobId: string, percent: number, tx?: TenantTx): Promise<number> {
    return this.inTx(tx, async (db) => {
      const capture = await db.creditLedger.findFirst({
        where: { jobId, kind: 'CAPTURE' },
        select: { accountId: true, amount: true },
      });
      if (!capture) return 0;
      const amount = Math.floor((capture.amount * Math.min(Math.max(percent, 0), 100)) / 100);
      if (amount <= 0) return 0;
      // Under the wallet lock: two concurrent rejects see each other's REFUND row.
      const acc = await this.lock(db, capture.accountId);
      const done = await db.creditLedger.findFirst({
        where: { jobId, kind: 'REFUND' },
        select: { id: true },
      });
      if (done) return 0;
      await this.addLot(db, acc, { source: 'REFUND', amount, expiresAt: null, jobId });
      return amount;
    });
  }

  /** Credits given back per job (REFUND rows). */
  async refunds(tx: TenantTx, jobIds: readonly string[]): Promise<Map<string, number>> {
    if (jobIds.length === 0) return new Map();
    const rows = await tx.creditLedger.findMany({
      where: { jobId: { in: [...jobIds] }, kind: 'REFUND' },
      select: { jobId: true, amount: true },
    });
    return new Map(rows.map((r) => [r.jobId ?? '', r.amount]));
  }

  /**
   * ADR 0080: credits charged per job (CAPTURE rows, then REFUND rows taking part back), with
   * the moment of each row, for the SUPER_ADMIN cost report.
   */
  async chargesOfJobs(
    jobIds: readonly string[],
  ): Promise<{ jobId: string; credits: number; at: Date }[]> {
    if (jobIds.length === 0) return [];
    const rows = await this.raw('cost report: charges of jobs').creditLedger.findMany({
      where: { jobId: { in: [...jobIds] }, kind: { in: ['CAPTURE', 'REFUND'] } },
      select: { jobId: true, kind: true, amount: true, createdAt: true },
    });
    return rows.map((r) => ({
      jobId: r.jobId ?? '',
      credits: r.kind === 'CAPTURE' ? r.amount : -r.amount,
      at: r.createdAt,
    }));
  }

  /**
   * Locks a wallet row until the caller's transaction ends. The try-on quota count runs under the
   * shop wallet's lock, so two concurrent try-ons cannot both pass the last free slot.
   */
  async lockWallet(tx: TenantTx, accountId: string): Promise<void> {
    await this.lock(tx, accountId);
  }

  /**
   * Jobs whose RESERVE is older than `before` and has neither CAPTURE nor RELEASE: candidates
   * for the stale-reservation sweep (the jobs module decides from the job status).
   */
  async openReservations(before: Date, limit = 500): Promise<string[]> {
    const rows = await this.raw('stale reservation sweep').$queryRaw<{ jobId: string }[]>`
      SELECT r."jobId" FROM credit_ledger r
      WHERE r.kind = 'RESERVE' AND r."jobId" IS NOT NULL AND r."createdAt" < ${before}
        AND NOT EXISTS (
          SELECT 1 FROM credit_ledger s
          WHERE s."jobId" = r."jobId" AND s.kind IN ('CAPTURE', 'RELEASE'))
      ORDER BY r."createdAt" LIMIT ${limit}`;
    return rows.map((r) => r.jobId);
  }

  /** Reservations of `jobIds` on one wallet that are not released (try-on quota; Q124). */
  async countCharged(tx: TenantTx, accountId: string, jobIds: string[]): Promise<number> {
    if (jobIds.length === 0) return 0;
    const reserves = await tx.creditLedger.findMany({
      where: { accountId, kind: 'RESERVE', jobId: { in: jobIds } },
      select: { jobId: true },
    });
    const released = await tx.creditLedger.findMany({
      where: { accountId, kind: 'RELEASE', jobId: { in: jobIds } },
      select: { jobId: true },
    });
    const gone = new Set(released.map((r) => r.jobId));
    return reserves.filter((r) => !gone.has(r.jobId)).length;
  }

  // ---------- credit in: purchase, plan, auto grant ----------

  /** Adds the credits of a paid payment (billing, in its transaction). One lot per payment. */
  async creditPayment(
    tx: TenantTx,
    p: {
      accountId: string;
      paymentId: string;
      credits: number;
      source: 'PURCHASE' | 'PLAN_MONTHLY';
    },
  ): Promise<void> {
    if (p.credits <= 0) return;
    const acc = await this.lock(tx, p.accountId);
    const existing = await tx.creditLot.findUnique({ where: { paymentId: p.paymentId } });
    if (existing) return;
    await this.addLot(tx, acc, {
      source: p.source,
      amount: p.credits,
      expiresAt: null,
      paymentId: p.paymentId,
    });
  }

  /** Grants of the active auto-grant rules for `trigger` (docs/07 §5.3), in the caller's tx. */
  async applyAutoGrant(tx: TenantTx, trigger: string, owner: WalletOwnerRef): Promise<number> {
    const rules = await tx.autoGrantRule.findMany({
      where: { trigger, active: true, ownerType: 'shopId' in owner ? 'SHOP' : 'USER' },
      orderBy: { id: 'asc' },
    });
    let total = 0;
    for (const rule of rules) {
      if (rule.amount <= 0) continue;
      const acc = await this.lock(tx, await this.accountFor(owner, tx));
      const expiresAt =
        rule.expiresInDays === null ? null : new Date(Date.now() + rule.expiresInDays * 86_400_000);
      await this.addLot(tx, acc, { source: 'AUTO_GRANT', amount: rule.amount, expiresAt });
      total += rule.amount;
    }
    return total;
  }

  // ---------- admin: grant, deduct, reverse, freeze, batches ----------

  /**
   * Manual grant or deduct (docs/07 §5.1). The idempotency key is unique: a repeat returns the
   * first grant. A deduct never takes more than `available` (running reservations stay covered).
   */
  async adminGrant(
    req: AdminGrantRequest,
  ): Promise<{ grantId: string; lotId: string | null; accountId: string }> {
    if (!Number.isInteger(req.amount) || req.amount <= 0) {
      throw new DomainError('VALIDATION_FAILED', { fields: ['amount'] });
    }
    if ((await this.missingOwners([req.owner])).length > 0) {
      throw new DomainError('CREDITS_OWNER_NOT_FOUND');
    }
    return this.inTx(undefined, async (tx) => {
      const accountId = await this.accountFor(req.owner, tx);
      const acc = await this.lock(tx, accountId);
      const before = { balance: acc.balance, reserved: acc.reserved };
      const prior = await tx.adminGrant.findUnique({
        where: { idempotencyKey: req.idempotencyKey },
      });
      if (prior) {
        const lot = await tx.creditLot.findUnique({ where: { grantId: prior.id } });
        return { grantId: prior.id, lotId: lot?.id ?? null, accountId: prior.accountId };
      }
      const grant = await tx.adminGrant.create({
        data: {
          accountId,
          direction: req.direction,
          amount: req.amount,
          reasonCode: req.reasonCode,
          reasonText: req.reasonText,
          recipientNote: req.recipientNote ?? null,
          expiresAt: req.expiresAt ?? null,
          batchId: req.batchId ?? null,
          idempotencyKey: req.idempotencyKey,
          actorUserId: req.actorUserId,
        },
      });
      let lotId: string | null = null;
      if (req.direction === 'GRANT') {
        lotId = await this.addLot(tx, acc, {
          source: 'ADMIN_GRANT',
          amount: req.amount,
          expiresAt: req.expiresAt ?? null,
          grantId: grant.id,
          batchId: req.batchId,
          actorUserId: req.actorUserId,
          // The wallet owner sees only the recipient note; reasonText is for admins (docs/07 §5.1).
          noteFa: req.recipientNote,
        });
      } else {
        const maxAllowed = (await this.spendable(tx, acc)) - acc.reserved;
        if (req.amount > maxAllowed) {
          throw new DomainError('CREDITS_DEDUCT_EXCEEDS', { maxAllowed });
        }
        const allocations = await this.takeFromLots(tx, acc.id, req.amount);
        await this.write(
          tx,
          acc,
          { balance: acc.balance - req.amount },
          {
            kind: 'ADMIN_DEDUCT',
            amount: req.amount,
            grantId: grant.id,
            batchId: req.batchId,
            actorUserId: req.actorUserId,
            noteFa: req.recipientNote,
            lotAllocations: allocations,
          },
        );
      }
      await this.record(
        tx,
        req.actorUserId,
        acc.id,
        req.direction === 'GRANT' ? 'CREDITS_ADMIN_GRANT' : 'CREDITS_ADMIN_DEDUCT',
        grant.id,
        {
          amount: req.amount,
          reasonCode: req.reasonCode,
          ...(req.batchId ? { batchId: req.batchId } : {}),
        },
        {
          before,
          after: { balance: acc.balance, reserved: acc.reserved },
          request: req.requestMeta,
        },
      );
      return { grantId: grant.id, lotId, accountId };
    });
  }

  /**
   * Reverses a grant: returns min(lot remaining, amount, available) (docs/07 §5.1 item 6, Q116);
   * the rest was already used and is reported as `notReturned`.
   */
  async reverseGrant(
    grantId: string,
    reasonText: string,
    actorUserId: string,
    requestMeta?: AdminRequestMeta,
  ): Promise<{ reversed: number; notReturned: number }> {
    return this.inTx(undefined, async (tx) => {
      const found = await tx.adminGrant.findUnique({ where: { id: grantId } });
      if (!found) throw new DomainError('GRANT_NOT_FOUND');
      if (found.direction !== 'GRANT') throw new DomainError('GRANT_NOT_REVERSIBLE');
      const acc = await this.lock(tx, found.accountId);
      const grant = await tx.adminGrant.findUniqueOrThrow({ where: { id: grantId } });
      if (grant.reversedAt) throw new DomainError('GRANT_ALREADY_REVERSED');
      const before = { balance: acc.balance, reserved: acc.reserved };
      const lots = await tx.$queryRaw<{ id: string; remaining: number }[]>`
        SELECT id, remaining FROM credit_lots WHERE "grantId" = ${grantId} FOR UPDATE`;
      const lot = lots[0];
      const reversed = Math.max(
        0,
        Math.min(lot?.remaining ?? 0, grant.amount, acc.balance - acc.reserved),
      );
      if (lot && reversed > 0) {
        await tx.$executeRaw`UPDATE credit_lots SET remaining = remaining - ${reversed}
          WHERE id = ${lot.id}`;
        await this.write(
          tx,
          acc,
          { balance: acc.balance - reversed },
          {
            kind: 'REVERSAL',
            amount: reversed,
            grantId,
            actorUserId,
            lotAllocations: [{ lotId: lot.id, amount: reversed }],
          },
        );
      }
      await tx.adminGrant.update({
        where: { id: grantId },
        data: { reversedAt: new Date(), reversedById: actorUserId },
      });
      const notReturned = grant.amount - reversed;
      await this.record(
        tx,
        actorUserId,
        acc.id,
        'CREDITS_GRANT_REVERSED',
        grantId,
        { reversed, notReturned, reasonText },
        {
          before,
          after: { balance: acc.balance - reversed, reserved: acc.reserved },
          request: requestMeta,
        },
      );
      return { reversed, notReturned };
    });
  }

  async freeze(
    accountId: string,
    reason: string,
    actorUserId: string,
    requestMeta?: AdminRequestMeta,
  ): Promise<WalletState> {
    await this.inTx(undefined, async (tx) => {
      const acc = await this.lock(tx, accountId);
      await tx.$executeRaw`UPDATE credit_accounts SET frozen = true, "frozenReason" = ${reason}
        WHERE id = ${accountId}`;
      await this.record(
        tx,
        actorUserId,
        accountId,
        'CREDITS_FROZEN',
        accountId,
        { reason },
        { before: { frozen: acc.frozen }, after: { frozen: true }, request: requestMeta },
      );
    });
    return this.get(accountId);
  }

  async unfreeze(
    accountId: string,
    actorUserId: string,
    requestMeta?: AdminRequestMeta,
  ): Promise<WalletState> {
    await this.inTx(undefined, async (tx) => {
      const acc = await this.lock(tx, accountId);
      await tx.$executeRaw`UPDATE credit_accounts SET frozen = false, "frozenReason" = NULL
        WHERE id = ${accountId}`;
      await this.record(
        tx,
        actorUserId,
        accountId,
        'CREDITS_UNFROZEN',
        accountId,
        {},
        { before: { frozen: acc.frozen }, after: { frozen: false }, request: requestMeta },
      );
    });
    return this.get(accountId);
  }

  /** A batch grant in DRAFT; recipients are listed explicitly (docs/07 §5.2). */
  async createBatch(req: CreateBatch): Promise<{ id: string }> {
    const bad = req.recipients.findIndex((r) => !Number.isInteger(r.amount) || r.amount <= 0);
    if (req.recipients.length === 0 || bad >= 0) {
      throw new DomainError('VALIDATION_FAILED', { fields: ['recipients'] });
    }
    const missing = new Set(
      (await this.missingOwners(req.recipients.map((r) => r.owner))).map(ownerKey),
    );
    if (missing.size > 0) {
      const invalid = req.recipients.flatMap((r, i) => (missing.has(ownerKey(r.owner)) ? [i] : []));
      throw new DomainError('VALIDATION_FAILED', { fields: ['recipients'], invalid });
    }
    const recipients = req.recipients.map((r) => ({ ...r.owner, amount: r.amount }));
    const batch = await this.prisma.client.grantBatch.create({
      data: {
        name: req.name,
        selector: {
          recipients,
          source: (req.source ?? { kind: 'LIST' }) as Prisma.InputJsonValue,
        },
        reasonCode: req.reasonCode,
        reasonText: req.reasonText,
        recipientNote: req.recipientNote ?? null,
        expiresAt: req.expiresAt ?? null,
        actorUserId: req.actorUserId,
      },
      select: { id: true },
    });
    return batch;
  }

  /** Count and total before running (docs/07 §5.2: preview before confirm). */
  async previewBatch(
    batchId: string,
  ): Promise<{ count: number; total: number; invalid: WalletOwnerRef[] }> {
    const batch = await this.prisma.client.grantBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new DomainError('BATCH_NOT_FOUND');
    if (batch.status === 'DONE' || batch.status === 'REVERSED') {
      throw new DomainError('BATCH_STATE_INVALID');
    }
    const all = batchSelectorSchema.parse(batch.selector);
    // Rows whose shop or user no longer exists are shown and skipped (docs/07 §5.2).
    const invalid = await this.missingOwners(all.map((r) => r.owner));
    const skip = new Set(invalid.map(ownerKey));
    const recipients = all.filter((r) => !skip.has(ownerKey(r.owner)));
    const count = recipients.length;
    const total = recipients.reduce((s, r) => s + r.amount, 0);
    await this.prisma.client.grantBatch.update({
      where: { id: batchId },
      data: {
        previewCount: count,
        previewTotal: total,
        ...(batch.status === 'DRAFT' ? { status: 'PREVIEWED' } : {}),
      },
    });
    return { count, total, invalid };
  }

  /**
   * Runs a previewed batch in chunks. Each recipient's grant has the idempotency key
   * `batch:<id>:<owner>`, so a run that stopped half-way can be run again without double grants.
   * `failAfter` (tests) stops after that many recipients, as a crash would.
   */
  async executeBatch(
    batchId: string,
    opts: {
      failAfter?: number;
      requestMeta?: AdminRequestMeta;
      actorUserId?: string;
      /** Called after each chunk (the background runner renews its lock). */
      onChunk?: () => Promise<void>;
    } = {},
  ): Promise<{ status: 'DONE'; doneCount: number; skipped: number }> {
    const batch = await this.prisma.client.grantBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new DomainError('BATCH_NOT_FOUND');
    if (!['PREVIEWED', 'RUNNING', 'FAILED'].includes(batch.status)) {
      throw new DomainError('BATCH_STATE_INVALID');
    }
    await this.prisma.client.grantBatch.update({
      where: { id: batchId },
      data: { status: 'RUNNING' },
    });
    const recipients = batchSelectorSchema.parse(batch.selector);
    let processed = 0;
    let skipped = 0;
    try {
      for (let i = 0; i < recipients.length; i += BATCH_CHUNK) {
        const chunk = recipients.slice(i, i + BATCH_CHUNK);
        const missing = new Set(
          (await this.missingOwners(chunk.map((r) => r.owner))).map(ownerKey),
        );
        for (const r of chunk) {
          if (missing.has(ownerKey(r.owner))) {
            skipped += 1;
            continue;
          }
          if (opts.failAfter !== undefined && processed >= opts.failAfter) {
            throw new Error('batch interrupted (failAfter)');
          }
          await this.adminGrant({
            owner: r.owner,
            direction: 'GRANT',
            amount: r.amount,
            reasonCode: batch.reasonCode,
            reasonText: batch.reasonText,
            recipientNote: batch.recipientNote ?? undefined,
            expiresAt: batch.expiresAt ?? undefined,
            idempotencyKey: `batch:${batchId}:${ownerKey(r.owner)}`,
            actorUserId: batch.actorUserId,
            batchId,
          });
          processed += 1;
        }
        await this.updateBatchCount(batchId);
        await opts.onChunk?.();
      }
    } catch (err) {
      await this.updateBatchCount(batchId, 'FAILED');
      throw err;
    }
    // The audit row is written before DONE: whoever sees DONE also sees the audit (no race).
    const doneCount = await this.updateBatchCount(batchId);
    await this.audit.record({
      actorUserId: opts.actorUserId ?? batch.actorUserId,
      shopId: null,
      action: 'CREDITS_BATCH_EXECUTED',
      targetType: 'GrantBatch',
      targetId: batchId,
      meta: {
        doneCount,
        skipped,
        ...(opts.requestMeta ? { request: auditRequest(opts.requestMeta) } : {}),
      },
    });
    await this.updateBatchCount(batchId, 'DONE');
    return { status: 'DONE', doneCount, skipped };
  }

  // ---------- scheduled: expiry and reconciliation ----------

  /**
   * Expires lots whose `expiresAt <= now` (docs/07 §3, Q115). Per wallet the amount expired is
   * min(sum of expired remaining, balance − reserved): the part that covers running
   * reservations stays on the expired lot, is used first at capture, and expires on a later run.
   * Returns the number of credits expired.
   */
  async expireLots(now: Date = new Date()): Promise<number> {
    const accounts = await this.raw('expiry scan over all wallets').creditLot.findMany({
      where: { expiresAt: { lte: now }, remaining: { gt: 0 } },
      select: { accountId: true },
      distinct: ['accountId'],
    });
    let total = 0;
    for (const { accountId } of accounts) {
      total += await this.inTx(undefined, async (tx) => {
        const acc = await this.lock(tx, accountId);
        const lots = await tx.$queryRaw<{ id: string; remaining: number }[]>`
          SELECT id, remaining FROM credit_lots
          WHERE "accountId" = ${accountId} AND "expiresAt" <= ${now} AND remaining > 0
          ORDER BY "expiresAt" ASC, "createdAt" ASC, id ASC FOR UPDATE`;
        const expired = lots.reduce((s, l) => s + l.remaining, 0);
        const amount = Math.min(expired, acc.balance - acc.reserved);
        if (amount <= 0) return 0;
        const allocations = await this.consume(tx, lots, amount);
        await this.write(
          tx,
          acc,
          { balance: acc.balance - amount },
          {
            kind: 'EXPIRE',
            amount,
            lotAllocations: allocations,
          },
        );
        return amount;
      });
    }
    if (total > 0) this.logger.log({ credits: total, wallets: accounts.length }, 'credits expired');
    return total;
  }

  /** Wallets with lots expiring in (now, now + days] (expiry notice; Q118). */
  async expiringSoon(
    now: Date,
    days: number,
  ): Promise<{ accountId: string; amount: number; expiresAt: Date }[]> {
    const until = new Date(now.getTime() + days * 86_400_000);
    const rows = await this.raw('expiry notice scan').creditLot.groupBy({
      by: ['accountId'],
      where: { expiresAt: { gt: now, lte: until }, remaining: { gt: 0 } },
      _sum: { remaining: true },
      _min: { expiresAt: true },
    });
    return rows.flatMap((r) =>
      r._min.expiresAt
        ? [{ accountId: r.accountId, amount: r._sum.remaining ?? 0, expiresAt: r._min.expiresAt }]
        : [],
    );
  }

  /**
   * Compares each wallet with its ledger and lots (docs/07 §1.5): ledger sum = balance and
   * reserved, lot remaining sum = balance. Returns the wallets that differ (empty when sound).
   */
  async reconcile(): Promise<Mismatch[]> {
    const inKinds = Prisma.join(IN_KINDS);
    const outKinds = Prisma.join(OUT_KINDS);
    return this.raw('reconciliation over all wallets').$queryRaw<Mismatch[]>`
      SELECT a.id AS "accountId", a.balance, a.reserved,
             COALESCE(l.bal, 0)::int AS "ledgerBalance",
             COALESCE(l.res, 0)::int AS "ledgerReserved",
             COALESCE(t.rem, 0)::int AS lots
      FROM credit_accounts a
      LEFT JOIN (
        SELECT "accountId",
          SUM(CASE WHEN kind::text IN (${inKinds}) THEN amount
                   WHEN kind::text IN (${outKinds}) OR kind = 'CAPTURE' THEN -amount
                   ELSE 0 END) AS bal,
          SUM(CASE WHEN kind = 'RESERVE' THEN amount
                   WHEN kind IN ('RELEASE', 'CAPTURE') THEN -amount
                   ELSE 0 END) AS res
        FROM credit_ledger GROUP BY "accountId"
      ) l ON l."accountId" = a.id
      LEFT JOIN (
        SELECT "accountId", SUM(remaining) AS rem FROM credit_lots GROUP BY "accountId"
      ) t ON t."accountId" = a.id
      WHERE a.balance <> COALESCE(l.bal, 0) OR a.reserved <> COALESCE(l.res, 0)
         OR a.balance <> COALESCE(t.rem, 0) OR a.reserved > a.balance OR a.reserved < 0`;
  }

  // ---------- reads for the panel ----------

  /** Balance, lots and usage by job type and day (docs/07 §4). */
  async summary(accountId: string, days = 30) {
    const wallet = await this.get(accountId);
    const db = this.raw('wallet summary');
    const lots = await db.creditLot.findMany({
      where: {
        accountId,
        remaining: { gt: 0 },
        ...(this.simulated
          ? {}
          : {
              id: {
                in: (
                  await db.$queryRaw<
                    { id: string }[]
                  >`SELECT l.id FROM credit_lots l WHERE l."accountId"=${accountId} AND l.remaining>0 ${this.eligibleLot()}`
                ).map((r) => r.id),
              },
            }),
      },
      orderBy: [{ expiresAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      select: {
        id: true,
        source: true,
        amount: true,
        remaining: true,
        expiresAt: true,
        createdAt: true,
      },
    });
    const since = new Date(Date.now() - days * 86_400_000);
    const captures = await db.creditLedger.findMany({
      where: { accountId, kind: 'CAPTURE', createdAt: { gte: since } },
      select: { jobId: true, amount: true, createdAt: true },
    });
    const types = await this.jobTypes(captures.flatMap((c) => (c.jobId ? [c.jobId] : [])));
    const byType = new Map<string, number>();
    const byDay = new Map<string, number>();
    for (const c of captures) {
      const type = (c.jobId ? types.get(c.jobId) : undefined) ?? 'OTHER';
      byType.set(type, (byType.get(type) ?? 0) + c.amount);
      const day = c.createdAt.toISOString().slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + c.amount);
    }
    const nextExpiry = lots.find((l) => l.expiresAt !== null) ?? null;
    return {
      accountId: wallet.id,
      ownerType: wallet.ownerType,
      balance: wallet.balance,
      reserved: wallet.reserved,
      available: wallet.balance - wallet.reserved,
      frozen: wallet.frozen,
      lowBalanceAt: wallet.lowBalanceAt,
      nextExpiry: nextExpiry?.expiresAt
        ? { amount: nextExpiry.remaining, expiresAt: nextExpiry.expiresAt.toISOString() }
        : null,
      lots: lots.map((l) => ({
        ...l,
        expiresAt: l.expiresAt?.toISOString() ?? null,
        createdAt: l.createdAt.toISOString(),
      })),
      usageByType: [...byType].map(([type, credits]) => ({ type, credits })),
      usageByDay: [...byDay]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, credits]) => ({ day, credits })),
    };
  }

  /** Ledger rows, newest first, cursor = last row id of the previous page. */
  async ledger(
    accountId: string,
    opts: {
      cursor?: string | undefined;
      limit?: number;
      kinds?: LedgerKindName[] | undefined;
    } = {},
  ) {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
    const rows = await this.raw('wallet ledger page').creditLedger.findMany({
      where: { accountId, ...(opts.kinds?.length ? { kind: { in: opts.kinds } } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        kind: true,
        amount: true,
        jobId: true,
        paymentId: true,
        grantId: true,
        balanceAfter: true,
        reservedAfter: true,
        noteFa: true,
        createdAt: true,
      },
    });
    const page = rows.slice(0, limit);
    return {
      items: page.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      nextCursor: rows.length > limit ? (page[page.length - 1]?.id ?? null) : null,
    };
  }

  // ---------- internals ----------

  private raw(reason: string) {
    return this.prisma.unscoped(`credits: ${reason} (wallet tables have no RLS, Q127)`);
  }

  private inTx<T>(tx: TenantTx | undefined, fn: (tx: TenantTx) => Promise<T>): Promise<T> {
    return tx ? fn(tx) : this.prisma.client.$transaction(fn);
  }

  private first<T>(rows: T[]): T {
    const row = rows[0];
    if (!row) throw new DomainError('CREDITS_ACCOUNT_NOT_FOUND');
    return row;
  }

  private async spendable(tx: TenantTx, acc: LockedAccount) {
    if (this.simulated) return acc.balance;
    const [row] = await tx.$queryRaw<
      { balance: number }[]
    >`SELECT ${this.usableBalance()} FROM credit_accounts a WHERE a.id=${acc.id}`;
    return row?.balance ?? 0;
  }

  private async lock(tx: TenantTx, accountId: string): Promise<LockedAccount> {
    const rows = await tx.$queryRaw<LockedAccount[]>`
      SELECT id, balance, reserved, frozen FROM credit_accounts WHERE id = ${accountId} FOR UPDATE`;
    return this.first(rows);
  }

  private async settle(jobId: string, kind: 'CAPTURE' | 'RELEASE', tx?: TenantTx): Promise<void> {
    await this.inTx(tx, async (db) => {
      const reserve = await db.creditLedger.findFirst({
        where: { jobId, kind: 'RESERVE' },
        select: { accountId: true, amount: true },
      });
      if (!reserve) return;
      const acc = await this.lock(db, reserve.accountId);
      const done = await db.creditLedger.findFirst({
        where: { jobId, kind: { in: ['CAPTURE', 'RELEASE'] } },
        select: { id: true },
      });
      if (done) return;
      if (kind === 'RELEASE') {
        await this.write(
          db,
          acc,
          { reserved: acc.reserved - reserve.amount },
          {
            kind,
            amount: reserve.amount,
            jobId,
          },
        );
        return;
      }
      const allocations = await this.takeFromLots(db, acc.id, reserve.amount);
      await this.write(
        db,
        acc,
        { balance: acc.balance - reserve.amount, reserved: acc.reserved - reserve.amount },
        { kind, amount: reserve.amount, jobId, lotAllocations: allocations },
      );
    });
  }

  /** Takes `amount` from the wallet's lots, soonest expiry first, no-expiry last (docs/07 §3). */
  private async takeFromLots(
    tx: TenantTx,
    accountId: string,
    amount: number,
  ): Promise<LotAllocation[]> {
    const lots = await tx.$queryRaw<{ id: string; remaining: number }[]>`
      SELECT id, remaining FROM credit_lots l WHERE "accountId" = ${accountId} AND remaining > 0 ${this.eligibleLot()}
      ORDER BY "expiresAt" ASC NULLS LAST, "createdAt" ASC, id ASC FOR UPDATE`;
    return this.consume(tx, lots, amount);
  }

  private async consume(
    tx: TenantTx,
    lots: { id: string; remaining: number }[],
    amount: number,
  ): Promise<LotAllocation[]> {
    const allocations: LotAllocation[] = [];
    let left = amount;
    for (const lot of lots) {
      if (left <= 0) break;
      const take = Math.min(lot.remaining, left);
      if (take <= 0) continue;
      await tx.$executeRaw`UPDATE credit_lots SET remaining = remaining - ${take} WHERE id = ${lot.id}`;
      allocations.push({ lotId: lot.id, amount: take });
      left -= take;
    }
    if (left > 0) {
      // balance = sum of lots is an invariant; reaching this means the wallet is inconsistent.
      throw new Error(`credit lots short by ${left}`);
    }
    return allocations;
  }

  private async addLot(
    tx: TenantTx,
    acc: LockedAccount,
    lot: {
      source: LotSourceName;
      amount: number;
      expiresAt: Date | null;
      grantId?: string | undefined;
      paymentId?: string | undefined;
      jobId?: string | undefined;
      batchId?: string | undefined;
      actorUserId?: string | undefined;
      noteFa?: string | undefined;
    },
  ): Promise<string> {
    const created = await tx.creditLot.create({
      data: {
        accountId: acc.id,
        source: lot.source,
        amount: lot.amount,
        remaining: lot.amount,
        expiresAt: lot.expiresAt,
        grantId: lot.grantId ?? null,
        paymentId: lot.paymentId ?? null,
      },
      select: { id: true },
    });
    await this.write(
      tx,
      acc,
      { balance: acc.balance + lot.amount },
      {
        kind: lot.source,
        amount: lot.amount,
        jobId: lot.jobId,
        grantId: lot.grantId,
        paymentId: lot.paymentId,
        batchId: lot.batchId,
        actorUserId: lot.actorUserId,
        noteFa: lot.noteFa,
        lotAllocations: [{ lotId: created.id, amount: lot.amount }],
      },
    );
    return created.id;
  }

  /** Stores the new totals and appends the ledger row (the only two writes of a change). */
  private async write(
    tx: TenantTx,
    acc: LockedAccount,
    next: { balance?: number; reserved?: number },
    row: {
      kind: Prisma.CreditLedgerCreateManyInput['kind'];
      amount: number;
      jobId?: string | undefined;
      paymentId?: string | undefined;
      grantId?: string | undefined;
      batchId?: string | undefined;
      actorUserId?: string | undefined;
      noteFa?: string | undefined;
      lotAllocations?: LotAllocation[];
    },
  ): Promise<void> {
    const balance = next.balance ?? acc.balance;
    const reserved = next.reserved ?? acc.reserved;
    await tx.$executeRaw`UPDATE credit_accounts SET balance = ${balance}, reserved = ${reserved}
      WHERE id = ${acc.id}`;
    await tx.creditLedger.create({
      data: {
        accountId: acc.id,
        kind: row.kind,
        amount: row.amount,
        lotAllocations: row.lotAllocations
          ? (row.lotAllocations as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull,
        jobId: row.jobId ?? null,
        paymentId: row.paymentId ?? null,
        grantId: row.grantId ?? null,
        batchId: row.batchId ?? null,
        balanceAfter: balance,
        reservedAfter: reserved,
        noteFa: row.noteFa ?? null,
        actorUserId: row.actorUserId ?? null,
      },
    });
    acc.balance = balance;
    acc.reserved = reserved;
  }

  private async record(
    tx: TenantTx,
    actorUserId: string,
    accountId: string,
    action: AuditAction,
    targetId: string,
    meta: Record<string, string | number>,
    change?: {
      before: Record<string, number | boolean>;
      after: Record<string, number | boolean>;
      request?: AdminRequestMeta | undefined;
    },
  ): Promise<void> {
    const owner = await tx.$queryRaw<{ shopId: string | null }[]>`
      SELECT "shopId" FROM credit_accounts WHERE id = ${accountId}`;
    await this.audit.record(
      {
        actorUserId,
        shopId: owner[0]?.shopId ?? null,
        action,
        targetType:
          action.startsWith('CREDITS_GRANT') || action.includes('ADMIN')
            ? 'AdminGrant'
            : 'CreditAccount',
        targetId,
        meta: {
          accountId,
          ...meta,
          ...(change
            ? {
                before: change.before,
                after: change.after,
                ...(change.request ? { request: auditRequest(change.request) } : {}),
              }
            : {}),
        },
      },
      tx,
    );
  }

  private async updateBatchCount(batchId: string, status?: 'DONE' | 'FAILED'): Promise<number> {
    const doneCount = await this.prisma.client.adminGrant.count({ where: { batchId } });
    await this.prisma.client.grantBatch.update({
      where: { id: batchId },
      data: { doneCount, ...(status ? { status } : {}) },
    });
    return doneCount;
  }
}
