import { Inject, Injectable } from '@nestjs/common';
import type {
  AddEvalCaseBody,
  QualityFailure,
  QualityFailures,
  QualityFailuresQuery,
} from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { AuditService } from '../audit';
import { type AdminRequestMeta, auditRequest } from '../credits';
import { FeedbackService } from '../feedback';
import { JobsConsoleService, REVIEWABLE_TYPES } from '../jobs';

const PAGE = 50;
const FACET_DAYS = 90;
/** Only studio and photoshoot jobs become evaluation cases; never a shopper try-on (Q158). */
const EVAL_TYPES = new Set<string>(REVIEWABLE_TYPES);

/**
 * Quality console (M1.13 task 7, docs/06 §8): failed or rejected AI attempts with their reasons,
 * and the evaluation set built from them. The admin module owns `eval_cases` and `eval_runs`;
 * jobs and traces are read through JobsConsoleService, feedback through FeedbackService
 * (CLAUDE.md rule 2, ADR 0017).
 */
@Injectable()
export class AdminQualityService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JobsConsoleService) private readonly jobs: JobsConsoleService,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.unscoped('console: evaluation set across shops (M1.13)');
  }

  /** One row per attempt that did not pass or whose job got a negative feedback, newest first. */
  async failures(q: QualityFailuresQuery): Promise<QualityFailures> {
    const rows = await this.jobs.qualityFailures(q, PAGE + 1);
    const page = rows.slice(0, PAGE);
    const feedback = await this.feedback.forJobs([...new Set(page.map((r) => r.jobId))]);
    const items: QualityFailure[] = page.map((r) => {
      const fb = feedback.get(r.jobId) ?? [];
      return {
        ...r,
        feedbackReasons: [...new Set(fb.flatMap((f) => f.reasons))],
        rating: fb.find((f) => f.rating !== null)?.rating ?? null,
        canAddToEval: EVAL_TYPES.has(r.jobType),
        createdAt: r.createdAt.toISOString(),
      };
    });
    return {
      items,
      nextCursor: rows.length > PAGE ? (page.at(-1)?.id ?? null) : null,
      facets: await this.facets(),
    };
  }

  private async facets(): Promise<QualityFailures['facets']> {
    const since = new Date(Date.now() - FACET_DAYS * 86_400_000);
    const [traces, feedbackReasons] = await Promise.all([
      this.jobs.qualityFacets(since),
      this.feedback.reasonCodes(since),
    ]);
    return {
      reasons: [...new Set([...traces.fallbacks, ...feedbackReasons, 'FAIL', 'BORDERLINE'])].sort(),
      categories: traces.categories,
      adapters: traces.adapters,
      promptVersions: traces.promptVersions,
      experimentKeys: traces.experimentKeys,
    };
  }

  /**
   * Adds a job to the evaluation set (docs/06 §8 step 2). Studio and photoshoot jobs only: a
   * shopper try-on never becomes a case, even with retain consent (rule 7, Q158). Idempotent per
   * job. The manifest keeps the shop's own file keys and the versions that produced the result.
   */
  async addEvalCase(
    body: AddEvalCaseBody,
    adminUserId: string,
    meta: AdminRequestMeta,
  ): Promise<{ id: string; source: 'FROM_FEEDBACK' | 'FROM_REJECT' | 'GOLDEN' }> {
    const job = await this.jobs.evalSnapshot(body.jobId);
    if (!job) throw new DomainError('JOB_NOT_FOUND');
    if (!EVAL_TYPES.has(job.type)) throw new DomainError('EVAL_CASE_NOT_ALLOWED');
    const existing = await this.db.evalCase.findFirst({
      where: { jobId: job.id },
      select: { id: true, source: true },
    });
    if (existing) return { id: existing.id, source: existing.source as 'FROM_FEEDBACK' };
    const feedback = await this.feedback.forJobs([job.id]);
    const reasons = [...new Set((feedback.get(job.id) ?? []).flatMap((f) => f.reasons))];
    const source = reasons.length > 0 ? 'FROM_FEEDBACK' : 'FROM_REJECT';
    const created = await this.db.evalCase.create({
      data: {
        source,
        jobId: job.id,
        tags: [...new Set(body.tags)],
        manifest: {
          shopId: job.shopId,
          jobType: job.type,
          status: job.status,
          errorCode: job.errorCode,
          input: job.input,
          feedbackReasons: reasons,
          attempts: job.attempts,
        },
      },
      select: { id: true },
    });
    await this.audit.record({
      actorUserId: adminUserId,
      shopId: job.shopId,
      action: 'EVAL_CASE_ADDED',
      targetType: 'Job',
      targetId: job.id,
      meta: { ...auditRequest(meta), evalCaseId: created.id, source, tags: body.tags },
    });
    return { id: created.id, source };
  }

  async evalCaseOf(jobId: string): Promise<string | null> {
    const row = await this.db.evalCase.findFirst({ where: { jobId }, select: { id: true } });
    return row?.id ?? null;
  }
}
