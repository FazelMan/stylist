import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  type AddEvalCaseBody,
  type AdminCosts,
  type AdminJobDetail,
  type AdminJobRow,
  type AdminSettings,
  type Features,
  type ProviderOverrides,
  type QcMetrics,
  type QualityFailures,
  type QualityFailuresQuery,
  type ReviewItem,
  addEvalCaseBody,
  adminPlansBody,
  createReportBody,
  evalLabelBody,
  featuresSchema,
  jobStatusSchema,
  providerOverridesSchema,
  qualityFailuresQuery,
  resolveReportBody,
} from '@stylist/contracts';
import type { Request } from 'express';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { FEATURES_KEY, FeaturesService } from '../../infra/features.service';
import { IdempotencyService } from '../../infra/idempotency.service';
import { SettingsService } from '../../infra/settings.service';
import { AuditService } from '../audit';
import { type AccessClaims, CurrentAuth } from '../auth';
import { BillingService } from '../billing';
import { auditRequest } from '../credits';
import { FeedbackService } from '../feedback';
import { JobsConsoleService, REVIEWABLE_TYPES, costsByAdapter, qcMetrics } from '../jobs';
import { ProductMediaService } from '../media';
import { ShopsService } from '../shops';
import { AdminQualityService } from './admin-quality.service';
import { TryonSessionService } from '../tryon';
import { AdminReportsService } from './admin-reports.service';
import { queryDate, requestMeta } from './admin-http';
import { AdminChange, AdminRead, SuperAdminOnly } from './admin.guards';

const DAY_MS = 86_400_000;
const MAX_COST_DAYS = 92;
const REVIEW_BATCH = 10;
export const PROVIDERS_KEY = 'ai.providers.overrides';
const ROUTING_KEY = 'ai.routing.overrides';
const JOB_TYPES = [
  'STUDIO_DRESS',
  'STUDIO_PRODUCT_SHOT',
  'STUDIO_GARMENT_EXTRACT',
  'STUDIO_RESTYLE',
  'STUDIO_RACK',
  'STUDIO_MODEL_CREATE',
  'CONSUMER_TRYON',
  'ENRICH_ATTRIBUTES',
  'PHOTOSHOOT_SHOT',
  'IDENTITY_PACK_CREATE',
  'MEDIA_PROCESS',
] as const;

/**
 * Jobs, costs, human review, abuse reports and settings of the central console (M1.11 §5).
 * Reads: SUPPORT and up; changes: SUPER_ADMIN with a step-up, each audited once.
 */
@Controller('v1/admin')
export class AdminOpsController {
  constructor(
    @Inject(JobsConsoleService) private readonly jobs: JobsConsoleService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(ProductMediaService) private readonly media: ProductMediaService,
    @Inject(AdminReportsService) private readonly reports: AdminReportsService,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
    @Inject(AdminQualityService) private readonly quality: AdminQualityService,
    @Inject(FeaturesService) private readonly featureFlags: FeaturesService,
  ) {}

  // ---------- jobs ----------

  @Get('jobs')
  @AdminRead()
  async listJobs(
    @Query('status') status?: string,
    @Query('type') type?: string,
    @Query('provider') provider?: string,
    @Query('shopId') shopId?: string,
    @Query('cursor') cursor?: string,
  ): Promise<{ items: AdminJobRow[]; nextCursor: string | null }> {
    const s = jobStatusSchema.safeParse(status);
    const page = await this.jobs.list({
      status: s.success ? s.data : undefined,
      type: JOB_TYPES.find((t) => t === type),
      provider: provider || undefined,
      shopId: shopId || undefined,
      cursor: cursor || undefined,
    });
    const names = await this.shops.namesOf([...new Set(page.items.map((j) => j.shopId))]);
    return {
      items: page.items.map((j) => ({ ...j, shopName: names.get(j.shopId)?.name ?? j.shopId })),
      nextCursor: page.nextCursor,
    };
  }

  @Get('jobs/:jobId')
  @AdminRead()
  async job(
    @CurrentAuth() auth: AccessClaims,
    @Param('jobId') jobId: string,
  ): Promise<AdminJobDetail> {
    const { outputKeys, ...job } = await this.jobs.detail(jobId);
    const [names, feedback, evalCaseId] = await Promise.all([
      this.shops.namesOf([job.shopId]),
      this.feedback.forJobs([job.id]),
      this.quality.evalCaseOf(job.id),
    ]);
    // The service never returns try-on keys; the check stays here too (rule 7).
    const outputs =
      job.type === 'CONSUMER_TRYON'
        ? []
        : await this.media.signedJobOutputs(job.shopId, job.id, outputKeys);
    if (outputs.length > 0) {
      await this.audit.record({
        actorUserId: auth.sub,
        shopId: job.shopId,
        action: 'ADMIN_PRIVATE_MEDIA_VIEWED',
        targetType: 'Job',
        targetId: job.id,
        meta: { files: outputs.length, purpose: 'job-detail' },
      });
    }
    return {
      ...job,
      shopName: names.get(job.shopId)?.name ?? job.shopId,
      outputs,
      feedback: feedback.get(job.id) ?? [],
      evalCaseId,
      canAddToEval: REVIEWABLE_TYPES.includes(job.type as never),
    };
  }

  /** A new job with the same input at no cost to the shop (Q144); audited as JOB_RERUN. */
  @Post('jobs/:jobId/rerun')
  @HttpCode(200)
  @AdminChange()
  rerun(
    @CurrentAuth() auth: AccessClaims,
    @Param('jobId') jobId: string,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<{ jobId: string }> {
    return this.idempotency.run(`admin.rerun:${auth.sub}`, key, { jobId }, async () => {
      const created = await this.jobs.rerun(jobId, auth.sub);
      return { jobId: created.jobId };
    });
  }

  // ---------- costs ----------

  @Get('costs')
  @AdminRead()
  async costs(@Query('from') from?: string, @Query('to') to?: string): Promise<AdminCosts> {
    const end = queryDate(to, new Date(), 'to');
    const start = queryDate(from, new Date(end.getTime() - 30 * DAY_MS), 'from');
    if (start >= end || end.getTime() - start.getTime() > MAX_COST_DAYS * DAY_MS) {
      throw new DomainError('VALIDATION_FAILED', { fields: ['from', 'to'] });
    }
    const byDay = await this.jobs.costCells(start, end);
    return {
      from: start.toISOString(),
      to: end.toISOString(),
      byDay,
      byAdapter: costsByAdapter(byDay),
    };
  }

  // ---------- human review (docs/06 §5, Q145) ----------

  /**
   * The next studio and photoshoot jobs this admin has not labeled, with 10-minute signed URLs.
   * Studio outputs are private shop files: each item shown is audited (Q145).
   */
  @Get('review/queue')
  @AdminRead()
  async reviewQueue(
    @CurrentAuth() auth: AccessClaims,
  ): Promise<{ items: ReviewItem[]; remaining: number }> {
    const queue = await this.jobs.reviewQueue(auth.sub, REVIEW_BATCH);
    const items: ReviewItem[] = [];
    for (const c of queue.items) {
      const outputs = await this.media.signedJobOutputs(c.shopId, c.jobId, c.outputKeys);
      if (outputs.length > 0) {
        await this.audit.record({
          actorUserId: auth.sub,
          shopId: c.shopId,
          action: 'ADMIN_PRIVATE_MEDIA_VIEWED',
          targetType: 'Job',
          targetId: c.jobId,
          meta: { files: outputs.length, purpose: 'review' },
        });
      }
      items.push({
        jobId: c.jobId,
        shopId: c.shopId,
        type: c.type,
        adapter: c.adapter,
        qcConfigVersion: c.qcConfigVersion,
        finalVerdict: c.finalVerdict,
        outputs,
        createdAt: c.createdAt,
      });
    }
    return { items, remaining: queue.remaining };
  }

  /**
   * A reviewer's six answers (docs/06 §5). SUPER_ADMIN only, like every console change, but
   * without a step-up: a review session labels many jobs in a row.
   */
  @Post('review/:jobId')
  @SuperAdminOnly()
  label(
    @CurrentAuth() auth: AccessClaims,
    @Param('jobId') jobId: string,
    @Body(new ZodBodyPipe(evalLabelBody)) body: z.output<typeof evalLabelBody>,
  ): Promise<{ id: string }> {
    return this.jobs.label(jobId, auth.sub, body.answers);
  }

  @Get('review/metrics')
  @AdminRead()
  async metrics(): Promise<QcMetrics> {
    return { rows: qcMetrics(await this.jobs.labeledVerdicts()) };
  }

  // ---------- abuse reports (Q146) ----------

  @Get('reports')
  @AdminRead()
  listReports(@Query('status') status?: string, @Query('cursor') cursor?: string) {
    return this.reports.list({ status: status || undefined, cursor: cursor || undefined });
  }

  @Post('reports/:reportId/resolve')
  @HttpCode(200)
  @AdminChange()
  resolveReport(
    @CurrentAuth() auth: AccessClaims,
    @Param('reportId') reportId: string,
    @Body(new ZodBodyPipe(resolveReportBody)) body: z.output<typeof resolveReportBody>,
    @Req() req: Request,
  ) {
    return this.reports.resolve(reportId, body, auth.sub, requestMeta(req));
  }

  // ---------- quality (M1.13 task 7) ----------

  @Get('quality/failures')
  @AdminRead()
  qualityFailures(
    @Query(new ZodBodyPipe(qualityFailuresQuery)) query: QualityFailuresQuery,
  ): Promise<QualityFailures> {
    return this.quality.failures(query);
  }

  /** Adds a studio or photoshoot job to the evaluation set; never a shopper try-on (Q158). */
  @Post('quality/eval-cases')
  @HttpCode(200)
  @AdminChange()
  addEvalCase(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(addEvalCaseBody)) body: AddEvalCaseBody,
    @Req() req: Request,
  ) {
    return this.quality.addEvalCase(body, auth.sub, requestMeta(req));
  }

  // ---------- settings ----------

  @Get('settings')
  @AdminRead()
  async settingsView(): Promise<AdminSettings> {
    const [plans, features, providers, versions, routing] = await Promise.all([
      this.billing.adminPlans(),
      this.features(),
      this.providers(),
      this.jobs.configVersions(),
      this.settings.raw(ROUTING_KEY),
    ]);
    return { plans, features, providers, ai: { versions, routingOverrides: routing ?? null } };
  }

  @Put('settings/plans')
  @AdminChange()
  async setPlans(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(adminPlansBody)) body: z.output<typeof adminPlansBody>,
    @Req() req: Request,
  ) {
    const { before, after } = await this.billing.setPlans(body.plans);
    await this.audit.record({
      actorUserId: auth.sub,
      shopId: null,
      action: 'PLAN_CHANGED',
      targetType: 'Setting',
      targetId: 'plans',
      meta: { before, after, request: auditRequest(requestMeta(req)) },
    });
    return { plans: after };
  }

  @Put('settings/features')
  @AdminChange()
  async setFeatures(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(featuresSchema)) body: Features,
    @Req() req: Request,
  ): Promise<Features> {
    const before = await this.features();
    const after = await this.featureFlags.setLegacy(body);
    await this.audit.record({
      actorUserId: auth.sub,
      shopId: null,
      action: 'SETTINGS_CHANGED',
      targetType: 'Setting',
      targetId: FEATURES_KEY,
      meta: { before, after, request: auditRequest(requestMeta(req)) },
    });
    return after;
  }

  /** Emergency switches per provider (ADR 0011); the worker reads them for every job. */
  @Put('settings/providers')
  @AdminChange()
  async setProviders(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(providerOverridesSchema)) body: ProviderOverrides,
    @Req() req: Request,
  ): Promise<ProviderOverrides> {
    return this.saveSetting(auth.sub, PROVIDERS_KEY, await this.providers(), body, req);
  }

  private features(): Promise<Features> {
    return this.featureFlags.get();
  }

  private providers(): Promise<ProviderOverrides> {
    return this.settings.get(PROVIDERS_KEY, providerOverridesSchema, {});
  }

  private async saveSetting<T extends ProviderOverrides>(
    actorUserId: string,
    key: string,
    before: T,
    after: T,
    req: Request,
  ): Promise<T> {
    await this.settings.set(key, after);
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'SETTINGS_CHANGED',
      targetType: 'Setting',
      targetId: key,
      meta: { before, after, request: auditRequest(requestMeta(req)) },
    });
    return after;
  }
}

/** Public abuse report from the storefront (Q146): no login, rate limited per IP. */
@Controller('v1/reports')
export class ReportsController {
  constructor(
    @Inject(AdminReportsService) private readonly reports: AdminReportsService,
    @Inject(TryonSessionService) private readonly sessions: TryonSessionService,
  ) {}

  @Post()
  @HttpCode(201)
  create(
    @Body(new ZodBodyPipe(createReportBody)) body: z.output<typeof createReportBody>,
    @Req() req: Request,
  ): Promise<{ id: string }> {
    // A try-on result is reported from its own session (Q152: reporterSessionId).
    return this.reports.create(body, req.ip ?? 'unknown', this.sessions.read(req) ?? undefined);
  }
}
