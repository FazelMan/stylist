import { createHash, randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  AI_PROVIDERS,
  maskKey,
  type AiAccount,
  type AiAccountAdd,
  type AiAccountsDashboard,
  type AiAccountUpdate,
  type AiProvider,
  type AiProviderPolicy,
  type AiProviderView,
} from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../prisma.service';
import { REDIS, type RedisLike } from '../redis.service';
import { SECRET_STORE, type SecretStore } from '../secret-store';
import { getJson, healthOf, probeAccount, type Fetcher } from './provider-probe';

/**
 * ADR 0075: the provider accounts of the Model Router. Keys live in Vault (`ai-accounts/<id>`);
 * the table holds the masked key, the last probe and the cooldowns. The worker asks for a key
 * per call through the local socket (AiKeySocket) and reports definite refusals back.
 */

export const CHECK_INTERVAL_MINUTES = 10;
const MAX_ACCOUNTS_PER_PROVIDER = 32;
const KEY_CACHE_MS = 5 * 60_000;
const COOLDOWN_MS = 10 * 60_000;
const RATE_COOLDOWN_MS = 60_000;
const MAX_PAUSE_MS = 30 * 86_400_000;
const SWEEP_LOCK = 'ai-accounts:sweep';
const SWEEP_AT = 'ai-accounts:last-sweep';
const RR_KEY = (p: string) => `ai-accounts:rr:${p}`;
/** The env key the router used before ADR 0075; still the fallback while a provider has no rows. */
const ENV_KEY: Record<AiProvider, string> = {
  apinex: 'APINEX_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
};
const DEFAULT_LOW_MICRO_USD = 2_000_000n;

export type SelectTier = 'free' | 'paid';
export type SelectRequest = {
  provider: AiProvider;
  /** Worst-case price of the call in US cents (paid tier); 0 for free models. */
  cents: number;
  tier: SelectTier;
  exclude?: readonly string[];
};
/** `none` = the provider has no account rows: the caller uses its env key. */
export type SelectResult = { id: string; key: string } | 'none' | 'exhausted';
/**
 * What the worker saw: ok; payment (402 or a credit 429); auth (401/403); rate (plain RPM 429);
 * free_quota (the daily limit of free/ models).
 */
export type ReportOutcome = 'ok' | 'payment' | 'auth' | 'rate' | 'free_quota';

type Row = Prisma.AiAccountGetPayload<object>;

export const fingerprintOf = (key: string): string =>
  createHash('sha256').update(key).digest('hex').slice(0, 24);

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const num = (v: bigint | null): number | null => (v === null ? null : Number(v));
const nextUtcMidnight = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));

@Injectable()
export class AiAccountsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('AiAccounts');
  private readonly keys = new Map<string, { key: string; at: number }>();
  private timer?: NodeJS.Timeout;
  /** Tests never reach a provider: they see `offline` unless they install a fake. */
  fetcher: Fetcher;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(SECRET_STORE) private readonly secrets: SecretStore,
  ) {
    this.fetcher =
      env.NODE_ENV === 'test' ? () => Promise.resolve({ status: 0, error: 'test' }) : getJson;
  }

  private get db() {
    return this.prisma.unscoped('ADR 0075 platform AI accounts (not tenant data)');
  }

  onApplicationBootstrap(): void {
    if (!this.env.OPS_SCHEDULER || this.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      void this.sweep();
    }, CHECK_INTERVAL_MINUTES * 60_000);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** The periodic balance check: one API instance at a time (Redis NX lock). */
  async sweep(): Promise<number> {
    const got = await this.redis.set(SWEEP_LOCK, '1', 'EX', CHECK_INTERVAL_MINUTES * 60 - 30, 'NX');
    if (got === null) return 0;
    try {
      return await this.checkAll();
    } catch (err) {
      this.logger.warn({ err: (err as Error).name }, 'ai accounts sweep failed');
      return 0;
    }
  }

  // ---- console ----------------------------------------------------------------------------

  async dashboard(now = new Date()): Promise<AiAccountsDashboard> {
    const [rows, policies, lastSweep, usage] = await Promise.all([
      this.db.aiAccount.findMany({ orderBy: [{ provider: 'asc' }, { priority: 'asc' }] }),
      this.db.aiProviderPolicy.findMany(),
      this.redis.get(SWEEP_AT),
      this.usage(now),
    ]);
    const names = await this.userNames(rows);
    const providers: AiProviderView[] = (Object.keys(AI_PROVIDERS) as AiProvider[]).map((p) => {
      const policy = policies.find((x) => x.provider === p);
      const accounts = rows.filter((r) => r.provider === p).map((r) => this.view(r, names, usage));
      const live = accounts.filter((a) => this.selectable(a, now));
      const balances = accounts.filter((a) => a.enabled && a.balanceMicroUsd !== null);
      const rpms = accounts.filter((a) => a.enabled && a.rpm !== null);
      return {
        provider: p,
        title: AI_PROVIDERS[p].title,
        description: AI_PROVIDERS[p].description,
        strategy: policy?.strategy ?? 'PRIORITY',
        lowBalanceMicroUsd: Number(policy?.lowBalanceMicroUsd ?? DEFAULT_LOW_MICRO_USD),
        envFallback: accounts.length === 0 && Boolean(process.env[ENV_KEY[p]]?.trim()),
        accounts,
        ready: live.length,
        totalBalanceMicroUsd: balances.length
          ? balances.reduce((s, a) => s + (a.balanceMicroUsd ?? 0) - (a.reservedMicroUsd ?? 0), 0)
          : null,
        totalRpm: rpms.length ? rpms.reduce((s, a) => s + (a.rpm ?? 0), 0) : null,
      };
    });
    return {
      vault: this.secrets.available ? 'ok' : 'unavailable',
      checkIntervalMinutes: CHECK_INTERVAL_MINUTES,
      lastSweepAt: lastSweep,
      providers,
    };
  }

  /** Probes the key first (a free GET): a refused key is never stored. */
  async add(input: AiAccountAdd, actorId: string): Promise<AiAccount> {
    this.requireVault();
    const fingerprint = fingerprintOf(input.key);
    const existing = await this.db.aiAccount.findMany({
      where: { provider: input.provider },
      select: { fingerprint: true, priority: true },
    });
    if (existing.some((r) => r.fingerprint === fingerprint)) {
      throw new DomainError('AI_ACCOUNT_DUPLICATE');
    }
    if (existing.length >= MAX_ACCOUNTS_PER_PROVIDER) throw new DomainError('AI_ACCOUNT_LIMIT');
    const probe = await probeAccount(input.provider, input.key, this.fetcher);
    if (probe.kind === 'invalid') throw new DomainError('AI_ACCOUNT_KEY_INVALID');
    const id = randomUUID();
    const priority = existing.reduce((m, r) => Math.max(m, r.priority), 0) + 1;
    await this.db.aiAccount.create({
      data: {
        id,
        provider: input.provider,
        name: input.name,
        priority,
        fingerprint,
        maskedKey: maskKey(input.key),
        createdById: actorId,
        updatedById: actorId,
      },
    });
    try {
      await this.secrets.write(`ai-accounts/${id}`, { key: input.key });
    } catch (err) {
      await this.db.aiAccount.delete({ where: { id } });
      throw err;
    }
    this.keys.set(id, { key: input.key, at: Date.now() });
    await this.saveProbe(id, input.provider, probe);
    return this.one(id);
  }

  async update(id: string, input: AiAccountUpdate, actorId: string): Promise<AiAccount> {
    const row = await this.row(id);
    if (input.enabled === false && row.enabled) await this.guardLastActive(row);
    let pausedUntil: Date | null | undefined;
    if (input.pausedUntil !== undefined) {
      pausedUntil = input.pausedUntil === null ? null : new Date(input.pausedUntil);
      if (pausedUntil && pausedUntil.getTime() - Date.now() > MAX_PAUSE_MS) {
        pausedUntil = new Date(Date.now() + MAX_PAUSE_MS);
      }
    }
    await this.db.aiAccount.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(pausedUntil !== undefined ? { pausedUntil } : {}),
        ...(input.pauseReason !== undefined || pausedUntil === null
          ? { pauseReason: pausedUntil === null ? null : (input.pauseReason ?? null) }
          : {}),
        updatedById: actorId,
      },
    });
    return this.one(id);
  }

  /** New key for the same account (same provider); the old one is overwritten in Vault. */
  async rotateKey(id: string, key: string, actorId: string): Promise<AiAccount> {
    this.requireVault();
    const row = await this.row(id);
    const provider = this.provider(row.provider);
    const fingerprint = fingerprintOf(key);
    const clash = await this.db.aiAccount.findFirst({
      where: { provider, fingerprint, NOT: { id } },
      select: { id: true },
    });
    if (clash) throw new DomainError('AI_ACCOUNT_DUPLICATE');
    const probe = await probeAccount(provider, key, this.fetcher);
    if (probe.kind === 'invalid') throw new DomainError('AI_ACCOUNT_KEY_INVALID');
    await this.secrets.write(`ai-accounts/${id}`, { key });
    this.keys.set(id, { key, at: Date.now() });
    await this.db.aiAccount.update({
      where: { id },
      data: {
        fingerprint,
        maskedKey: maskKey(key),
        cooldownUntil: null,
        cooldownReason: null,
        freeCooldownUntil: null,
        updatedById: actorId,
      },
    });
    await this.saveProbe(id, provider, probe);
    return this.one(id);
  }

  async remove(id: string): Promise<void> {
    const row = await this.row(id);
    if (row.enabled) await this.guardLastActive(row);
    await this.db.aiAccount.delete({ where: { id } });
    this.keys.delete(id);
    try {
      await this.secrets.remove(`ai-accounts/${id}`);
    } catch {
      // The row is gone, so the key is unreachable; a later cleanup can drop the Vault entry.
      this.logger.warn({ accountId: id }, 'vault entry of a removed account left behind');
    }
  }

  async check(id: string): Promise<AiAccount> {
    const row = await this.row(id);
    await this.probeRow(row);
    return this.one(id);
  }

  async checkAll(): Promise<number> {
    const rows = await this.db.aiAccount.findMany({ where: { enabled: true } });
    for (const row of rows) await this.probeRow(row);
    await this.redis.set(SWEEP_AT, new Date().toISOString(), 'EX', 7 * 86_400);
    return rows.length;
  }

  /** The full order of one provider (every id exactly once). */
  async reorder(provider: AiProvider, ids: readonly string[], actorId: string): Promise<void> {
    const rows = await this.db.aiAccount.findMany({ where: { provider }, select: { id: true } });
    const known = new Set(rows.map((r) => r.id));
    if (
      ids.length !== known.size ||
      new Set(ids).size !== ids.length ||
      ids.some((i) => !known.has(i))
    ) {
      throw new DomainError('AI_ACCOUNT_NOT_FOUND');
    }
    await this.db.$transaction(
      ids.map((id, i) =>
        this.db.aiAccount.update({
          where: { id },
          data: { priority: i + 1, updatedById: actorId },
        }),
      ),
    );
  }

  async setPolicy(
    provider: AiProvider,
    policy: AiProviderPolicy,
    actorId: string,
  ): Promise<AiProviderPolicy> {
    const data = {
      strategy: policy.strategy,
      lowBalanceMicroUsd: BigInt(policy.lowBalanceMicroUsd),
      updatedById: actorId,
    };
    await this.db.aiProviderPolicy.upsert({
      where: { provider },
      create: { provider, ...data },
      update: data,
    });
    return policy;
  }

  // ---- router -----------------------------------------------------------------------------

  /**
   * The account for one call. Usable accounts first (priority order, or rotated for
   * ROUND_ROBIN); benched ones (cooldown, short balance, empty) follow so a stale probe never
   * blocks the pool; disabled, paused, invalid and excluded accounts never.
   */
  async select(req: SelectRequest, now = new Date()): Promise<SelectResult> {
    const rows = await this.db.aiAccount.findMany({
      where: { provider: req.provider },
      orderBy: { priority: 'asc' },
    });
    if (rows.length === 0) return 'none';
    const exclude = new Set(req.exclude ?? []);
    const need = BigInt(Math.max(0, Math.floor(req.cents))) * 10_000n;
    const candidates = rows.filter(
      (r) =>
        r.enabled &&
        !exclude.has(r.id) &&
        r.health !== 'invalid' &&
        !(r.pausedUntil && r.pausedUntil > now),
    );
    const ready: Row[] = [];
    const benched: Row[] = [];
    for (const r of candidates) (this.ready(r, req, need, now) ? ready : benched).push(r);
    if (ready.length > 1) {
      const policy = await this.db.aiProviderPolicy.findUnique({
        where: { provider: req.provider },
      });
      if (policy?.strategy === 'ROUND_ROBIN') {
        const turn = await this.redis.incr(RR_KEY(req.provider));
        const shift = turn % ready.length;
        ready.push(...ready.splice(0, shift));
      }
    }
    for (const r of [...ready, ...benched]) {
      const key = await this.key(r.id);
      if (key) return { id: r.id, key };
    }
    return 'exhausted';
  }

  /** The worker's verdict on a call made with an account (never a body, never the key). */
  async report(accountId: string, outcome: ReportOutcome, now = new Date()): Promise<void> {
    const row = await this.db.aiAccount.findUnique({ where: { id: accountId } });
    if (!row) return;
    const later = (ms: number) => new Date(now.getTime() + ms);
    const data: Prisma.AiAccountUpdateInput =
      outcome === 'ok'
        ? { lastOkAt: now }
        : outcome === 'free_quota'
          ? { lastFailAt: now, freeCooldownUntil: nextUtcMidnight(now) }
          : {
              lastFailAt: now,
              cooldownUntil: later(outcome === 'rate' ? RATE_COOLDOWN_MS : COOLDOWN_MS),
              cooldownReason: outcome,
            };
    await this.db.aiAccount.update({ where: { id: accountId }, data });
    // A refusal may mean the money or the key changed: probe again (free) in the background.
    if (outcome === 'payment' || outcome === 'auth') {
      void this.probeRow(row).catch(() => undefined);
    }
  }

  // ---- internals --------------------------------------------------------------------------

  private ready(r: Row, req: SelectRequest, need: bigint, now: Date): boolean {
    if (r.cooldownUntil && r.cooldownUntil > now) return false;
    if (req.tier === 'free') {
      if (r.freeCooldownUntil && r.freeCooldownUntil > now) return false;
      return r.freeUsable !== false;
    }
    if (r.paidUsable === false || r.health === 'empty') return false;
    if (r.balanceMicroUsd === null) return true;
    return r.balanceMicroUsd - (r.reservedMicroUsd ?? 0n) >= need;
  }

  private selectable(a: AiAccount, now: Date): boolean {
    if (!a.enabled || a.health === 'invalid' || a.health === 'empty') return false;
    if (a.pausedUntil && new Date(a.pausedUntil) > now) return false;
    return !(a.cooldownUntil && new Date(a.cooldownUntil) > now);
  }

  private async key(id: string): Promise<string | null> {
    const cached = this.keys.get(id);
    if (cached && Date.now() - cached.at < KEY_CACHE_MS) return cached.key;
    const value = await this.secrets.read(`ai-accounts/${id}`);
    const key = value?.key ?? null;
    if (key) this.keys.set(id, { key, at: Date.now() });
    else this.keys.delete(id);
    return key;
  }

  private async probeRow(row: Row): Promise<void> {
    const provider = this.provider(row.provider);
    const key = await this.key(row.id);
    if (!key) {
      await this.db.aiAccount.update({
        where: { id: row.id },
        data: { health: 'error', healthMessage: 'KEY_MISSING', checkedAt: new Date() },
      });
      return;
    }
    await this.saveProbe(row.id, provider, await probeAccount(provider, key, this.fetcher));
  }

  private async saveProbe(
    id: string,
    provider: AiProvider,
    probe: Awaited<ReturnType<typeof probeAccount>>,
  ): Promise<void> {
    const now = new Date();
    if (probe.kind === 'invalid') {
      await this.db.aiAccount.update({
        where: { id },
        data: { health: 'invalid', healthMessage: 'KEY_REFUSED', checkedAt: now, lastFailAt: now },
      });
      return;
    }
    if (probe.kind === 'error') {
      await this.db.aiAccount.update({
        where: { id },
        data: { health: 'error', healthMessage: probe.message, checkedAt: now },
      });
      return;
    }
    const policy = await this.db.aiProviderPolicy.findUnique({ where: { provider } });
    const h = healthOf(probe, policy?.lowBalanceMicroUsd ?? DEFAULT_LOW_MICRO_USD, now);
    await this.db.aiAccount.update({
      where: { id },
      data: {
        balanceMicroUsd: probe.balanceMicroUsd,
        reservedMicroUsd: probe.reservedMicroUsd,
        spentMicroUsd: probe.spentMicroUsd,
        rpm: probe.rpm,
        plan: probe.plan,
        planExpiresAt: probe.planExpiresAt,
        quotaLimit: probe.quotaLimit,
        quotaRemaining: probe.quotaRemaining,
        quotaResetsAt: probe.quotaResetsAt,
        freeUsable: probe.freeUsable,
        health: h.health,
        healthMessage: h.message,
        paidUsable: h.paidUsable,
        checkedAt: now,
        lastOkAt: now,
      },
    });
  }

  private async guardLastActive(row: Row): Promise<void> {
    const provider = this.provider(row.provider);
    if (process.env[ENV_KEY[provider]]?.trim()) return;
    const others = await this.db.aiAccount.count({
      where: { provider, enabled: true, NOT: { id: row.id } },
    });
    if (others === 0) throw new DomainError('AI_ACCOUNT_LAST_ACTIVE');
  }

  private requireVault(): void {
    if (!this.secrets.available) throw new DomainError('VAULT_UNAVAILABLE');
  }

  private provider(p: string): AiProvider {
    if (!(p in AI_PROVIDERS)) throw new DomainError('AI_PROVIDER_UNKNOWN');
    return p as AiProvider;
  }

  private async row(id: string): Promise<Row> {
    const row = await this.db.aiAccount.findUnique({ where: { id } });
    if (!row) throw new DomainError('AI_ACCOUNT_NOT_FOUND');
    return row;
  }

  private async one(id: string): Promise<AiAccount> {
    const row = await this.row(id);
    const [names, usage] = await Promise.all([this.userNames([row]), this.usage(new Date(), id)]);
    return this.view(row, names, usage);
  }

  private async userNames(rows: Row[]): Promise<Map<string, string | null>> {
    const ids = [
      ...new Set(rows.flatMap((r) => [r.createdById, r.updatedById]).filter((x) => x !== null)),
    ];
    if (!ids.length) return new Map();
    const users = await this.db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(users.map((u) => [u.id, u.name]));
  }

  /** Calls per account from generation_traces: ok = the provider answered (providerMs set). */
  private async usage(
    now: Date,
    accountId?: string,
  ): Promise<Map<string, { d1: Usage; d7: Usage }>> {
    const since7 = new Date(now.getTime() - 7 * 86_400_000);
    const since1 = new Date(now.getTime() - 86_400_000);
    const rows = await this.db.$queryRaw<
      { accountId: string; calls1: bigint; ok1: bigint; calls7: bigint; ok7: bigint }[]
    >`SELECT "accountId",
        count(*) FILTER (WHERE "createdAt" >= ${since1}) AS calls1,
        count(*) FILTER (WHERE "createdAt" >= ${since1} AND "providerMs" IS NOT NULL) AS ok1,
        count(*) AS calls7,
        count(*) FILTER (WHERE "providerMs" IS NOT NULL) AS ok7
      FROM generation_traces
      WHERE "accountId" IS NOT NULL AND "createdAt" >= ${since7}
        AND (${accountId ?? null}::text IS NULL OR "accountId" = ${accountId ?? null})
      GROUP BY "accountId"`;
    const u = (calls: bigint, ok: bigint): Usage => ({
      calls: Number(calls),
      ok: Number(ok),
      failed: Number(calls - ok),
    });
    return new Map(
      rows.map((r) => [r.accountId, { d1: u(r.calls1, r.ok1), d7: u(r.calls7, r.ok7) }]),
    );
  }

  private view(
    r: Row,
    names: Map<string, string | null>,
    usage: Map<string, { d1: Usage; d7: Usage }>,
  ): AiAccount {
    const zero = { calls: 0, ok: 0, failed: 0 };
    const u = usage.get(r.id);
    return {
      id: r.id,
      provider: this.provider(r.provider),
      name: r.name,
      priority: r.priority,
      enabled: r.enabled,
      pausedUntil: iso(r.pausedUntil),
      pauseReason: r.pauseReason,
      maskedKey: r.maskedKey,
      health: r.health as AiAccount['health'],
      healthMessage: r.healthMessage,
      freeUsable: r.freeUsable,
      paidUsable: r.paidUsable,
      balanceMicroUsd: num(r.balanceMicroUsd),
      reservedMicroUsd: num(r.reservedMicroUsd),
      spentMicroUsd: num(r.spentMicroUsd),
      rpm: r.rpm,
      plan: r.plan,
      planExpiresAt: iso(r.planExpiresAt),
      quotaLimit: num(r.quotaLimit),
      quotaRemaining: num(r.quotaRemaining),
      quotaResetsAt: iso(r.quotaResetsAt),
      checkedAt: iso(r.checkedAt),
      lastOkAt: iso(r.lastOkAt),
      lastFailAt: iso(r.lastFailAt),
      cooldownUntil: iso(r.cooldownUntil),
      cooldownReason: r.cooldownReason,
      freeCooldownUntil: iso(r.freeCooldownUntil),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      createdBy: r.createdById ? (names.get(r.createdById) ?? null) : null,
      updatedBy: r.updatedById ? (names.get(r.updatedById) ?? null) : null,
      usage24h: u?.d1 ?? zero,
      usage7d: u?.d7 ?? zero,
    };
  }
}

type Usage = { calls: number; ok: number; failed: number };
