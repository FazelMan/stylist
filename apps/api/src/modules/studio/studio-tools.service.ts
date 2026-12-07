import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  type AiJobInput,
  type AiJobType,
  type ApproveStudioJobBody,
  type CreateStudioJobBody,
  type FeedbackReason,
  PHOTO_GOOD_PX,
  PHOTO_MIN_PX,
  type ProductView,
  type RegenerateStudioJobBody,
  type RejectStudioJobBody,
  SHOP_PERSONA_LIMIT,
  STUDIO_JOB_TOOL,
  STUDIO_TOOL_JOB,
  type StudioBackground,
  type StudioIssue,
  type StudioJobMeta,
  type StudioJobView,
  type StudioPrecheck,
  aiJobInputSchema,
  modelCreateJobInputSchema,
} from '@stylist/contracts';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { CategoriesService, ProductsService } from '../catalog';
import { CreditsService } from '../credits';
import { FeedbackService } from '../feedback';
import { type BatchJob, type FinishedJob, JobsService, jobErrorMessage } from '../jobs';
import { GeneratedMediaService, StudioMediaService, type StudioMediaRow } from '../media';
import { BrandKitService } from './brand-kit.service';
import { GarmentSpecService } from './garment-spec.service';
import { PersonaService } from './persona.service';
import { merchantValue } from './preflight.service';

export const STUDIO_TOOL_TYPES: readonly AiJobType[] = [
  'STUDIO_DRESS',
  'STUDIO_MODEL_CREATE',
  'STUDIO_PRODUCT_SHOT',
];
const PRODUCING = new Set(['SUCCEEDED', 'NEEDS_REVIEW']);
/** Reject reasons that give part of the cost back when QC was borderline (business rule). */
const REFUND_REASONS: readonly FeedbackReason[] = ['SHAPE_CHANGED', 'COLOR_WRONG'];
const BACKGROUND_HEX = { WHITE: '#FFFFFF', GRAY: '#EDEDED' } as const;
const HEX = /^#[0-9A-F]{6}$/;

interface Plan {
  issues: StudioIssue[];
  cost: number;
  available: number;
  type: AiJobType;
  /** null when an ERROR blocks the job. */
  input: unknown;
}

const isError = (i: StudioIssue) => i.severity === 'ERROR';
const longSide = (r: { width: number; height: number }) => Math.max(r.width, r.height);
const usable = (r: StudioMediaRow | undefined): r is StudioMediaRow =>
  r !== undefined && r.kind === 'ORIGINAL' && (r.status === 'APPROVED' || r.status === 'PUBLISHED');

export function metaOf(type: string, input: unknown): StudioJobMeta | null {
  if (type === 'STUDIO_MODEL_CREATE') {
    const parsed = modelCreateJobInputSchema.safeParse(input);
    return parsed.success
      ? {
          productId: null,
          colorName: null,
          personaId: parsed.data.personaId,
          noReferenceAngle: false,
          regenerateOf: parsed.data.regenerateOf,
        }
      : null;
  }
  const parsed = aiJobInputSchema.safeParse(input);
  return parsed.success ? parsed.data.studio : null;
}

/** Business rule: SHAPE_CHANGED or COLOR_WRONG on a job whose QC had a borderline check. */
export function refundable(
  reason: FeedbackReason,
  checks: readonly { verdict: string }[],
): boolean {
  return REFUND_REASONS.includes(reason) && checks.some((c) => c.verdict === 'BORDERLINE');
}

/**
 * Simple studio tools (docs/phases/phase-1-mvp.md M1.7 ب): dress a garment on a model, make a
 * shop model, a studio product photo. Input checks run before any credit is used; at most
 * `studio.maxConcurrentJobsPerShop` jobs wait or run per shop; approve publishes to the product
 * gallery; a reject needs a coded reason and may give part of the cost back.
 */
@Injectable()
export class StudioToolsService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(GarmentSpecService) private readonly specs: GarmentSpecService,
    @Inject(StudioMediaService) private readonly media: StudioMediaService,
    @Inject(GeneratedMediaService) private readonly generated: GeneratedMediaService,
    @Inject(BrandKitService) private readonly brandKits: BrandKitService,
    @Inject(PersonaService) private readonly personas: PersonaService,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
  ) {}

  onModuleInit(): void {
    this.jobs.onJobFinished(async (job) => {
      if (STUDIO_TOOL_TYPES.includes(job.type as AiJobType)) await this.onFinished(job);
    });
  }

  /** Outputs become media rows; a new model passed by QC is the persona's image at once. */
  async onFinished(job: FinishedJob): Promise<void> {
    if (!PRODUCING.has(job.status)) return;
    await this.generated.createGenerated(job);
    if (job.type !== 'STUDIO_MODEL_CREATE' || job.status !== 'SUCCEEDED') return;
    await this.prisma.forShop(job.shopId, async (tx) => {
      const row = await this.jobs.batchJob(tx, job.shopId, job.id);
      const input = modelCreateJobInputSchema.safeParse(row?.input);
      const output = (await this.media.outputsOf(tx, job.shopId, [job.id])).get(job.id)?.[0];
      if (!input.success || !output) return;
      await this.media.setStatus(tx, job.shopId, [output.id], 'APPROVED');
      await this.personas.setImage(tx, job.shopId, input.data.personaId, output.storageKey);
    });
  }

  // ---------- precheck and create ----------

  precheck(shopId: string, body: CreateStudioJobBody): Promise<StudioPrecheck> {
    return this.prisma.forShop(shopId, async (tx) => {
      const plan = await this.plan(tx, shopId, body);
      return {
        ok: !plan.issues.some(isError),
        issues: plan.issues,
        cost: plan.cost,
        available: plan.available,
      };
    });
  }

  async create(
    shopId: string,
    userId: string,
    body: CreateStudioJobBody,
    idempotencyKey: string | undefined,
  ): Promise<StudioJobView> {
    const jobId = await this.prisma.forShop(shopId, async (tx) => {
      // Serialise this shop's creates: the concurrency cap and the balance see each other.
      await this.credits.lockWallet(tx, await this.credits.accountFor({ shopId }, tx));
      const plan = await this.plan(tx, shopId, body);
      this.throwFor(plan.issues);
      let input = plan.input;
      if (body.tool === 'MODEL_CREATE') {
        const personaId = await this.personas.createSynthetic(
          tx,
          shopId,
          body.name,
          body.description,
        );
        input = { personaId, description: body.description, text: body.text };
      }
      const created = await this.jobs.createAiJob(tx, shopId, {
        type: plan.type,
        input,
        userId,
        idempotencyKey: idempotencyKey ? `studio:${idempotencyKey}` : undefined,
      });
      return created.id;
    });
    return this.get(shopId, jobId);
  }

  private throwFor(issues: StudioIssue[]): void {
    const errors = issues.filter(isError);
    if (errors.length === 0) return;
    const codes = errors.map((i) => i.code);
    if (codes.includes('TOO_MANY_RUNNING')) throw new DomainError('STUDIO_TOO_MANY_RUNNING');
    if (codes.includes('CREDITS_INSUFFICIENT') && codes.length === 1) {
      throw new DomainError('CREDITS_INSUFFICIENT');
    }
    if (codes.includes('PERSONA_LIMIT')) throw new DomainError('PERSONA_LIMIT');
    throw new DomainError('STUDIO_INPUT_INVALID', { issues: codes });
  }

  private async plan(tx: TenantTx, shopId: string, body: CreateStudioJobBody): Promise<Plan> {
    const issues: StudioIssue[] = [];
    const issue = (code: StudioIssue['code'], severity: StudioIssue['severity'] = 'ERROR') =>
      issues.push({ code, severity });
    const type = STUDIO_TOOL_JOB[body.tool];

    const max = await this.settings.get(
      'studio.maxConcurrentJobsPerShop',
      z.number().int().min(1).max(50),
      3,
      tx,
    );
    if ((await this.jobs.countActive(tx, shopId, STUDIO_TOOL_TYPES)) >= max) {
      issue('TOO_MANY_RUNNING');
    }
    const cost = await this.jobs.shopCost(tx, shopId, type);
    const wallet = await this.credits.get(await this.credits.accountFor({ shopId }, tx));
    const available = Math.max(0, wallet.balance - wallet.reserved);
    if (cost > available || wallet.frozen) issue('CREDITS_INSUFFICIENT');

    let input: unknown;
    if (body.tool === 'MODEL_CREATE') {
      if ((await tx.modelPersona.count({ where: { shopId } })) >= SHOP_PERSONA_LIMIT) {
        issue('PERSONA_LIMIT');
      }
      input = { personaId: 'pending', description: body.description, text: body.text };
    } else {
      input = await this.garmentJob(tx, shopId, body, issue);
    }
    return { issues, cost, available, type, input: issues.some(isError) ? null : input };
  }

  /** DRESS and PRODUCT_SHOT: product, image, persona and background → job input. */
  private async garmentJob(
    tx: TenantTx,
    shopId: string,
    body: Exclude<CreateStudioJobBody, { tool: 'MODEL_CREATE' }>,
    issue: (code: StudioIssue['code'], severity?: StudioIssue['severity']) => void,
  ): Promise<AiJobInput | null> {
    let product: ProductView | null = null;
    if (body.productId !== null) {
      product = await this.products.view(tx, shopId, body.productId).catch((err: unknown) => {
        if (err instanceof DomainError && err.code === 'PRODUCT_NOT_FOUND') return null;
        throw err;
      });
      if (!product) {
        issue('PRODUCT_NOT_FOUND');
        return null;
      }
    }
    const category = product ? await this.categories.get(product.categoryId) : null;
    const colors = product ? [...new Set(product.variants.map((v) => v.colorName))] : [];
    const colorName =
      body.colorName !== null && colors.includes(body.colorName)
        ? body.colorName
        : (colors[0] ?? null);

    // The garment image: the one chosen, else the product's front photo of that colour.
    let image: StudioMediaRow | undefined;
    let noReferenceAngle = false;
    const photos = product ? await this.specs.photosOf(tx, shopId, product.id) : [];
    if (body.mediaId !== null) {
      image = (await this.media.rows(tx, shopId, [body.mediaId]))[0];
      if (image && !usable(image)) {
        issue('IMAGE_NOT_READY');
        return null;
      }
      const role = photos.find((p) => p.mediaId === body.mediaId)?.role;
      noReferenceAngle = role === 'BACK' || role === 'DETAIL';
    } else if (product) {
      const fronts = photos.filter((p) => p.role === 'FRONT' && p.usable);
      const front =
        fronts.find((p) => p.colorName === colorName) ??
        fronts.find((p) => p.colorName === null) ??
        fronts[0];
      const candidates = front
        ? [front.mediaId]
        : product.media
            .filter((m) => m.status === 'APPROVED' || m.status === 'PUBLISHED')
            .sort(
              (a, b) =>
                Number(b.colorName === colorName) - Number(a.colorName === colorName) ||
                a.position - b.position,
            )
            .map((m) => m.id);
      const rows = await this.media.rows(tx, shopId, candidates);
      const byId = new Map(rows.map((r) => [r.id, r]));
      image = candidates.map((id) => byId.get(id)).find(usable);
    }
    if (!image) {
      issue('IMAGE_MISSING');
      return null;
    }
    if (longSide(image) < PHOTO_MIN_PX) issue('IMAGE_TOO_SMALL');
    else if (longSide(image) < PHOTO_GOOD_PX) issue('IMAGE_SMALL', 'WARNING');

    const kids =
      product !== null && (product.ageGroup === 'KIDS' || product.categoryId.startsWith('kids'));
    let garmentKind = category?.garmentKind ?? null;
    if (body.tool === 'DRESS' && !product) garmentKind = body.garmentKind;

    const structured: AiJobInput['structured'] = {
      category: product?.categoryId ?? (garmentKind ?? 'garment').toLowerCase(),
      lengthClass: product ? merchantValue(product, 'length_class') : null,
      fit: product ? merchantValue(product, 'fit') : null,
      legShape: product ? merchantValue(product, 'leg_shape') : null,
      lengthCm: null,
      modelHeightCm: product?.modelHeightCm ?? null,
    };
    const meta: StudioJobMeta = {
      productId: product?.id ?? null,
      colorName,
      personaId: null,
      noReferenceAngle,
      regenerateOf: null,
    };
    const refs: AiJobInput['refs'] = [];
    let persona: AiJobInput['persona'] = null;
    let background: StudioBackground | null = null;

    if (body.tool === 'DRESS') {
      if (!product && body.garmentKind === null) issue('GARMENT_KIND_REQUIRED');
      // A kids' product only on a synthetic kids' model; the library has none yet (Q212).
      if (kids) issue('KIDS_PERSONA_REQUIRED');
      const p = await this.personas.forJob(tx, shopId, body.personaId);
      if (!p) issue('PERSONA_NOT_FOUND');
      else if (p.consentExpired) issue('PERSONA_CONSENT_EXPIRED');
      else if (!p.ready) issue('PERSONA_NOT_READY');
      if (p?.imageMediaId) refs.push({ mediaId: p.imageMediaId, role: 'PERSONA' });
      else persona = p?.description ?? null;
      meta.personaId = body.personaId;
      if (p?.heightCm) structured.modelHeightCm = p.heightCm;
      if (product) {
        const size = product.modelWearsSize;
        const length = product.measurements.find(
          (m) => m.key === 'length' && (size === null || m.size === size),
        );
        structured.lengthCm = length?.valueCm ?? null;
        const keys = category?.measurementKeys ?? [];
        const have = new Set(
          product.measurements.filter((m) => size === null || m.size === size).map((m) => m.key),
        );
        if (keys.some((k) => !have.has(k))) issue('MEASUREMENTS_MISSING', 'WARNING');
      }
    } else {
      if (body.background === 'BRAND') {
        const kit = await this.brandKits.getIn(tx, shopId);
        const hex = kit.background.value.toUpperCase();
        if (kit.background.type !== 'COLOR' || !HEX.test(hex)) issue('BRAND_COLOR_MISSING');
        else background = { kind: 'BRAND', hex };
      } else {
        background = { kind: body.background, hex: BACKGROUND_HEX[body.background] };
      }
    }
    refs.push({ mediaId: image.id, role: 'GARMENT' });
    return {
      refs,
      structured,
      details: body.tool === 'DRESS' ? body.details : null,
      persona,
      background,
      studio: meta,
      tryon: null,
    };
  }

  // ---------- read ----------

  async list(shopId: string, status: string | undefined): Promise<StudioJobView[]> {
    const parsed = z
      .enum(['QUEUED', 'RUNNING', 'NEEDS_REVIEW', 'SUCCEEDED', 'FAILED', 'CANCELED'])
      .optional()
      .safeParse(status || undefined);
    if (!parsed.success) throw new DomainError('VALIDATION_FAILED');
    return this.prisma.forShop(shopId, async (tx) => {
      const jobs = await this.jobs.ofTypes(tx, shopId, STUDIO_TOOL_TYPES, {
        status: parsed.data,
      });
      return this.views(tx, shopId, jobs);
    });
  }

  get(shopId: string, jobId: string): Promise<StudioJobView> {
    return this.prisma.forShop(shopId, async (tx) => this.viewOne(tx, shopId, jobId));
  }

  private async viewOne(tx: TenantTx, shopId: string, jobId: string): Promise<StudioJobView> {
    const jobs = await this.jobs.ofTypes(tx, shopId, STUDIO_TOOL_TYPES, { ids: [jobId] });
    if (jobs.length === 0) throw new DomainError('STUDIO_JOB_NOT_FOUND');
    const [view] = await this.views(tx, shopId, jobs);
    if (!view) throw new DomainError('STUDIO_JOB_NOT_FOUND');
    return view;
  }

  private async views(tx: TenantTx, shopId: string, jobs: BatchJob[]): Promise<StudioJobView[]> {
    const ids = jobs.map((j) => j.id);
    const outputs = await this.media.outputsOf(tx, shopId, ids);
    const refunds = await this.credits.refunds(tx, ids);
    const metas = new Map(jobs.map((j) => [j.id, metaOf(j.type, j.input)]));
    const regenerated = new Set(
      [...metas.values()].flatMap((m) => (m?.regenerateOf ? [m.regenerateOf] : [])),
    );
    const titles = new Map<string, string | null>();
    const views: StudioJobView[] = [];
    for (const job of jobs) {
      const meta = metas.get(job.id) ?? null;
      const out = outputs.get(job.id)?.[0];
      let productTitle: string | null = null;
      if (meta?.productId) {
        if (!titles.has(meta.productId)) {
          const p = await this.products.view(tx, shopId, meta.productId).catch(() => null);
          titles.set(meta.productId, p?.title ?? null);
        }
        productTitle = titles.get(meta.productId) ?? null;
      }
      const input = aiJobInputSchema.safeParse(job.input);
      const garment = input.success
        ? input.data.refs.find((r) => r.role === 'GARMENT')?.mediaId
        : undefined;
      const refRow = garment ? (await this.media.rows(tx, shopId, [garment]))[0] : undefined;
      const decision: StudioJobView['decision'] = regenerated.has(job.id)
        ? 'REGENERATED'
        : out?.status === 'APPROVED' || out?.status === 'PUBLISHED'
          ? 'APPROVED'
          : out?.status === 'REJECTED'
            ? 'REJECTED'
            : 'PENDING';
      views.push({
        id: job.id,
        tool: STUDIO_JOB_TOOL[job.type as AiJobType] ?? 'DRESS',
        status: job.status,
        errorCode: job.errorCode,
        errorMessage: jobErrorMessage(job.errorCode),
        costCredits: job.costCredits,
        refundedCredits: refunds.get(job.id) ?? 0,
        productId: meta?.productId ?? null,
        productTitle,
        colorName: meta?.colorName ?? null,
        personaId: meta?.personaId ?? null,
        referenceUrl: refRow ? await this.media.imageUrl(refRow) : null,
        output: out
          ? { mediaId: out.id, url: await this.media.imageUrl(out), status: out.status }
          : null,
        qc: job.checks.map((c) => ({ check: c.check, verdict: c.verdict })),
        warnings: meta?.noReferenceAngle ? ['NO_REFERENCE_ANGLE'] : [],
        decision,
        createdAt: job.createdAt.toISOString(),
        finishedAt: job.finishedAt?.toISOString() ?? null,
      });
    }
    return views;
  }

  // ---------- decisions ----------

  private async finished(tx: TenantTx, shopId: string, jobId: string) {
    const [job] = await this.jobs.ofTypes(tx, shopId, STUDIO_TOOL_TYPES, { ids: [jobId] });
    if (!job) throw new DomainError('STUDIO_JOB_NOT_FOUND');
    const output = (await this.media.outputsOf(tx, shopId, [jobId])).get(jobId)?.[0];
    if (!PRODUCING.has(job.status) || !output) throw new DomainError('STUDIO_NOT_READY');
    return { job, output, meta: metaOf(job.type, job.input) };
  }

  /** Approve: a new model becomes the persona image; other outputs join the product gallery. */
  async approve(
    shopId: string,
    userId: string,
    jobId: string,
    body: ApproveStudioJobBody,
  ): Promise<StudioJobView> {
    const productId = await this.prisma.forShop(shopId, async (tx) => {
      await this.jobs.lockForUpdate(tx, shopId, jobId);
      const { job, output, meta } = await this.finished(tx, shopId, jobId);
      if (output.status === 'APPROVED' || output.status === 'PUBLISHED') {
        return meta?.productId ?? null; // repeat: already decided
      }
      if (output.status === 'REJECTED') throw new DomainError('STUDIO_NOT_READY');
      if (job.type === 'STUDIO_MODEL_CREATE') {
        await this.media.setStatus(tx, shopId, [output.id], 'APPROVED');
        if (meta?.personaId) {
          await this.personas.setImage(tx, shopId, meta.personaId, output.storageKey);
        }
        return null;
      }
      const target = body.productId ?? meta?.productId ?? null;
      if (!target) throw new DomainError('STUDIO_PRODUCT_REQUIRED');
      await this.products.lockForUpdate(tx, shopId, target);
      const colors = await this.products.colorNames(tx, shopId, target);
      const wanted = body.colorName ?? meta?.colorName ?? null;
      await this.media.importToProduct(tx, output, {
        productId: target,
        colorName: wanted !== null && colors.has(wanted) ? wanted : null,
        position: await this.media.nextPosition(tx, shopId, target),
        userId,
      });
      await this.media.markPublished(tx, shopId, [output.id]);
      await this.products.touch(tx, shopId, target);
      return target;
    });
    await this.feedback.record({
      actor: 'MERCHANT',
      target: 'STUDIO_RESULT',
      shopId,
      jobId,
      productId,
      rating: 5,
      meta: { decision: 'ACCEPTED', userId },
    });
    return this.get(shopId, jobId);
  }

  /**
   * Reject with a coded reason (docs/06 §3). Credits come back only for SHAPE_CHANGED or
   * COLOR_WRONG when a QC check was borderline: `studio.rejectRefundPercent` (50 %), once.
   */
  async reject(
    shopId: string,
    userId: string,
    jobId: string,
    body: RejectStudioJobBody,
  ): Promise<StudioJobView> {
    const outcome = await this.prisma.forShop(shopId, async (tx) => {
      await this.jobs.lockForUpdate(tx, shopId, jobId);
      const { job, output, meta } = await this.finished(tx, shopId, jobId);
      if (output.status === 'PUBLISHED') throw new DomainError('STUDIO_NOT_READY');
      if (output.status === 'REJECTED')
        return { refunded: 0, productId: meta?.productId ?? null, repeat: true };
      await this.media.setStatus(tx, shopId, [output.id], 'REJECTED');
      let refunded = 0;
      if (refundable(body.reason, job.checks)) {
        const percent = await this.settings.get(
          'studio.rejectRefundPercent',
          z.number().int().min(0).max(100),
          50,
          tx,
        );
        refunded = await this.credits.refundJob(jobId, percent, tx);
      }
      if (job.type === 'STUDIO_MODEL_CREATE' && meta?.personaId) {
        // The rejected model is not kept (unless an identity pack already uses it).
        await this.personas.removeIn(tx, shopId, meta.personaId).catch((err: unknown) => {
          if (!(err instanceof DomainError && err.code === 'PERSONA_IN_USE')) throw err;
        });
      }
      return { refunded, productId: meta?.productId ?? null, repeat: false };
    });
    if (!outcome.repeat) {
      await this.feedback.record({
        actor: 'MERCHANT',
        target: 'STUDIO_RESULT',
        shopId,
        jobId,
        productId: outcome.productId,
        rating: 1,
        reasons: [body.reason],
        comment: body.comment,
        meta: { decision: 'REJECTED', userId, refunded: outcome.refunded },
      });
    }
    return this.get(shopId, jobId);
  }

  /** Same input again at the normal cost; an implicit negative signal (docs/06 §3). */
  async regenerate(
    shopId: string,
    userId: string,
    jobId: string,
    body: RegenerateStudioJobBody,
    idempotencyKey: string | undefined,
  ): Promise<StudioJobView> {
    const { newJobId, productId } = await this.prisma.forShop(shopId, async (tx) => {
      await this.credits.lockWallet(tx, await this.credits.accountFor({ shopId }, tx));
      const [job] = await this.jobs.ofTypes(tx, shopId, STUDIO_TOOL_TYPES, { ids: [jobId] });
      if (!job || !['SUCCEEDED', 'NEEDS_REVIEW', 'FAILED'].includes(job.status)) {
        throw new DomainError('STUDIO_NOT_READY');
      }
      const type = job.type as AiJobType;
      const issues: StudioIssue[] = [];
      const max = await this.settings.get(
        'studio.maxConcurrentJobsPerShop',
        z.number().int().min(1).max(50),
        3,
        tx,
      );
      if ((await this.jobs.countActive(tx, shopId, STUDIO_TOOL_TYPES)) >= max) {
        issues.push({ code: 'TOO_MANY_RUNNING', severity: 'ERROR' });
      }
      this.throwFor(issues);
      const meta = metaOf(type, job.input);
      const input =
        type === 'STUDIO_MODEL_CREATE'
          ? { ...(job.input as object), regenerateOf: jobId }
          : { ...(job.input as object), studio: meta ? { ...meta, regenerateOf: jobId } : null };
      const created = await this.jobs.createAiJob(tx, shopId, {
        type,
        input,
        userId,
        idempotencyKey: idempotencyKey ? `studio.regenerate:${idempotencyKey}` : undefined,
      });
      const outputs = (await this.media.outputsOf(tx, shopId, [jobId])).get(jobId) ?? [];
      await this.media.setStatus(
        tx,
        shopId,
        outputs.filter((o) => o.status === 'PENDING').map((o) => o.id),
        'REJECTED',
      );
      return { newJobId: created.id, productId: meta?.productId ?? null };
    });
    await this.feedback.record({
      actor: 'MERCHANT',
      target: 'STUDIO_RESULT',
      shopId,
      jobId,
      productId,
      rating: 1,
      reasons: body.reason ? [body.reason] : [],
      comment: body.comment,
      meta: { decision: 'REGENERATED', userId, newJobId },
    });
    return this.get(shopId, newJobId);
  }
}
