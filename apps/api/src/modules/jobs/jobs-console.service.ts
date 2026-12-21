import { Inject, Injectable } from '@nestjs/common';
import {
  type AdminCosts,
  type AdminTrace,
  type EvalAnswers,
  FINAL_JOB_STATUSES,
  type JobStatus,
  type QcMetrics,
  type QualityFailuresQuery,
  evalAnswersSchema,
  jobStatusSchema,
  qcCheckSchema,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { AuditService } from '../audit';
import { parseOutputs } from './jobs.service';

/** Jobs a console re-run may repeat (Q144): never a shopper try-on (rule 7) nor image processing. */
const NOT_RERUNNABLE = new Set(['CONSUMER_TRYON', 'MEDIA_PROCESS']);
/**
 * Jobs that appear in human review (docs/06 §5, Q145): studio and photoshoot outputs only. Never a
 * shopper try-on (rule 7) nor an identity pack (persona consent photos).
 */
export const REVIEWABLE_TYPES = [
  'STUDIO_DRESS',
  'STUDIO_PRODUCT_SHOT',
  'STUDIO_GARMENT_EXTRACT',
  'STUDIO_RESTYLE',
  'STUDIO_RACK',
  'STUDIO_MODEL_CREATE',
  'PHOTOSHOOT_SHOT',
] as const;
const REVIEWABLE: ReadonlySet<string> = new Set(REVIEWABLE_TYPES);
const PAGE = 50;
const RERUN_PREFIX = 'rerun:';
const TEHRAN_OFFSET = "interval '3 hours 30 minutes'"; // Iran has no DST since 2022 (Q124)

/** ADR 0080: one provider call, as the cost report reads it. */
export interface TraceCost {
  jobId: string;
  shopId: string;
  type: string;
  adapter: string;
  providerModel: string;
  /** "usd" (cost is dollars), "images" (cost counts images) or null (no cost reported). */
  unit: string | null;
  cost: string | null;
  /** The call returned an image that was kept. */
  delivered: boolean;
  createdAt: Date;
}

export interface QualityFailureRow {
  id: string;
  jobId: string;
  shopId: string;
  jobType: string;
  jobStatus: string;
  adapter: string;
  promptVersion: string | null;
  experimentKey: string | null;
  category: string | null;
  finalVerdict: string;
  fallbackReason: string | null;
  createdAt: Date;
}

export interface EvalSnapshot {
  id: string;
  shopId: string;
  type: string;
  status: string;
  errorCode: string | null;
  input: Prisma.JsonValue;
  attempts: {
    adapter: string;
    providerModel: string;
    promptVersion: string | null;
    routerConfigVersion: string;
    qcConfigVersion: string;
    finalVerdict: string;
    fallbackReason: string | null;
    structuredInput: Prisma.JsonValue;
  }[];
}

export interface ConsoleJobRow {
  id: string;
  shopId: string;
  type: string;
  status: JobStatus;
  provider: string | null;
  providerModel: string | null;
  costCredits: number;
  attempts: number;
  errorCode: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface ConsoleJobDetail extends ConsoleJobRow {
  input: unknown;
  traces: AdminTrace[];
  canRerun: boolean;
  rerunOf: string | null;
  /** Unsigned keys; the console controller signs them (never for a shopper try-on). */
  outputKeys: string[];
}

export interface ReviewCandidate {
  jobId: string;
  shopId: string;
  type: string;
  adapter: string | null;
  qcConfigVersion: string | null;
  finalVerdict: string | null;
  outputKeys: string[];
  createdAt: string;
}

export interface CostCell {
  day: string;
  adapter: string;
  usd: string;
  attempts: number;
  passed: number;
}

const ROW_SELECT = {
  id: true,
  shopId: true,
  type: true,
  status: true,
  provider: true,
  providerModel: true,
  costCredits: true,
  attempts: true,
  errorCode: true,
  createdAt: true,
  finishedAt: true,
} as const;

type RowOf = Prisma.JobGetPayload<{ select: typeof ROW_SELECT }>;

function row(j: RowOf): ConsoleJobRow {
  return {
    ...j,
    status: jobStatusSchema.parse(j.status),
    createdAt: j.createdAt.toISOString(),
    finishedAt: j.finishedAt?.toISOString() ?? null,
  };
}

/** Sums by adapter over the daily cells: cost per PASS image and accept rate (M1.11 costs). */
export function costsByAdapter(cells: CostCell[]): AdminCosts['byAdapter'] {
  const by = new Map<string, { micro: bigint; attempts: number; passed: number }>();
  for (const c of cells) {
    const acc = by.get(c.adapter) ?? { micro: 0n, attempts: 0, passed: 0 };
    acc.micro += toMicro(c.usd);
    acc.attempts += c.attempts;
    acc.passed += c.passed;
    by.set(c.adapter, acc);
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([adapter, a]) => ({
      adapter,
      usd: fromMicro(a.micro),
      attempts: a.attempts,
      passed: a.passed,
      usdPerPassed: a.passed > 0 ? fromMicro(a.micro / BigInt(a.passed)) : null,
      acceptRate: a.attempts > 0 ? a.passed / a.attempts : 0,
    }));
}

/** USD with 4 decimals (Decimal(10,4)) as an integer of 1/10000 dollars: no float for money. */
function toMicro(usd: string): bigint {
  const [whole = '0', frac = ''] = usd.split('.');
  const sign = whole.startsWith('-') ? -1n : 1n;
  return (
    sign *
    (BigInt(whole.replace('-', '') || '0') * 10000n + BigInt(frac.padEnd(4, '0').slice(0, 4)))
  );
}
function fromMicro(m: bigint): string {
  const sign = m < 0n ? '-' : '';
  const abs = m < 0n ? -m : m;
  return `${sign}${(abs / 10000n).toString()}.${(abs % 10000n).toString().padStart(4, '0')}`;
}

/**
 * QC precision and recall against human review (docs/06 §5): the QC verdict PASS is the positive
 * prediction, the reviewer's `publishable` the truth; per adapter and QC version.
 */
export function qcMetrics(
  labels: {
    adapter: string;
    qcConfigVersion: string;
    finalVerdict: string;
    publishable: boolean;
  }[],
): QcMetrics['rows'] {
  const by = new Map<
    string,
    { adapter: string; qc: string; tp: number; fp: number; fn: number; n: number }
  >();
  for (const l of labels) {
    const key = `${l.adapter}\u0000${l.qcConfigVersion}`;
    const acc = by.get(key) ?? {
      adapter: l.adapter,
      qc: l.qcConfigVersion,
      tp: 0,
      fp: 0,
      fn: 0,
      n: 0,
    };
    const predicted = l.finalVerdict === 'PASS';
    acc.n += 1;
    if (predicted && l.publishable) acc.tp += 1;
    else if (predicted) acc.fp += 1;
    else if (l.publishable) acc.fn += 1;
    by.set(key, acc);
  }
  return [...by.values()]
    .sort((a, b) => a.adapter.localeCompare(b.adapter) || a.qc.localeCompare(b.qc))
    .map((a) => ({
      adapter: a.adapter,
      qcConfigVersion: a.qc,
      labeled: a.n,
      truePositive: a.tp,
      falsePositive: a.fp,
      falseNegative: a.fn,
      precision: a.tp + a.fp > 0 ? a.tp / (a.tp + a.fp) : null,
      recall: a.tp + a.fn > 0 ? a.tp / (a.tp + a.fn) : null,
    }));
}

const qcResultsSchema = z.array(qcCheckSchema).catch([]);

/**
 * Platform-wide job reads and changes for the central console (M1.11 §5). Guarded by the admin
 * module; every query here crosses shops on purpose, so it uses the unscoped client, and every
 * write runs in the job's own shop transaction (RLS).
 */
@Injectable()
export class JobsConsoleService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.unscoped('console: jobs across shops (M1.11)');
  }

  async list(f: {
    status?: JobStatus;
    type?: string;
    provider?: string;
    shopId?: string;
    cursor?: string;
  }): Promise<{ items: ConsoleJobRow[]; nextCursor: string | null }> {
    const rows = await this.db.job.findMany({
      where: {
        ...(f.status ? { status: f.status } : {}),
        ...(f.type ? { type: f.type as never } : {}),
        ...(f.provider ? { provider: f.provider } : {}),
        ...(f.shopId ? { shopId: f.shopId } : {}),
      },
      select: ROW_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE + 1,
      ...(f.cursor ? { cursor: { id: f.cursor }, skip: 1 } : {}),
    });
    const items = rows.slice(0, PAGE).map(row);
    return { items, nextCursor: rows.length > PAGE ? (items.at(-1)?.id ?? null) : null };
  }

  async detail(jobId: string): Promise<ConsoleJobDetail> {
    const job = await this.db.job.findUnique({
      where: { id: jobId },
      select: { ...ROW_SELECT, input: true, idempotencyKey: true, qc: true },
    });
    if (!job) throw new DomainError('JOB_NOT_FOUND');
    const traces = await this.db.generationTrace.findMany({
      where: { jobId, shopId: job.shopId },
      orderBy: { attempt: 'asc' },
    });
    const { input, idempotencyKey, qc, ...rest } = job;
    const prefix = `shops/${job.shopId}/jobs/${job.id}/`;
    return {
      ...row(rest),
      // A shopper try-on's input names the shopper photo: it stays out of the console (rule 7).
      input: job.type === 'CONSUMER_TRYON' ? null : input,
      traces: traces.map((t) => ({
        id: t.id,
        attempt: t.attempt,
        adapter: t.adapter,
        providerModel: t.providerModel,
        routerConfigVersion: t.routerConfigVersion,
        promptVersion: t.promptVersion,
        qcConfigVersion: t.qcConfigVersion,
        workerVersion: t.workerVersion,
        qcResults: qcResultsSchema.parse(t.qcResults),
        finalVerdict: t.finalVerdict,
        fallbackReason: t.fallbackReason,
        queueMs: t.queueMs,
        runMs: t.runMs,
        providerMs: t.providerMs,
        providerCost: t.providerCost?.toFixed(4) ?? null,
        providerCostUnit: t.providerCostUnit,
        experimentKey: t.experimentKey,
        createdAt: t.createdAt.toISOString(),
      })),
      // Output file keys of the job's own folder; the console signs them, never for a try-on.
      outputKeys:
        job.type === 'CONSUMER_TRYON'
          ? []
          : parseOutputs(qc)
              .map((o) => o.key)
              .filter((k) => k.startsWith(prefix) && !k.includes('..')),
      canRerun: !NOT_RERUNNABLE.has(job.type) && FINAL_JOB_STATUSES.includes(row(rest).status),
      rerunOf: idempotencyKey?.startsWith(RERUN_PREFIX)
        ? (idempotencyKey.slice(RERUN_PREFIX.length).split(':')[0] ?? null)
        : null,
    };
  }

  /**
   * Re-runs a finished job (Q144): a new job of the same shop with the same input, cost 0 and no
   * reservation (the platform pays), created by the admin, idempotency key `rerun:<jobId>:<n>`.
   */
  async rerun(jobId: string, adminUserId: string): Promise<{ jobId: string; shopId: string }> {
    const source = await this.db.job.findUnique({
      where: { id: jobId },
      select: { shopId: true, type: true, status: true, input: true },
    });
    if (!source) throw new DomainError('JOB_NOT_FOUND');
    if (NOT_RERUNNABLE.has(source.type) || !FINAL_JOB_STATUSES.includes(source.status)) {
      throw new DomainError('JOB_NOT_RERUNNABLE');
    }
    const { shopId } = source;
    return this.prisma.forShop(shopId, async (tx) => {
      // Serialise re-runs of one job so `n` is unique.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`rerun:${jobId}`}))`;
      const n =
        (await tx.job.count({
          where: { shopId, idempotencyKey: { startsWith: `${RERUN_PREFIX}${jobId}:` } },
        })) + 1;
      const created = await tx.job.create({
        data: {
          shopId,
          type: source.type,
          input: source.input as Prisma.InputJsonValue,
          costCredits: 0,
          idempotencyKey: `${RERUN_PREFIX}${jobId}:${String(n)}`,
          createdByUserId: adminUserId,
        },
        select: { id: true },
      });
      await this.audit.record(
        {
          actorUserId: adminUserId,
          shopId,
          action: 'JOB_RERUN',
          targetType: 'job',
          targetId: jobId,
          meta: { newJobId: created.id, n },
        },
        tx,
      );
      return { jobId: created.id, shopId };
    });
  }

  /**
   * Provider cost, attempts and PASS attempts per Tehran day and adapter, from GenerationTrace.
   * Only costs reported in dollars are summed: APINEX reports image counts and chat routes token
   * counts, which are not dollars (their rial cost is the ADR 0080 report's).
   */
  async costCells(from: Date, to: Date): Promise<CostCell[]> {
    const rows = await this.db.$queryRawUnsafe<
      { day: string; adapter: string; usd: string | null; attempts: bigint; passed: bigint }[]
    >(
      `SELECT to_char(("createdAt" + ${TEHRAN_OFFSET})::date, 'YYYY-MM-DD') AS day,
              adapter,
              COALESCE(SUM("providerCost") FILTER (WHERE lower("providerCostUnit") = 'usd'), 0)::text AS usd,
              COUNT(*) AS attempts,
              COUNT(*) FILTER (WHERE "finalVerdict" = 'PASS') AS passed
         FROM generation_traces
        WHERE "createdAt" >= $1 AND "createdAt" < $2
        GROUP BY 1, 2
        ORDER BY 1, 2`,
      from,
      to,
    );
    return rows.map((r) => ({
      day: r.day,
      adapter: r.adapter,
      usd: fromMicro(toMicro(r.usd ?? '0')),
      attempts: Number(r.attempts),
      passed: Number(r.passed),
    }));
  }

  /**
   * ADR 0080: every provider call of the window (optionally one shop), with its job's type, for
   * the SUPER_ADMIN cost report. Read only; no tenant data beyond ids and counts.
   */
  async traceCosts(from: Date, to: Date, shopId: string | null): Promise<TraceCost[]> {
    const rows = await this.db.$queryRaw<
      {
        jobId: string;
        shopId: string;
        type: string;
        adapter: string;
        providerModel: string;
        unit: string | null;
        cost: string | null;
        delivered: boolean;
        createdAt: Date;
      }[]
    >`
      SELECT t."jobId", t."shopId", j.type::text AS type, t.adapter, t."providerModel",
             t."providerCostUnit" AS unit, t."providerCost"::text AS cost,
             (t."outputKey" IS NOT NULL) AS delivered, t."createdAt"
        FROM generation_traces t
        JOIN jobs j ON j.id = t."jobId" AND j."shopId" = t."shopId"
       WHERE t."createdAt" >= ${from} AND t."createdAt" < ${to}
         AND (${shopId}::text IS NULL OR t."shopId" = ${shopId})
       ORDER BY t."createdAt"`;
    return rows;
  }

  /**
   * Finished studio and photoshoot jobs this reviewer has not labeled yet, oldest first. Never a
   * shopper try-on (rule 7, Q145): the type filter is the only source of the queue.
   */
  async reviewQueue(
    reviewerId: string,
    limit: number,
  ): Promise<{ items: ReviewCandidate[]; remaining: number }> {
    const where: Prisma.JobWhereInput = {
      type: { in: [...REVIEWABLE_TYPES] },
      status: { in: ['SUCCEEDED', 'NEEDS_REVIEW'] },
      evalLabels: { none: { reviewerId } },
    };
    const [jobs, remaining] = await Promise.all([
      this.db.job.findMany({
        where,
        select: { id: true, shopId: true, type: true, qc: true, createdAt: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: limit,
      }),
      this.db.job.count({ where }),
    ]);
    const last = await this.lastTraces(jobs.map((j) => j.id));
    return {
      remaining,
      items: jobs.map((j) => {
        const t = last.get(j.id);
        const prefix = `shops/${j.shopId}/jobs/${j.id}/`;
        return {
          jobId: j.id,
          shopId: j.shopId,
          type: j.type,
          adapter: t?.adapter ?? null,
          qcConfigVersion: t?.qcConfigVersion ?? null,
          finalVerdict: t?.finalVerdict ?? null,
          // Only keys under the job's own prefix (same rule as the generated media rows).
          outputKeys: parseOutputs(j.qc)
            .map((o) => o.key)
            .filter((k) => k.startsWith(prefix) && !k.includes('..')),
          createdAt: j.createdAt.toISOString(),
        };
      }),
    };
  }

  /** Records (or replaces) this reviewer's label of a job; audited as EVAL_LABELED. */
  async label(jobId: string, reviewerId: string, answers: EvalAnswers): Promise<{ id: string }> {
    const job = await this.db.job.findUnique({
      where: { id: jobId },
      select: { shopId: true, type: true, status: true },
    });
    if (!job || !REVIEWABLE.has(job.type) || !['SUCCEEDED', 'NEEDS_REVIEW'].includes(job.status)) {
      throw new DomainError('JOB_NOT_FOUND');
    }
    const { shopId } = job;
    const parsed = evalAnswersSchema.parse(answers);
    return this.prisma.forShop(shopId, async (tx) => {
      const saved = await tx.evalLabel.upsert({
        where: { jobId_reviewerId: { jobId, reviewerId }, shopId },
        create: { shopId, jobId, reviewerId, answers: parsed },
        update: { answers: parsed },
        select: { id: true },
      });
      await this.audit.record(
        {
          actorUserId: reviewerId,
          shopId,
          action: 'EVAL_LABELED',
          targetType: 'job',
          targetId: jobId,
          meta: { publishable: parsed.publishable },
        },
        tx,
      );
      return saved;
    });
  }

  /** Every label with the final trace of its job (QC precision and recall). */
  async labeledVerdicts(): Promise<
    { adapter: string; qcConfigVersion: string; finalVerdict: string; publishable: boolean }[]
  > {
    const labels = await this.db.evalLabel.findMany({ select: { jobId: true, answers: true } });
    const last = await this.lastTraces([...new Set(labels.map((l) => l.jobId))]);
    const out: {
      adapter: string;
      qcConfigVersion: string;
      finalVerdict: string;
      publishable: boolean;
    }[] = [];
    for (const l of labels) {
      const t = last.get(l.jobId);
      const a = evalAnswersSchema.safeParse(l.answers);
      if (t && a.success) {
        out.push({
          adapter: t.adapter,
          qcConfigVersion: t.qcConfigVersion,
          finalVerdict: t.finalVerdict,
          publishable: a.data.publishable,
        });
      }
    }
    return out;
  }

  /** Config versions seen in traces, newest first (settings page: shown only, rule 12). */
  async configVersions(): Promise<
    {
      routerConfigVersion: string;
      qcConfigVersion: string;
      promptVersion: string | null;
      lastSeenAt: string;
    }[]
  > {
    const rows = await this.db.generationTrace.groupBy({
      by: ['routerConfigVersion', 'qcConfigVersion', 'promptVersion'],
      _max: { createdAt: true },
      orderBy: { _max: { createdAt: 'desc' } },
      take: 20,
    });
    return rows.map((r) => ({
      routerConfigVersion: r.routerConfigVersion,
      qcConfigVersion: r.qcConfigVersion,
      promptVersion: r.promptVersion,
      lastSeenAt: (r._max.createdAt ?? new Date(0)).toISOString(),
    }));
  }

  private async lastTraces(
    jobIds: string[],
  ): Promise<Map<string, { adapter: string; qcConfigVersion: string; finalVerdict: string }>> {
    if (jobIds.length === 0) return new Map();
    const traces = await this.db.generationTrace.findMany({
      where: { jobId: { in: jobIds } },
      select: {
        jobId: true,
        attempt: true,
        adapter: true,
        qcConfigVersion: true,
        finalVerdict: true,
      },
      orderBy: { attempt: 'asc' },
    });
    return new Map(traces.map((t) => [t.jobId, t]));
  }

  // ---------- quality console (M1.13 task 7, docs/06 §8) ----------

  /**
   * Attempts that did not pass (QC verdict, fallback) or whose job got a negative feedback (a
   * reason code or a rating of 2 or less), newest first. The `feedback` table is only read here,
   * as a reporting join (ADR 0017); it is written only by FeedbackService.
   */
  async qualityFailures(q: QualityFailuresQuery, limit: number): Promise<QualityFailureRow[]> {
    const where: Prisma.Sql[] = [
      Prisma.sql`(t."finalVerdict" <> 'PASS' OR t."fallbackReason" IS NOT NULL OR EXISTS (
        SELECT 1 FROM feedback f WHERE f."jobId" = t."jobId"
          AND (cardinality(f."reasons") > 0 OR f."rating" <= 2)))`,
    ];
    if (q.reason) {
      where.push(Prisma.sql`(t."fallbackReason" = ${q.reason} OR t."finalVerdict" = ${q.reason}
        OR j."errorCode" = ${q.reason} OR EXISTS (
          SELECT 1 FROM feedback f WHERE f."jobId" = t."jobId" AND ${q.reason} = ANY(f."reasons")))`);
    }
    if (q.category) {
      where.push(Prisma.sql`t."structuredInput" -> 'structured' ->> 'category' = ${q.category}`);
    }
    if (q.adapter) where.push(Prisma.sql`t."adapter" = ${q.adapter}`);
    if (q.promptVersion) where.push(Prisma.sql`t."promptVersion" = ${q.promptVersion}`);
    if (q.experimentKey) where.push(Prisma.sql`t."experimentKey" = ${q.experimentKey}`);
    if (q.from) where.push(Prisma.sql`t."createdAt" >= ${new Date(q.from)}`);
    if (q.to) where.push(Prisma.sql`t."createdAt" < ${new Date(q.to)}`);
    if (q.cursor) {
      where.push(Prisma.sql`(t."createdAt", t."id") < (
        SELECT c."createdAt", c."id" FROM generation_traces c WHERE c."id" = ${q.cursor})`);
    }
    return this.db.$queryRaw<QualityFailureRow[]>`
      SELECT t."id", t."jobId", t."shopId", j."type"::text AS "jobType",
             j."status"::text AS "jobStatus", t."adapter", t."promptVersion", t."experimentKey",
             t."structuredInput" -> 'structured' ->> 'category' AS "category",
             t."finalVerdict", t."fallbackReason", t."createdAt"
      FROM generation_traces t JOIN jobs j ON j."id" = t."jobId"
      WHERE ${Prisma.join(where, ' AND ')}
      ORDER BY t."createdAt" DESC, t."id" DESC
      LIMIT ${limit}`;
  }

  /** Distinct trace values since a date, for the quality console's filter selects. */
  async qualityFacets(since: Date): Promise<{
    fallbacks: string[];
    categories: string[];
    adapters: string[];
    promptVersions: string[];
    experimentKeys: string[];
  }> {
    const distinct = async (column: Prisma.Sql) =>
      (
        await this.db.$queryRaw<{ v: string | null }[]>`
          SELECT DISTINCT ${column} AS v FROM generation_traces t WHERE t."createdAt" >= ${since}`
      )
        .flatMap((r) => (r.v ? [r.v] : []))
        .sort();
    const [fallbacks, categories, adapters, promptVersions, experimentKeys] = await Promise.all([
      distinct(Prisma.sql`t."fallbackReason"`),
      distinct(Prisma.sql`t."structuredInput" -> 'structured' ->> 'category'`),
      distinct(Prisma.sql`t."adapter"`),
      distinct(Prisma.sql`t."promptVersion"`),
      distinct(Prisma.sql`t."experimentKey"`),
    ]);
    return { fallbacks, categories, adapters, promptVersions, experimentKeys };
  }

  /** A job with the versions of its attempts: the manifest of an evaluation case (docs/06 §8). */
  async evalSnapshot(jobId: string): Promise<EvalSnapshot | null> {
    const job = await this.db.job.findUnique({
      where: { id: jobId },
      select: { id: true, shopId: true, type: true, status: true, input: true, errorCode: true },
    });
    if (!job) return null;
    const attempts = await this.db.generationTrace.findMany({
      where: { jobId: job.id, shopId: job.shopId },
      orderBy: { attempt: 'asc' },
      select: {
        adapter: true,
        providerModel: true,
        promptVersion: true,
        routerConfigVersion: true,
        qcConfigVersion: true,
        finalVerdict: true,
        fallbackReason: true,
        structuredInput: true,
      },
    });
    return { ...job, input: job.input ?? null, attempts };
  }
}
