import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type AiJobInput,
  type CreateStudioJobBody,
  FINAL_JOB_STATUSES,
  STUDIO_JOB_TOOL,
  type AiJobType,
  type StudioBatchBody,
  type StudioBatchPrecheck,
  type StudioBatchView,
  type StudioIssue,
} from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { CreditsService } from '../credits';
import { JobsService } from '../jobs';
import {
  type Plan,
  STUDIO_TOOL_TYPES,
  StudioToolsService,
  studioFeature,
} from './studio-tools.service';
import { FeaturesService } from '../../infra/features.service';

/** Batch jobs wait behind single jobs in the queue (docs/08 §3, ADR 0024). */
const BATCH_PRIORITY = -1;

const isError = (i: StudioIssue) => i.severity === 'ERROR';

/** One product of a batch as a single studio job body. */
export function itemBody(body: StudioBatchBody, productId: string): CreateStudioJobBody {
  switch (body.tool) {
    case 'PRODUCT_SHOT':
      return {
        tool: 'PRODUCT_SHOT',
        productId,
        colorName: null,
        mediaId: null,
        background: body.background,
      };
    case 'GARMENT_EXTRACT':
      return {
        tool: 'GARMENT_EXTRACT',
        productId,
        colorName: null,
        mediaId: null,
        garmentKind: null,
        style: body.style,
      };
    case 'DRESS':
      return {
        tool: 'DRESS',
        productId,
        colorName: null,
        mediaId: null,
        garmentKind: null,
        personaId: body.personaId,
        details: null,
        hijabOnly: body.hijabOnly,
        headwear: body.headwear,
        pose: null,
        // ADR 0079: «مدل سایز … پوشیده», else the size that suits the model.
        size: null,
        modelSize: null,
      };
  }
}

/**
 * Studio batches (phase file M2.5 item 2, ADR 0024): one tool over up to 30 products of a
 * collection. Every product is checked first; the total cost is shown and confirmed once; the
 * jobs wait behind single jobs; «approve all» publishes every SUCCEEDED output at once and
 * leaves NEEDS_REVIEW for one-by-one review. One running batch per shop.
 */
@Injectable()
export class StudioBatchService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(StudioToolsService) private readonly tools: StudioToolsService,
    @Inject(FeaturesService) private readonly features: FeaturesService,
  ) {}

  private async check(
    tx: TenantTx,
    shopId: string,
    body: StudioBatchBody,
  ): Promise<StudioBatchPrecheck & { plans: Map<string, Plan> }> {
    const issues: StudioIssue[] = [];
    if ((await this.jobs.countActive(tx, shopId, STUDIO_TOOL_TYPES, 'only')) > 0) {
      issues.push({ code: 'BATCH_RUNNING', severity: 'ERROR' });
    }
    const items: StudioBatchPrecheck['items'] = [];
    const plans = new Map<string, Plan>();
    for (const productId of body.productIds) {
      const plan = await this.tools.plan(tx, shopId, itemBody(body, productId), { batch: true });
      const ok = !plan.issues.some(isError);
      items.push({ productId, ok, issues: plan.issues, cost: plan.cost });
      if (ok) plans.set(productId, plan);
    }
    const cost = items.filter((i) => i.ok).reduce((sum, i) => sum + i.cost, 0);
    const wallet = await this.credits.get(await this.credits.accountFor({ shopId }, tx), tx);
    const available = Math.max(0, wallet.balance - wallet.reserved);
    if (cost > available || wallet.frozen) {
      issues.push({ code: 'CREDITS_INSUFFICIENT', severity: 'ERROR' });
    }
    return { ok: issues.length === 0 && plans.size > 0, issues, items, cost, available, plans };
  }

  precheck(shopId: string, body: StudioBatchBody): Promise<StudioBatchPrecheck> {
    return this.prisma.forShop(shopId, async (tx) => {
      const c = await this.check(tx, shopId, body);
      return { ok: c.ok, issues: c.issues, items: c.items, cost: c.cost, available: c.available };
    });
  }

  async create(
    shopId: string,
    userId: string,
    body: StudioBatchBody,
    idempotencyKey: string | undefined,
  ): Promise<StudioBatchView> {
    await this.features.assertEnabled(studioFeature(body.tool), { shopId });
    // A replay of the same key finds the same batch (and the same job keys).
    const batchId = idempotencyKey
      ? createHash('sha256').update(`${shopId}:${idempotencyKey}`).digest('hex').slice(0, 24)
      : randomUUID();
    const skipped = await this.prisma.forShop(shopId, async (tx) => {
      await this.credits.lockWallet(tx, await this.credits.accountFor({ shopId }, tx));
      const existing = await this.jobs.ofTypes(tx, shopId, STUDIO_TOOL_TYPES, {
        studioBatchId: batchId,
        limit: 1,
      });
      if (existing.length > 0) return [];
      const checked = await this.check(tx, shopId, body);
      const codes = checked.issues.map((i) => i.code);
      if (codes.includes('BATCH_RUNNING')) throw new DomainError('STUDIO_BATCH_RUNNING');
      if (codes.includes('CREDITS_INSUFFICIENT')) throw new DomainError('CREDITS_INSUFFICIENT');
      if (checked.plans.size === 0) {
        const all = checked.items.flatMap((i) => i.issues.filter(isError).map((x) => x.code));
        throw new DomainError('STUDIO_INPUT_INVALID', { issues: [...new Set(all)] });
      }
      for (const [productId, plan] of checked.plans) {
        const input = plan.input as AiJobInput;
        await this.jobs.createAiJob(tx, shopId, {
          type: plan.type,
          input: { ...input, studio: input.studio ? { ...input.studio, batchId } : null },
          userId,
          priority: BATCH_PRIORITY,
          idempotencyKey: `studio.batch:${batchId}:${productId}`,
        });
      }
      return checked.items.filter((i) => !i.ok).map((i) => i.productId);
    });
    return { ...(await this.get(shopId, batchId)), skipped };
  }

  get(shopId: string, batchId: string): Promise<StudioBatchView> {
    return this.prisma.forShop(shopId, async (tx) => {
      const jobs = await this.jobs.ofTypes(tx, shopId, STUDIO_TOOL_TYPES, {
        studioBatchId: batchId,
        limit: 200,
      });
      const first = jobs[0];
      if (!first) throw new DomainError('STUDIO_BATCH_NOT_FOUND');
      const views = await this.tools.views(tx, shopId, [...jobs].reverse());
      return {
        id: batchId,
        tool: STUDIO_JOB_TOOL[first.type as AiJobType] ?? 'PRODUCT_SHOT',
        jobs: views,
        skipped: [],
        done: views.every((v) => FINAL_JOB_STATUSES.includes(v.status)),
      };
    });
  }

  /** Approves every SUCCEEDED output still waiting for a decision; NEEDS_REVIEW stays. */
  async approveAll(shopId: string, userId: string, batchId: string): Promise<StudioBatchView> {
    const batch = await this.get(shopId, batchId);
    for (const job of batch.jobs) {
      if (job.status === 'SUCCEEDED' && job.decision === 'PENDING' && job.output) {
        await this.tools.approve(shopId, userId, job.id, { productId: null, colorName: null });
      }
    }
    return this.get(shopId, batchId);
  }
}
