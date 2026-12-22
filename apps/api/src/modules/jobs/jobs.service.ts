import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { context, propagation, trace } from '@opentelemetry/api';
import {
  AI_JOB_TYPES,
  type AiJobType,
  type AiStatus,
  FINAL_JOB_STATUSES,
  type JobStatus,
  type JobView,
  type ShopRoleName,
  aiJobInputSchema,
  aiJobTypeSchema,
  enrichInputSchema,
  identityPackJobInputSchema,
  modelCreateJobInputSchema,
  photoshootShotInputSchema,
  mediaProcessInputSchema,
  PLATFORM_SHOP_ID,
  type StylistParseInput,
  stylistParseInputSchema,
} from '@stylist/contracts';
import { fa, errorMessage } from '@stylist/i18n';
import type { Prisma } from '@stylist/db';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { CreditsService } from '../credits';

/** Defaults of `credits.costs` and `jobs.maxAttempts` (docs/03 §7, docs/01 §4). */
const DEFAULT_COSTS: Record<AiJobType, number> = {
  STUDIO_DRESS: 7,
  STUDIO_MODEL_CREATE: 6,
  STUDIO_PRODUCT_SHOT: 4,
  CONSUMER_TRYON: 4,
  ENRICH_ATTRIBUTES: 0,
  PHOTOSHOOT_SHOT: 10,
  IDENTITY_PACK_CREATE: 20,
  // M2.5 (ADR 0024) [پیکربندی]
  STUDIO_GARMENT_EXTRACT: 5,
  STUDIO_RESTYLE: 6,
  STUDIO_RACK: 6,
};
const costsSchema = z.record(z.string(), z.number().int().min(0));
/** M1.9 (Q219): a try-on result not received within a day is released, not charged. */
export const TRYON_DELIVERY_MS = 24 * 60 * 60 * 1000;
const payerSchema = z.enum(['SHOP', 'USER', 'SHOP_THEN_USER']);
type Payer = z.output<typeof payerSchema>;
const payerByShopSchema = z.record(z.string(), payerSchema);
const quotaSchema = z.number().int().min(0).max(1000);
const TEHRAN_OFFSET_MS = 3.5 * 3600 * 1000; // Iran has no DST since 2022 (Decision Q124)

/** Start of the current day in Tehran, as a UTC instant. */
export function tehranDayStart(now: Date = new Date()): Date {
  const local = new Date(now.getTime() + TEHRAN_OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - TEHRAN_OFFSET_MS);
}
const maxAttemptsSchema = z.number().int().min(1).max(10);

/** `job.qc` as the worker writes it; only what the API reads. */
const qcSchema = z
  .object({
    checks: z
      .array(
        z.object({
          check: z.string(),
          verdict: z.enum(['PASS', 'BORDERLINE', 'FAIL', 'SKIPPED']),
        }),
      )
      .catch([]),
    outputs: z
      .array(
        z.object({
          key: z.string().min(1),
          width: z.number().int().positive(),
          height: z.number().int().positive(),
          bytes: z.number().int().positive(),
          sha256: z.string().regex(/^[0-9a-f]{64}$/),
          contentType: z.string(),
        }),
      )
      .catch([]),
  })
  .partial();
export type JobOutput = NonNullable<z.output<typeof qcSchema>['outputs']>[number];

/** A job that reached a final status, as handed to `onJobFinished` handlers. */
export interface FinishedJob {
  id: string;
  shopId: string;
  type: string;
  status: JobStatus;
  outputs: JobOutput[];
  /** `job.qc` as written by the worker; each handler parses what it needs. */
  qc?: unknown;
}
export type JobFinishedHandler = (job: FinishedJob) => Promise<void>;
/** Ids of the Media rows made from a job's outputs (provided by the media module). */
export type OutputMediaLookup = (tx: TenantTx, shopId: string, jobId: string) => Promise<string[]>;
/** The shops a user belongs to, with the role (provided by the shops module). */
export type MembershipLookup = (userId: string) => Promise<Map<string, ShopRoleName>>;

export interface CreateAiJob {
  type: AiJobType;
  input: unknown;
  idempotencyKey?: string | undefined;
  userId?: string | undefined;
  shopperSessionId?: string | undefined;
  /** Not claimed by the worker before this instant (enrichment debounce, M1.8). */
  runAfter?: Date | undefined;
  /** Collection shots -1: claimed after single jobs (docs/08 §3, SCP-0008). */
  priority?: number | undefined;
  photoshootBatchId?: string | undefined;
  /** No charge (a free regeneration with a fidelity reason, docs/08 §4, Q184). */
  free?: boolean | undefined;
  buyerMaxCredits?: number | undefined;
  /** M3.4: generation steps of the job (a layered try-on pays each piece it makes); default 1. */
  units?: number | undefined;
}

/** Input schema of each AI job type: enrichment has its own (M1.8), the rest share one. */
function inputSchemaOf(type: AiJobType | undefined): z.ZodType {
  switch (type) {
    case 'ENRICH_ATTRIBUTES':
      return enrichInputSchema;
    case 'PHOTOSHOOT_SHOT':
      return photoshootShotInputSchema; // M1.7 الف
    case 'IDENTITY_PACK_CREATE':
      return identityPackJobInputSchema; // M1.7 الف
    case 'STUDIO_MODEL_CREATE':
      return modelCreateJobInputSchema; // M1.7 ب
    default:
      return aiJobInputSchema;
  }
}

/** A job of one product (ENRICH_ATTRIBUTES), as read for the panel. */
export interface ProductJob {
  id: string;
  status: JobStatus;
  input: unknown;
  qc: unknown;
  createdAt: Date;
  finishedAt: Date | null;
}

const VIEW_SELECT = {
  id: true,
  type: true,
  status: true,
  errorCode: true,
  costCredits: true,
  attempts: true,
  qc: true,
  createdAt: true,
  finishedAt: true,
} as const;

/** A job as the studio reads it (shot cells, identity packs). */
const TRYON_JOB_SELECT = {
  id: true,
  shopId: true,
  status: true,
  input: true,
  qc: true,
  errorCode: true,
  outputKeys: true,
  createdAt: true,
  finishedAt: true,
  deliveredAt: true,
} as const;
/** A shopper try-on job as the tryon module reads it (M1.9). */
export interface TryonJobRow {
  id: string;
  shopId: string;
  status: JobStatus;
  input: unknown;
  qc: unknown;
  errorCode: string | null;
  outputKeys: string[];
  createdAt: Date;
  finishedAt: Date | null;
  deliveredAt: Date | null;
}

export interface BatchJob {
  id: string;
  type: string;
  status: JobStatus;
  input: unknown;
  errorCode: string | null;
  costCredits: number;
  photoshootBatchId: string | null;
  createdAt: Date;
  finishedAt: Date | null;
  checks: { check: string; verdict: 'PASS' | 'BORDERLINE' | 'FAIL' | 'SKIPPED' }[];
}
const BATCH_JOB_SELECT = {
  id: true,
  type: true,
  status: true,
  input: true,
  qc: true,
  errorCode: true,
  costCredits: true,
  photoshootBatchId: true,
  createdAt: true,
  finishedAt: true,
} as const;
function batchJobOf(row: {
  id: string;
  type: string;
  status: JobStatus;
  input: unknown;
  qc: unknown;
  errorCode: string | null;
  costCredits: number;
  photoshootBatchId: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}): BatchJob {
  const { qc, ...rest } = row;
  const parsed = qcSchema.safeParse(qc ?? {});
  return { ...rest, checks: parsed.success ? (parsed.data.checks ?? []) : [] };
}

export function isFinal(status: string): boolean {
  return (FINAL_JOB_STATUSES as readonly string[]).includes(status);
}

/** Persian message of a job's errorCode (fa.json `jobErrors`, else `errors`). */
export function jobErrorMessage(code: string | null): string | null {
  if (code === null) return null;
  return Object.hasOwn(fa.jobErrors, code)
    ? fa.jobErrors[code as keyof typeof fa.jobErrors]
    : errorMessage(code);
}

export function parseOutputs(qc: unknown): JobOutput[] {
  const parsed = qcSchema.safeParse(qc ?? {});
  return parsed.success ? (parsed.data.outputs ?? []) : [];
}

/** W3C traceparent of the active span, or null when tracing is off (Decision Q83). */
function currentTraceparent(): string | null {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier.traceparent ?? null;
}

/**
 * The shared job queue (table `jobs`, docs/01 §4). MEDIA_PROCESS (M1.3) is not an AI job: no
 * credits and no Model Router. AI jobs (M1.5) reserve credits on creation; studio and try-on
 * call `createAiJob` from their own endpoints (M1.7, M1.9; Decision Q86).
 */
/** ADR 0061: a shopper waits for the stylist expert; its jobs are claimed before others. */
export type ExpertPurchase = { userId: string; credits: number; key: string; jobId?: string };
const STYLIST_PARSE_PRIORITY = 10;

@Injectable()
export class JobsService {
  private readonly finishedHandlers: JobFinishedHandler[] = [];
  private outputMedia: OutputMediaLookup = async () => Promise.resolve([]);
  private membership: MembershipLookup = async () =>
    Promise.resolve(new Map<string, ShopRoleName>());

  /** Short memo of the AI status: one query per 15 s, not per job of a batch. */
  private aiStatusMemo: { at: number; value: AiStatus } | null = null;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.onJobFinished((job) => this.settleCredits(job));
    this.credits.provideJobTypes(async (jobIds) => {
      if (jobIds.length === 0) return new Map<string, string>();
      const rows = await this.prisma
        .unscoped('job types of a wallet’s charges (usage by type, Q120); ids come from its ledger')
        .job.findMany({ where: { id: { in: jobIds } }, select: { id: true, type: true } });
      return new Map(rows.map((r) => [r.id, r.type]));
    });
  }

  /**
   * Charge on delivery, release on failure (CLAUDE.md rule 5). NEEDS_REVIEW is delivered to the
   * seller with a review label, so studio jobs are charged (Decision Q4). A try-on in review is
   * never shown to the shopper (docs/phases M1.9), so it is released, not charged.
   */
  private async settleCredits(job: Pick<FinishedJob, 'id' | 'type' | 'status'>): Promise<void> {
    // M1.9 (Q5): a try-on result is charged only when the shopper first receives it
    // (`markDelivered`); an undelivered one is released by the sweep after TRYON_DELIVERY_MS.
    if (job.type === 'STYLIST_PARSE') {
      // A parse alone is not delivery. The planner settles after checking the outfits.
      if (job.status !== 'SUCCEEDED' && isFinal(job.status)) await this.credits.release(job.id);
      return;
    }
    if (job.type === 'CONSUMER_TRYON' && job.status === 'SUCCEEDED') return;
    const delivered =
      job.status === 'SUCCEEDED' ||
      (job.status === 'NEEDS_REVIEW' && job.type !== 'CONSUMER_TRYON');
    if (delivered) await this.credits.capture(job.id);
    else if (isFinal(job.status)) await this.credits.release(job.id);
  }

  /**
   * First delivery of a try-on result to the shopper (Q5): sets `deliveredAt` once and captures
   * the reservation in the same transaction. Later deliveries (download again) are free: false.
   */
  async markDelivered(tx: TenantTx, shopId: string, jobId: string): Promise<boolean> {
    const { count } = await tx.job.updateMany({
      where: { id: jobId, shopId, type: 'CONSUMER_TRYON', status: 'SUCCEEDED', deliveredAt: null },
      data: { deliveredAt: new Date() },
    });
    if (count === 0) return false;
    await this.credits.capture(jobId, tx);
    return true;
  }

  /**
   * Try-on results never delivered within TRYON_DELIVERY_MS of finishing: their reservation is
   * released (generated but not delivered → no charge, M1.9 acceptance 1). Returns the count.
   */
  async releaseUndeliveredTryons(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - TRYON_DELIVERY_MS);
    // Only reservations still open: a released (or captured) job is never picked again, so the
    // sweep cannot fill up with old rows and miss the new ones.
    const open = await this.credits.openReservations(cutoff, 2000);
    if (open.length === 0) return 0;
    const rows = await this.prisma
      .unscoped('undelivered try-on sweep across shops (M1.9, Q5)')
      .job.findMany({
        where: {
          id: { in: open },
          type: { in: ['CONSUMER_TRYON', 'STYLIST_PARSE'] },
          status: { in: ['SUCCEEDED', 'FAILED', 'CANCELED', 'NEEDS_REVIEW'] },
          deliveredAt: null,
          finishedAt: { lt: cutoff },
        },
        orderBy: { finishedAt: 'asc' },
        select: { id: true },
      });
    for (const r of rows) await this.credits.release(r.id);
    return rows.length;
  }

  /**
   * Settles reservations of finished jobs that the jobs_done listener missed (it was off, or the
   * API was down longer than its 24-hour catch-up). Called by the hourly credits scheduler.
   * Returns how many jobs were settled.
   */
  async settleStaleReservations(olderThan: Date): Promise<number> {
    const ids = await this.credits.openReservations(olderThan);
    if (ids.length === 0) return 0;
    const jobs = await this.prisma
      .unscoped('stale reservation sweep: job ids come from the credit ledger')
      .job.findMany({
        where: { id: { in: ids }, status: { in: [...FINAL_JOB_STATUSES] } },
        select: { id: true, type: true, status: true },
      });
    for (const job of jobs) await this.settleCredits(job);
    return jobs.length;
  }

  /**
   * The wallet that pays for a job (docs/07 §3). Studio jobs: the shop. Try-on:
   * `credits.tryonPayer` (overridable per shop in `credits.tryonPayer.byShop`):
   * SHOP; USER (login required); SHOP_THEN_USER — a daily quota per shopper (Tehran day,
   * `credits.tryonShopDailyQuota`) from the shop, then the shopper's own wallet. Without login
   * the quota counts per shopper session and past it login is required (Decision Q129).
   */
  private async payer(
    tx: TenantTx,
    shopId: string,
    type: AiJobType,
    req: CreateAiJob,
  ): Promise<string> {
    const shopAccount = () => this.credits.accountFor({ shopId }, tx);
    if (type !== 'CONSUMER_TRYON') return shopAccount();
    const byShop = await this.settings.get('credits.tryonPayer.byShop', payerByShopSchema, {}, tx);
    const policy: Payer =
      byShop[shopId] ?? (await this.settings.get('credits.tryonPayer', payerSchema, 'SHOP', tx));
    if (policy === 'SHOP' && req.buyerMaxCredits === undefined) return shopAccount();
    const userAccount = () => {
      if (!req.userId) throw new DomainError('TRYON_LOGIN_REQUIRED');
      return this.credits.accountFor({ userId: req.userId }, tx);
    };
    if (policy === 'USER' || req.buyerMaxCredits !== undefined) return userAccount();
    const quota = await this.settings.get('credits.tryonShopDailyQuota', quotaSchema, 3, tx);
    const who = req.userId
      ? { createdByUserId: req.userId }
      : req.shopperSessionId
        ? { shopperSessionId: req.shopperSessionId }
        : null;
    if (!who) return userAccount();
    const account = await shopAccount();
    // Count under the shop wallet's lock: concurrent try-ons see each other's reservations.
    await this.credits.lockWallet(tx, account);
    const today = await tx.job.findMany({
      where: {
        shopId,
        type: 'CONSUMER_TRYON',
        ...who,
        createdAt: { gte: tehranDayStart() },
        status: { notIn: ['FAILED', 'CANCELED'] },
      },
      select: { id: true },
    });
    const used = await this.credits.countCharged(
      tx,
      account,
      today.map((j) => j.id),
    );
    return used < quota ? account : userAccount();
  }

  /** Queues processing of one uploaded image, in the caller's transaction. Returns the job id. */
  async enqueueMediaProcess(
    tx: TenantTx,
    shopId: string,
    mediaId: string,
    /** null for an image the platform imported itself (WooCommerce sync, M1.10). */
    userId: string | null,
  ): Promise<string> {
    const input = mediaProcessInputSchema.parse({ mediaId });
    const job = await tx.job.create({
      data: {
        shopId,
        type: 'MEDIA_PROCESS',
        input,
        costCredits: 0,
        createdByUserId: userId,
      },
      select: { id: true },
    });
    return job.id;
  }

  /**
   * Queues the check of one shopper photo (M1.9 step 3), in the caller's transaction. No
   * credits: a photo is checked before any credit is used. Returns the job id.
   */
  async enqueuePhotoCheck(
    tx: TenantTx,
    shopId: string,
    photoId: string,
    shopperSessionId: string,
  ): Promise<string> {
    const job = await tx.job.create({
      data: {
        shopId,
        type: 'SHOPPER_PHOTO_CHECK',
        input: { photoId },
        costCredits: 0,
        shopperSessionId,
      },
      select: { id: true },
    });
    return job.id;
  }

  async enqueueStylistParse(input: StylistParseInput, purchase?: ExpertPurchase): Promise<string> {
    const data = stylistParseInputSchema.parse(input);
    return this.prisma.forShop(PLATFORM_SHOP_ID, async (tx) => {
      const id = randomUUID();
      const costCredits = purchase?.credits ?? 0;
      const result = await tx.job.createMany({
        data: [
          {
            id,
            shopId: PLATFORM_SHOP_ID,
            type: 'STYLIST_PARSE',
            input: data,
            costCredits,
            priority: STYLIST_PARSE_PRIORITY,
            maxAttempts: 1,
            createdByUserId: purchase?.userId ?? null,
            idempotencyKey: purchase?.key ?? null,
          },
        ],
        skipDuplicates: true,
      });
      if (!result.count) throw new DomainError('IDEMPOTENCY_CONFLICT');
      if (purchase)
        await this.credits.reserve(
          tx,
          await this.credits.accountFor({ userId: purchase.userId }, tx),
          costCredits,
          id,
        );
      return id;
    });
  }
  async settleExpert(id: string, delivered: boolean) {
    if (!delivered) {
      await this.credits.release(id);
      return;
    }
    await this.prisma.forShop(PLATFORM_SHOP_ID, async (tx) => {
      const updated = await tx.job.updateMany({
        where: {
          id,
          shopId: PLATFORM_SHOP_ID,
          type: 'STYLIST_PARSE',
          status: 'SUCCEEDED',
          deliveredAt: null,
        },
        data: { deliveredAt: new Date() },
      });
      if (!updated.count) throw new DomainError('IDEMPOTENCY_CONFLICT');
      await this.credits.capture(id, tx);
    });
  }

  /**
   * ADR 0061: a stylist expert job no worker took in time is dropped (FAILED, STYLIST_EXPERT_LATE)
   * so the queue never fills while the expert is off; the shopper already got the rules' answer.
   * A job already claimed is left to finish (its answer still fills the cache).
   */
  async dropLateStylistParse(jobId: string): Promise<void> {
    await this.prisma.forShop(PLATFORM_SHOP_ID, (tx) =>
      tx.job.updateMany({
        where: { id: jobId, shopId: PLATFORM_SHOP_ID, type: 'STYLIST_PARSE', status: 'QUEUED' },
        data: { status: 'FAILED', errorCode: 'STYLIST_EXPERT_LATE', finishedAt: new Date() },
      }),
    );
  }

  /** ADR 0061: the expert's answer of a finished job (`job.qc.stylist`), or null. */
  async stylistParseAnswer(jobId: string): Promise<{ status: string; answer: unknown } | null> {
    const row = await this.prisma.forShop(PLATFORM_SHOP_ID, (tx) =>
      tx.job.findFirst({
        where: { id: jobId, shopId: PLATFORM_SHOP_ID, type: 'STYLIST_PARSE' },
        select: { status: true, qc: true },
      }),
    );
    if (!row) return null;
    const qc = row.qc as { stylist?: unknown } | null;
    return { status: row.status, answer: qc?.stylist ?? null };
  }

  /**
   * M1.12 «AI در دسترس نیست»: off when the platform turned AI off (`ai.disabled`), or when the
   * latest AI_UNAVAILABLE_MIN_FAILURES finished AI jobs of the window all failed at the provider
   * (timeout, network, 5xx). After a quiet window new jobs are tried again.
   */
  async aiStatus(now: Date = new Date(), type?: string): Promise<AiStatus> {
    // The media and stylist workers cannot claim an image-generation job, except the studio types
    // behind their own switch (ADR 0074, ADR 0082, ADR 0084). The public status (no type) stays
    // DISABLED then.
    const studio =
      (type === 'STUDIO_DRESS' && this.env.WORKER_STUDIO_DRESS) ||
      (type === 'STUDIO_RESTYLE' && this.env.WORKER_STUDIO_RESTYLE) ||
      (type === 'STUDIO_RACK' && this.env.WORKER_STUDIO_RACK) ||
      ((type === 'PHOTOSHOOT_SHOT' || type === 'IDENTITY_PACK_CREATE') &&
        this.env.WORKER_PHOTOSHOOT);
    const claimed =
      this.env.WORKER_SCOPE === 'all' || (this.env.WORKER_SCOPE === 'media_stylist' && studio);
    if (!claimed) return { available: false, reason: 'DISABLED' };
    if (this.aiStatusMemo && now.getTime() - this.aiStatusMemo.at < 15_000) {
      return this.aiStatusMemo.value;
    }
    // Concurrent callers (job creations in their own transactions) share one computation.
    this.aiStatusInflight ??= this.computeAiStatus(now).finally(() => {
      this.aiStatusInflight = null;
    });
    return this.aiStatusInflight;
  }

  private aiStatusInflight: Promise<AiStatus> | null = null;

  /**
   * Reads through the side pool: createAiJob calls this while holding a main-pool connection, and
   * concurrent creations could otherwise hold every connection while each waits for one more.
   */
  private async computeAiStatus(now: Date): Promise<AiStatus> {
    const db = this.prisma.side('platform-wide AI availability (M1.12)');
    let value: AiStatus = { available: true, reason: null };
    // Read past the 60 s settings cache: the operator CLI switches it from another process.
    const disabled = await db.setting.findUnique({ where: { key: 'ai.disabled' } });
    if (z.boolean().safeParse(disabled?.value).data === true) {
      value = { available: false, reason: 'DISABLED' };
    } else {
      const since = new Date(now.getTime() - this.env.AI_UNAVAILABLE_WINDOW_MINUTES * 60_000);
      const n = this.env.AI_UNAVAILABLE_MIN_FAILURES;
      // The latest finished AI jobs of the window: all failed at the provider → down.
      const latest = await db.job.findMany({
        where: {
          type: { in: [...AI_JOB_TYPES] },
          status: { in: ['SUCCEEDED', 'NEEDS_REVIEW', 'FAILED'] },
          finishedAt: { gte: since },
        },
        orderBy: { finishedAt: 'desc' },
        take: n,
        select: { status: true, errorCode: true, shopId: true },
      });
      const providerDown = (j: { status: string; errorCode: string | null }) =>
        j.status === 'FAILED' &&
        (j.errorCode === 'PROVIDER_ERROR' || j.errorCode === 'PROVIDER_TIMEOUT');
      const shops = new Set(latest.map((j) => j.shopId)).size;
      if (
        latest.length === n &&
        latest.every(providerDown) &&
        shops >= Math.min(this.env.AI_UNAVAILABLE_MIN_SHOPS, n)
      ) {
        value = { available: false, reason: 'PROVIDERS_DOWN' };
      }
    }
    this.aiStatusMemo = { at: now.getTime(), value };
    return value;
  }

  /** Refuses a new user-facing AI job before any credit while AI is unavailable. */
  async assertAiAvailable(type?: string): Promise<void> {
    if (!(await this.aiStatus(new Date(), type)).available) throw new DomainError('AI_UNAVAILABLE');
  }

  /**
   * Creates an AI job in the caller's transaction and reserves its credits. A repeated
   * idempotency key in the same shop returns the first job and reserves nothing; two concurrent
   * calls with one key produce one job (INSERT ... ON CONFLICT DO NOTHING, then read back).
   */
  async createAiJob(
    tx: TenantTx,
    shopId: string,
    req: CreateAiJob,
  ): Promise<{ id: string; created: boolean }> {
    // Attribute enrichment runs in the background and simply waits for the providers. A replay
    // of an existing idempotency key still returns its job during an outage.
    if (req.type !== 'ENRICH_ATTRIBUTES') {
      const replay = req.idempotencyKey
        ? await tx.job.findFirst({
            where: { shopId, idempotencyKey: req.idempotencyKey },
            select: { id: true },
          })
        : null;
      if (replay) return { id: replay.id, created: false };
      await this.assertAiAvailable(req.type);
    }
    const type = aiJobTypeSchema.safeParse(req.type);
    const input = inputSchemaOf(type.data).safeParse(req.input);
    if (!type.success || !input.success) {
      const issues = [...(type.error?.issues ?? []), ...(input.error?.issues ?? [])];
      throw new DomainError('JOB_INPUT_INVALID', {
        fields: issues.map((i) => i.path.join('.') || 'input'),
      });
    }
    const costs = await this.settings.get('credits.costs', costsSchema, DEFAULT_COSTS, tx);
    const base = costs[type.data] ?? DEFAULT_COSTS[type.data];
    const payerAccountId = await this.payer(tx, shopId, type.data, req);
    const units = Math.max(1, Math.trunc(req.units ?? 1));
    const costCredits = req.free
      ? 0
      : (await this.credits.costFor(tx, payerAccountId, base)) * units;
    if (req.buyerMaxCredits !== undefined && costCredits > req.buyerMaxCredits)
      throw new DomainError('VALIDATION_FAILED', { fields: ['buyerMaxCredits'] });
    const maxAttempts = await this.settings.get('jobs.maxAttempts', maxAttemptsSchema, 3, tx);
    const id = randomUUID();
    const tracer = trace.getTracer('stylist-api');
    return tracer.startActiveSpan('job.create', async (span) => {
      try {
        span.setAttribute('job.type', type.data);
        const { count } = await tx.job.createMany({
          data: [
            {
              id,
              shopId,
              type: type.data,
              input: input.data as Prisma.InputJsonValue,
              costCredits,
              maxAttempts,
              idempotencyKey: req.idempotencyKey ?? null,
              createdByUserId: req.userId ?? null,
              shopperSessionId: req.shopperSessionId ?? null,
              runAfter: req.runAfter ?? null,
              priority: req.priority ?? 0,
              photoshootBatchId: req.photoshootBatchId ?? null,
              traceparent: currentTraceparent(),
            },
          ],
          skipDuplicates: true,
        });
        if (count === 0) {
          // Only the (shopId, idempotencyKey) unique index can conflict: the id is fresh.
          const existing = await tx.job.findUniqueOrThrow({
            where: { shopId_idempotencyKey: { shopId, idempotencyKey: req.idempotencyKey ?? '' } },
            select: { id: true },
          });
          span.setAttribute('job.id', existing.id);
          return { id: existing.id, created: false };
        }
        span.setAttribute('job.id', id);
        await this.credits.reserve(tx, payerAccountId, costCredits, id);
        return { id, created: true };
      } finally {
        span.end();
      }
    });
  }

  /**
   * M3.6 (ADR 0034): consumer try-ons per category and shop in [from, to). Only the category, the
   * shop id (counted, then dropped by the trends module) and a count leave this module.
   */
  async tryonTrendSignals(
    from: Date,
    to: Date,
  ): Promise<{ category: string; shopId: string; n: number }[]> {
    const rows = await this.prisma.unscoped(
      'trend counts across shops; only category, shop and count leave (M3.6)',
    ).$queryRaw<{ category: string; shopId: string; n: bigint }[]>`
        SELECT input->'structured'->>'category' AS category, "shopId", count(*) AS n
        FROM jobs
        WHERE type = 'CONSUMER_TRYON' AND status = 'SUCCEEDED' AND "createdAt" >= ${from} AND "createdAt" < ${to}
          AND input->'structured'->>'category' IS NOT NULL
        GROUP BY 1, 2`;
    return rows.map((r) => ({ category: r.category, shopId: r.shopId, n: Number(r.n) }));
  }

  /**
   * The caller's access to a job (GET /v1/jobs/:id is not under /v1/shops/:shopId; Decision Q87):
   * the job is looked up only among the shops the user belongs to, so another shop's job is never
   * read. Null means 404 JOB_NOT_FOUND.
   */
  async access(
    userId: string,
    jobId: string,
  ): Promise<{ shopId: string; role: ShopRoleName } | null> {
    const roles = await this.membership(userId);
    if (roles.size === 0) return null;
    const row = await this.prisma
      .unscoped('a job among the caller’s own shops; shopId is always in the condition (Q87)')
      .job.findFirst({
        where: { id: jobId, shopId: { in: [...roles.keys()] } },
        select: { shopId: true },
      });
    const role = row ? roles.get(row.shopId) : undefined;
    return row && role ? { shopId: row.shopId, role } : null;
  }

  async view(shopId: string, jobId: string): Promise<JobView> {
    return this.prisma.forShop(shopId, (tx) => this.viewIn(tx, shopId, jobId));
  }

  /** Cancels a QUEUED job and releases its reservation; other statuses → JOB_NOT_CANCELABLE. */
  async cancel(shopId: string, jobId: string): Promise<JobView> {
    return this.prisma.forShop(shopId, async (tx) => {
      const { count } = await tx.job.updateMany({
        where: { id: jobId, shopId, status: 'QUEUED' },
        data: { status: 'CANCELED', finishedAt: new Date() },
      });
      if (count === 0) {
        const exists = await tx.job.findFirst({
          where: { id: jobId, shopId },
          select: { id: true },
        });
        throw new DomainError(exists ? 'JOB_NOT_CANCELABLE' : 'JOB_NOT_FOUND');
      }
      await this.credits.release(jobId, tx);
      return this.viewIn(tx, shopId, jobId);
    });
  }

  /** errorCode of each job (for media rejected by the worker). */
  async errorCodes(tx: TenantTx, shopId: string, jobIds: string[]): Promise<Map<string, string>> {
    if (jobIds.length === 0) return new Map();
    const rows = await tx.job.findMany({
      where: { shopId, id: { in: jobIds }, errorCode: { not: null } },
      select: { id: true, errorCode: true },
    });
    return new Map(rows.flatMap((r) => (r.errorCode ? [[r.id, r.errorCode] as const] : [])));
  }

  // ---------- hooks for other modules (no import back into jobs: media imports jobs) ----------

  /** Runs `handler` for every job that reaches a final status (via JobsDoneListener). */
  onJobFinished(handler: JobFinishedHandler): void {
    this.finishedHandlers.push(handler);
  }

  /** The media module tells the job view which Media rows a job produced. */
  provideOutputMedia(lookup: OutputMediaLookup): void {
    this.outputMedia = lookup;
  }

  /** The shops module tells the jobs routes which shops a user belongs to (Decision Q87). */
  provideMembership(lookup: MembershipLookup): void {
    this.membership = lookup;
  }

  /** Called by JobsDoneListener. Handlers are idempotent; one failing does not stop the rest. */
  async dispatchFinished(job: FinishedJob): Promise<unknown[]> {
    const errors: unknown[] = [];
    for (const handler of this.finishedHandlers) {
      try {
        await handler(job);
      } catch (err) {
        errors.push(err);
      }
    }
    return errors;
  }

  /** Reads a final job for the listener (system path: the job's shop is not known yet). */
  async finishedJob(jobId: string): Promise<FinishedJob | null> {
    const row = await this.prisma
      .unscoped('jobs_done listener reads the finished job before scoping to its shop')
      .job.findUnique({
        where: { id: jobId },
        select: { id: true, shopId: true, type: true, status: true, qc: true },
      });
    if (!row || !isFinal(row.status)) return null;
    return {
      id: row.id,
      shopId: row.shopId,
      type: row.type,
      status: row.status,
      outputs: parseOutputs(row.qc),
      qc: row.qc,
    };
  }

  // ---------- jobs of one product (attribute enrichment, M1.8) ----------

  /**
   * The QUEUED job of `type` for a product, if any. The caller holds the product row lock, so
   * two concurrent schedules of one product see each other.
   */
  async queuedForProduct(
    tx: TenantTx,
    shopId: string,
    type: AiJobType,
    productId: string,
  ): Promise<{ id: string } | null> {
    return tx.job.findFirst({
      where: { shopId, type, status: 'QUEUED', input: { path: ['productId'], equals: productId } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
  }

  /** Input of one job of `type` (null when there is no such job). */
  async inputOf(tx: TenantTx, shopId: string, jobId: string, type: AiJobType): Promise<unknown> {
    const row = await tx.job.findFirst({
      where: { id: jobId, shopId, type },
      select: { input: true },
    });
    return row?.input ?? null;
  }

  /**
   * Debounce: a queued job gets fresh input and runs no earlier than `runAfter`. False when the
   * job left the queue meanwhile (the worker claimed it); the caller then makes a new job.
   */
  async reschedule(
    tx: TenantTx,
    shopId: string,
    jobId: string,
    type: AiJobType,
    input: unknown,
    runAfter: Date,
  ): Promise<boolean> {
    const parsed = inputSchemaOf(type).safeParse(input);
    if (!parsed.success) throw new DomainError('JOB_INPUT_INVALID');
    const { count } = await tx.job.updateMany({
      where: { id: jobId, shopId, status: 'QUEUED' },
      data: { input: parsed.data as Prisma.InputJsonValue, runAfter },
    });
    return count === 1;
  }

  /** Newest jobs of `type` for a product (newest first). */
  async forProduct(
    tx: TenantTx,
    shopId: string,
    type: AiJobType,
    productId: string,
    opts: { status?: JobStatus; take?: number } = {},
  ): Promise<ProductJob[]> {
    return tx.job.findMany({
      where: {
        shopId,
        type,
        input: { path: ['productId'], equals: productId },
        ...(opts.status ? { status: opts.status } : { status: { not: 'CANCELED' } }),
      },
      orderBy: { createdAt: 'desc' },
      take: opts.take ?? 1,
      select: { id: true, status: true, input: true, qc: true, createdAt: true, finishedAt: true },
    });
  }

  /** Distinct products with a job of `type` created since `since` (monthly cap, Q169). */
  async productsWithJobsSince(
    tx: TenantTx,
    shopId: string,
    type: AiJobType,
    since: Date,
  ): Promise<number> {
    const [row] = await tx.$queryRaw<{ n: number }[]>`
      SELECT count(DISTINCT "input"->>'productId')::int AS n FROM jobs
      WHERE "shopId" = ${shopId} AND "type"::text = ${type} AND "createdAt" >= ${since}
        AND "status" <> 'CANCELED'`;
    return row?.n ?? 0;
  }

  // ---------- console reads (M1.11; platform-wide, guarded by the admin module) ----------

  /** Provider cost in USD (GenerationTrace.providerCost) over a period or for some jobs. */
  async providerCost(
    where: { from: Date; to: Date } | { jobIds: string[] },
  ): Promise<{ usd: string; traces: number }> {
    if ('jobIds' in where && where.jobIds.length === 0) return { usd: '0', traces: 0 };
    const agg = await this.prisma
      .unscoped('console: provider cost across shops (M1.11)')
      .generationTrace.aggregate({
        where:
          'jobIds' in where
            ? { jobId: { in: where.jobIds } }
            : { createdAt: { gte: where.from, lt: where.to } },
        _sum: { providerCost: true },
        _count: { _all: true },
      });
    return { usd: agg._sum.providerCost?.toFixed(4) ?? '0', traces: agg._count._all };
  }

  /** Type and status of some jobs (console: running jobs of a wallet). */
  async briefs(
    jobIds: string[],
  ): Promise<{ id: string; shopId: string; type: string; status: string; createdAt: Date }[]> {
    if (jobIds.length === 0) return [];
    return this.prisma
      .unscoped('console: jobs reserved by a wallet (ids come from its ledger)')
      .job.findMany({
        where: { id: { in: jobIds } },
        select: { id: true, shopId: true, type: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      });
  }

  /** Shops that created an AI job since `since` (batch filter "active in N days"). */
  async activeShopIds(since: Date): Promise<string[]> {
    const rows = await this.prisma
      .unscoped('console: active shops for a batch grant filter')
      .job.findMany({
        where: { createdAt: { gte: since }, type: { not: 'MEDIA_PROCESS' } },
        select: { shopId: true },
        distinct: ['shopId'],
      });
    return rows.map((r) => r.shopId);
  }

  /** Ids of jobs that reached a final status since `since` (listener catch-up). */
  async finishedSince(since: Date): Promise<string[]> {
    const rows = await this.prisma
      .unscoped('jobs_done listener catch-up after a reconnect')
      .job.findMany({
        where: { status: { in: [...FINAL_JOB_STATUSES] }, finishedAt: { gte: since } },
        select: { id: true },
        orderBy: { finishedAt: 'asc' },
      });
    return rows.map((r) => r.id);
  }

  private async viewIn(tx: TenantTx, shopId: string, jobId: string): Promise<JobView> {
    const job = await tx.job.findFirst({ where: { id: jobId, shopId }, select: VIEW_SELECT });
    if (!job) throw new DomainError('JOB_NOT_FOUND');
    const qc = qcSchema.safeParse(job.qc ?? {});
    return {
      id: job.id,
      type: job.type,
      status: job.status,
      errorCode: job.errorCode,
      errorMessage: jobErrorMessage(job.errorCode),
      costCredits: job.costCredits,
      attempts: job.attempts,
      outputMediaIds: await this.outputMedia(tx, shopId, job.id),
      qc: qc.success ? (qc.data.checks ?? []) : [],
      createdAt: job.createdAt.toISOString(),
      finishedAt: job.finishedAt?.toISOString() ?? null,
    };
  }

  // ---------- virtual photoshoot (M1.7 الف) ----------

  /** Cost of one job of `type` for the shop's wallet after its plan discount (preflight, Q27). */
  async expertCost() {
    const costs = await this.settings.get('credits.costs', costsSchema, {});
    return costs.STYLIST_PARSE ?? this.env.STYLIST_AI_CREDITS;
  }
  async tryonUnit(tx: TenantTx) {
    const costs = await this.settings.get('credits.costs', costsSchema, DEFAULT_COSTS, tx);
    return costs.CONSUMER_TRYON ?? DEFAULT_COSTS.CONSUMER_TRYON;
  }

  async shopCost(tx: TenantTx, shopId: string, type: AiJobType): Promise<number> {
    const costs = await this.settings.get('credits.costs', costsSchema, DEFAULT_COSTS, tx);
    const base = costs[type] ?? DEFAULT_COSTS[type];
    const account = await this.credits.accountFor({ shopId }, tx);
    return this.credits.costFor(tx, account, base);
  }

  /** Jobs of a photoshoot batch, oldest first (shot cells and their regenerations). */
  async forBatch(tx: TenantTx, shopId: string, batchId: string): Promise<BatchJob[]> {
    const rows = await tx.job.findMany({
      where: { shopId, photoshootBatchId: batchId },
      orderBy: { createdAt: 'asc' },
      select: BATCH_JOB_SELECT,
    });
    return rows.map(batchJobOf);
  }

  /** One job of the shop, with its batch; null when it does not exist in this shop. */
  async batchJob(tx: TenantTx, shopId: string, jobId: string): Promise<BatchJob | null> {
    const row = await tx.job.findFirst({ where: { id: jobId, shopId }, select: BATCH_JOB_SELECT });
    return row ? batchJobOf(row) : null;
  }

  // ---------- simple studio tools (M1.7 ب) ----------

  /** Jobs of the given types, NEEDS_REVIEW first, then newest (phase file M1.7 ب task 6). */
  async ofTypes(
    tx: TenantTx,
    shopId: string,
    types: readonly AiJobType[],
    opts: {
      status?: JobStatus | undefined;
      ids?: readonly string[] | undefined;
      limit?: number;
      /** M2.5: jobs of one studio batch (`input.studio.batchId`). */
      studioBatchId?: string | undefined;
    },
  ): Promise<BatchJob[]> {
    const rows = await tx.job.findMany({
      where: {
        shopId,
        type: { in: [...types] },
        ...(opts.status ? { status: opts.status } : {}),
        ...(opts.ids ? { id: { in: [...opts.ids] } } : {}),
        ...(opts.studioBatchId
          ? { input: { path: ['studio', 'batchId'], equals: opts.studioBatchId } }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: opts.limit ?? 100,
      select: BATCH_JOB_SELECT,
    });
    const jobs = rows.map(batchJobOf);
    return [
      ...jobs.filter((j) => j.status === 'NEEDS_REVIEW'),
      ...jobs.filter((j) => j.status !== 'NEEDS_REVIEW'),
    ];
  }

  /**
   * M4.1 (ADR 0036): which of these jobs of the shop may give training data. Only the seller's
   * own studio and photoshoot types, and only when no person or persona was a reference (a real
   * person's likeness has no training consent of its own). Never a shopper's try-on or photo check.
   */
  async trainingEligible(
    tx: TenantTx,
    shopId: string,
    ids: readonly string[],
  ): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await tx.job.findMany({
      where: { shopId, id: { in: [...ids] }, status: 'SUCCEEDED' },
      select: { id: true, type: true, input: true },
    });
    return new Set(rows.filter((r) => trainingEligibleJob(r.type, r.input)).map((r) => r.id));
  }

  /** Row lock on one job of the shop, so two decisions on it run one after the other. */
  async lockForUpdate(tx: TenantTx, shopId: string, jobId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM jobs WHERE id = ${jobId} AND "shopId" = ${shopId} FOR UPDATE`;
  }

  /** Jobs of the given types still waiting or running (the concurrency cap). */
  /**
   * Waiting or running jobs of these types. `batch`: only the low-priority jobs of a batch
   * (priority < 0), or only the others (M2.5: a studio batch does not use the single-job cap).
   */
  countActive(
    tx: TenantTx,
    shopId: string,
    types: readonly AiJobType[],
    batch?: 'only' | 'exclude',
  ): Promise<number> {
    const priority =
      batch === 'only'
        ? { priority: { lt: 0 } }
        : batch === 'exclude'
          ? { priority: { gte: 0 } }
          : {};
    return tx.job.count({
      where: {
        shopId,
        type: { in: [...types] },
        status: { in: ['QUEUED', 'RUNNING'] },
        ...priority,
      },
    });
  }

  /** Latest job of a type whose input field equals `value` (an identity pack's creation job). */
  async latestByInput(
    tx: TenantTx,
    shopId: string,
    type: AiJobType,
    field: string,
    value: string,
  ): Promise<BatchJob | null> {
    const row = await tx.job.findFirst({
      where: { shopId, type, input: { path: [field], equals: value } },
      orderBy: { createdAt: 'desc' },
      select: BATCH_JOB_SELECT,
    });
    return row ? batchJobOf(row) : null;
  }

  // ---------- shopper try-on (M1.9) ----------

  /**
   * A try-on job of one shopper session, across shops (the session cookie is the only key a
   * shopper has); null when it is not this session's job.
   */
  async tryonJob(sessionId: string, jobId: string): Promise<TryonJobRow | null> {
    return this.prisma
      .unscoped('a try-on job of the caller’s own shopper session (M1.9)')
      .job.findFirst({
        where: { id: jobId, shopperSessionId: sessionId, type: 'CONSUMER_TRYON' },
        select: TRYON_JOB_SELECT,
      });
  }

  /** Try-ons of the buyer's linked shopper sessions, newest first (M2.6 try-on history). */
  async tryonsOfSessions(sessionIds: readonly string[], limit: number): Promise<TryonJobRow[]> {
    if (sessionIds.length === 0) return [];
    return this.prisma
      .unscoped("try-on history: the buyer's own linked shopper sessions, all shops (M2.6)")
      .job.findMany({
        where: { shopperSessionId: { in: [...sessionIds] }, type: 'CONSUMER_TRYON' },
        select: TRYON_JOB_SELECT,
        orderBy: { createdAt: 'desc' },
        take: limit,
      });
  }

  /** Try-ons of a session today (Tehran), all shops; failed ones are free and not counted. */
  async tryonsToday(sessionId: string, productId?: string): Promise<number> {
    return this.prisma
      .unscoped('daily try-on limit of one shopper session (docs/04 §4)')
      .job.count({
        where: {
          shopperSessionId: sessionId,
          type: 'CONSUMER_TRYON',
          createdAt: { gte: tehranDayStart() },
          status: { notIn: ['FAILED', 'CANCELED'] },
          ...(productId ? { input: { path: ['tryon', 'productId'], equals: productId } } : {}),
        },
      });
  }

  /** Try-ons of a shop since `since` (monthly cap and the seller's usage). */
  tryonsSince(tx: TenantTx, shopId: string, since: Date): Promise<number> {
    return tx.job.count({
      where: {
        shopId,
        type: 'CONSUMER_TRYON',
        createdAt: { gte: since },
        status: { notIn: ['FAILED', 'CANCELED'] },
      },
    });
  }

  /** M2.8 insights: try-ons of a shop started and delivered in [from, to), and per Tehran day. */
  async tryonStats(
    shopId: string,
    from: Date,
    to: Date,
  ): Promise<{ started: number; delivered: number; daily: Map<string, number> }> {
    return this.prisma.forShop(shopId, async (tx) => {
      const base = { shopId, type: 'CONSUMER_TRYON' as const };
      const [started, delivered, days] = await Promise.all([
        tx.job.count({ where: { ...base, createdAt: { gte: from, lt: to } } }),
        tx.job.count({ where: { ...base, deliveredAt: { gte: from, lt: to } } }),
        tx.$queryRaw<{ day: string; n: bigint }[]>`
          SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD') AS day,
                 count(*) AS n
          FROM jobs
          WHERE "shopId" = ${shopId} AND type = 'CONSUMER_TRYON'
            AND "createdAt" >= ${from} AND "createdAt" < ${to}
          GROUP BY 1`,
      ]);
      return { started, delivered, daily: new Map(days.map((d) => [d.day, Number(d.n)])) };
    });
  }

  /** Delivered try-ons of one product (the count the seller may show, M1.9 task 1). */
  tryonsOfProduct(tx: TenantTx, shopId: string, productId: string): Promise<number> {
    return tx.job.count({
      where: {
        shopId,
        type: 'CONSUMER_TRYON',
        deliveredAt: { not: null },
        input: { path: ['tryon', 'productId'], equals: productId },
      },
    });
  }

  /** Output keys of the check jobs of one shopper photo (removed with the photo, rule 7). */
  async photoCheckOutputs(tx: TenantTx, shopId: string, photoId: string): Promise<string[]> {
    const rows = await tx.job.findMany({
      where: {
        shopId,
        type: 'SHOPPER_PHOTO_CHECK',
        input: { path: ['photoId'], equals: photoId },
      },
      select: { outputKeys: true },
    });
    return rows.flatMap((r) => r.outputKeys);
  }

  /** Try-on jobs made with one shopper photo (its "delete my photo" removes their results). */
  async tryonsOfPhoto(tx: TenantTx, shopId: string, photoId: string): Promise<string[]> {
    const rows = await tx.job.findMany({
      where: {
        shopId,
        type: 'CONSUMER_TRYON',
        input: { path: ['tryon', 'photoId'], equals: photoId },
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  /** Median seconds from creation to finish of the last 20 try-ons (step 4 estimate). */
  async tryonMedianSeconds(): Promise<number | null> {
    const rows = await this.prisma
      .unscoped('try-on duration estimate: timings only, no ids or inputs')
      .job.findMany({
        where: { type: 'CONSUMER_TRYON', status: 'SUCCEEDED', finishedAt: { not: null } },
        orderBy: { finishedAt: 'desc' },
        take: 20,
        select: { createdAt: true, finishedAt: true },
      });
    const secs = rows
      .map((r) => ((r.finishedAt?.getTime() ?? 0) - r.createdAt.getTime()) / 1000)
      .filter((v) => v > 0)
      .sort((a, b) => a - b);
    if (secs.length === 0) return null;
    return Math.round(secs[Math.floor(secs.length / 2)] ?? 0);
  }

  // ---------- retention (M1.13 task 4, Q161) ----------

  /**
   * Finished shopper try-ons older than `finishedBefore` that still hold output files (job keys
   * or a trace output key).
   */
  async tryonOutputsDue(
    finishedBefore: Date,
    limit = 500,
  ): Promise<{ id: string; shopId: string; finishedAt: Date }[]> {
    return this.prisma.unscoped('retention: try-on outputs across shops').$queryRaw<
      { id: string; shopId: string; finishedAt: Date }[]
    >`
      SELECT j."id", j."shopId", j."finishedAt" FROM jobs j
      WHERE j."type" = 'CONSUMER_TRYON' AND j."finishedAt" < ${finishedBefore}
        AND (cardinality(j."outputKeys") > 0 OR EXISTS (
          SELECT 1 FROM generation_traces t WHERE t."jobId" = j."id" AND t."outputKey" IS NOT NULL))
      ORDER BY j."finishedAt" ASC
      LIMIT ${limit}`;
  }

  /**
   * Forgets a try-on's output files once deleted from storage: job keys, the output list in
   * `qc` and the traces' output keys. The text trace and the QC scores stay (docs/06 §4).
   */
  async markOutputsPurged(shopId: string, jobId: string): Promise<void> {
    await this.prisma.forShop(shopId, async (tx) => {
      const job = await tx.job.findFirst({
        where: { id: jobId, shopId },
        select: { qc: true, input: true },
      });
      const qc = job?.qc;
      const cleaned =
        qc && typeof qc === 'object' && !Array.isArray(qc)
          ? { ...(qc as Record<string, unknown>), outputs: [] }
          : qc;
      // M3.2 (ADR 0030): the height a shopper typed for a try-on of their own photo is a body
      // measurement; it goes with the photo and its results.
      const input = job?.input;
      const scrub = shopperHeightOf(input);
      await tx.job.update({
        where: { id: jobId, shopId },
        data: {
          outputKeys: [],
          ...(cleaned ? { qc: cleaned as Prisma.InputJsonValue } : {}),
          ...(scrub ? { input: withoutHeight(input) as Prisma.InputJsonValue } : {}),
        },
      });
      await tx.generationTrace.updateMany({
        where: { jobId, shopId },
        data: { outputKey: null },
      });
      if (scrub) {
        const traces = await tx.generationTrace.findMany({
          where: { jobId, shopId },
          select: { id: true, structuredInput: true },
        });
        for (const tr of traces) {
          await tx.generationTrace.update({
            where: { id: tr.id },
            data: {
              structuredInput: {
                ...(tr.structuredInput as Record<string, unknown>),
                modelHeightCm: null,
              },
            },
          });
        }
      }
    });
  }

  // ---------- alert metrics (M1.13 task 10, docs/06 §9) ----------

  /** QC acceptance per adapter: the last day against the seven days before it. */
  async adapterAcceptance(now: Date): Promise<
    {
      adapter: string;
      recentTotal: number;
      recentPass: number;
      baseTotal: number;
      basePass: number;
    }[]
  > {
    const day = new Date(now.getTime() - 86_400_000);
    const week = new Date(day.getTime() - 7 * 86_400_000);
    const rows = await this.prisma.unscoped('alerts: QC acceptance per adapter').$queryRaw<
      { adapter: string; rt: bigint; rp: bigint; bt: bigint; bp: bigint }[]
    >`
      SELECT "adapter",
        count(*) FILTER (WHERE "createdAt" >= ${day}) AS rt,
        count(*) FILTER (WHERE "createdAt" >= ${day} AND "finalVerdict" = 'PASS') AS rp,
        count(*) FILTER (WHERE "createdAt" < ${day}) AS bt,
        count(*) FILTER (WHERE "createdAt" < ${day} AND "finalVerdict" = 'PASS') AS bp
      FROM generation_traces WHERE "createdAt" >= ${week} AND "createdAt" < ${now}
      GROUP BY "adapter"`;
    return rows.map((r) => ({
      adapter: r.adapter,
      recentTotal: Number(r.rt),
      recentPass: Number(r.rp),
      baseTotal: Number(r.bt),
      basePass: Number(r.bp),
    }));
  }

  /** Fallback reasons: count in the last day and in the seven days before it. */
  async fallbackReasonCounts(
    now: Date,
  ): Promise<{ reason: string; recent: number; base: number }[]> {
    const day = new Date(now.getTime() - 86_400_000);
    const week = new Date(day.getTime() - 7 * 86_400_000);
    const rows = await this.prisma.unscoped('alerts: fallback reasons').$queryRaw<
      { reason: string; recent: bigint; base: bigint }[]
    >`
      SELECT "fallbackReason" AS reason,
        count(*) FILTER (WHERE "createdAt" >= ${day}) AS recent,
        count(*) FILTER (WHERE "createdAt" < ${day}) AS base
      FROM generation_traces
      WHERE "fallbackReason" IS NOT NULL AND "createdAt" >= ${week} AND "createdAt" < ${now}
      GROUP BY 1`;
    return rows.map((r) => ({ reason: r.reason, recent: Number(r.recent), base: Number(r.base) }));
  }

  /**
   * USD provider cost per QC-passed image, last day against the seven days before (docs/06 §9).
   * Other cost units (tokens, image counts) are not comparable and are left out.
   */
  async costPerApproved(now: Date): Promise<{ recent: number | null; base: number | null }> {
    const day = new Date(now.getTime() - 86_400_000);
    const week = new Date(day.getTime() - 7 * 86_400_000);
    const rows = await this.prisma.unscoped('alerts: cost per approved image').$queryRaw<
      { rc: string | null; rp: bigint; bc: string | null; bp: bigint }[]
    >`
      SELECT
        sum("providerCost") FILTER (WHERE "createdAt" >= ${day})::text AS rc,
        count(*) FILTER (WHERE "createdAt" >= ${day} AND "finalVerdict" = 'PASS') AS rp,
        sum("providerCost") FILTER (WHERE "createdAt" < ${day})::text AS bc,
        count(*) FILTER (WHERE "createdAt" < ${day} AND "finalVerdict" = 'PASS') AS bp
      FROM generation_traces
      WHERE "providerCostUnit" = 'usd' AND "createdAt" >= ${week} AND "createdAt" < ${now}`;
    const r = rows[0];
    const per = (cost: string | null, n: bigint) =>
      cost !== null && n > 0n ? Number(cost) / Number(n) : null;
    return { recent: r ? per(r.rc, r.rp) : null, base: r ? per(r.bc, r.bp) : null };
  }

  /** Queued jobs and the age of the oldest one (docs/06 §9). */
  async queueState(now: Date): Promise<{ queued: number; oldestMinutes: number }> {
    const rows = await this.prisma.unscoped('alerts: queue length').$queryRaw<
      { n: bigint; oldest: Date | null }[]
    >`SELECT count(*) AS n, min("createdAt") AS oldest FROM jobs WHERE "status" = 'QUEUED'`;
    const r = rows[0];
    const oldest = r?.oldest ? (now.getTime() - r.oldest.getTime()) / 60_000 : 0;
    return { queued: Number(r?.n ?? 0n), oldestMinutes: Math.max(0, oldest) };
  }
}

/** A try-on of the shopper's own photo with a height they typed (M3.2): that height is personal. */
function shopperHeightOf(input: unknown): boolean {
  const i = input as {
    structured?: { modelHeightCm?: unknown };
    tryon?: { photoId?: unknown };
  } | null;
  return typeof i?.tryon?.photoId === 'string' && typeof i.structured?.modelHeightCm === 'number';
}

function withoutHeight(input: unknown): unknown {
  const i = input as { structured: Record<string, unknown> };
  return { ...i, structured: { ...i.structured, modelHeightCm: null } };
}

/** M4.1: job types whose outputs are the seller's own product imagery (no shopper in them). */
export const TRAINING_JOB_TYPES: readonly string[] = [
  'STUDIO_DRESS',
  'STUDIO_PRODUCT_SHOT',
  'STUDIO_MODEL_CREATE',
  'PHOTOSHOOT_SHOT',
  'STUDIO_GARMENT_EXTRACT',
  'STUDIO_RESTYLE',
  'STUDIO_RACK',
];

/** Pure rule of `trainingEligible`: a seller type, and no person or persona reference. */
export function trainingEligibleJob(type: string, input: unknown): boolean {
  if (!TRAINING_JOB_TYPES.includes(type)) return false;
  const refs = z
    .object({ refs: z.array(z.object({ role: z.string() })).default([]) })
    .safeParse(input);
  if (!refs.success) return false;
  return refs.data.refs.every((r) => r.role !== 'PERSON' && r.role !== 'PERSONA');
}
