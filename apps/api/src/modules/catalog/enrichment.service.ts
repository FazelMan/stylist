import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  type AttributeKey,
  ENRICH_DEBOUNCE_MS,
  ENRICH_MAX_IMAGES,
  type EnrichInput,
  type ProductSuggestions,
  type SuggestionDecisionBody,
  type SuggestionOutcome,
  attributeValueSchemas,
  enrichInputSchema,
  enrichResultSchema,
} from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { FeedbackService, jalaliMonth } from '../feedback';
import { type FinishedJob, JobsService, type ProductJob, tehranDayStart } from '../jobs';
import { ProductMediaService } from '../media';
import { z } from 'zod';
import { CategoriesService } from './categories.service';
import { ProductsService } from './products.service';
import { ProvenanceService } from './provenance.service';

const TYPE = 'ENRICH_ATTRIBUTES' as const;
const capSchema = z.number().int().min(0).max(100_000);
const DEFAULT_CAP = 500; // docs/03 §7: free in the MVP, 500 products a month (Q169)
const META_VALUE_MAX = 200;

/** Start of the current Jalali month in Tehran (Q169). */
export function jalaliMonthStart(now: Date = new Date()): Date {
  const month = jalaliMonth(now);
  let day = tehranDayStart(now);
  for (let i = 0; i < 31; i++) {
    const prev = new Date(day.getTime() - 86_400_000);
    if (jalaliMonth(prev) !== month) return day;
    day = prev;
  }
  return day;
}

/** JSON with sorted object keys: jsonb reorders keys, so values read back compare equal. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, x]) => [k, canonical(x)]),
    );
  }
  return v;
}

/** JSON of a value for Feedback.meta (ids and codes only; enum values, tags, fabric names). */
export const metaValue = (v: unknown): string | null =>
  v === undefined || v === null ? null : JSON.stringify(canonical(v)).slice(0, META_VALUE_MAX);

type Trigger = 'created' | 'image' | 'manual';

export interface ScheduleResult {
  jobId: string | null;
  /** created: a new job; debounced: the queued job was pushed back; otherwise why nothing. */
  outcome: 'created' | 'debounced' | 'unchanged' | 'no-image' | 'archived' | 'cap';
}

/** One attribute value the AI suggested that the merchant changed in PUT attributes. */
export interface AiAttributeChange {
  key: string;
  aiValue: unknown;
  merchantValue: unknown;
}

/**
 * Attribute enrichment (M1.8, docs/03 §6). Queues ENRICH_ATTRIBUTES with a 5-minute debounce
 * when a product is created or its main images change, proposes the worker's answer with
 * source AI_EXTRACTED (never over a merchant value, rule 6), and serves the title, description
 * and category suggestions that the merchant applies only by clicking (task 3). Every decision
 * of the merchant on an AI value is a Feedback (rule 11, Q172).
 */
@Injectable()
export class EnrichmentService implements OnModuleInit {
  private readonly logger = new Logger('Enrichment');

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(ProductMediaService) private readonly media: ProductMediaService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(ProvenanceService) private readonly provenance: ProvenanceService,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  onModuleInit(): void {
    this.jobs.onJobFinished((job) => this.onJobFinished(job));
    this.products.onAiAttributesChanged((shopId, productId, changes) =>
      this.recordAttributeDecisions(shopId, productId, changes),
    );
  }

  // ---------- scheduling ----------

  /**
   * Automatic trigger (product created, main image changed). Never throws: enrichment must not
   * break the merchant's action that caused it.
   */
  async trigger(shopId: string, productId: string, why: Exclude<Trigger, 'manual'>) {
    try {
      return await this.schedule(shopId, productId, why);
    } catch (err) {
      this.logger.warn(
        JSON.stringify({
          msg: 'enrichment not scheduled',
          shopId,
          productId,
          why,
          error: err instanceof DomainError ? err.code : (err as Error).name,
        }),
      );
      return null;
    }
  }

  async schedule(
    shopId: string,
    productId: string,
    why: Trigger,
    opts: { idempotencyKey?: string | undefined; userId?: string | undefined } = {},
  ): Promise<ScheduleResult> {
    const manual = why === 'manual';
    const categories = await this.categories.all();
    return this.prisma.forShop(shopId, async (tx) => {
      // Product row lock: two schedules of one product see each other's queued job.
      const product = await this.products.lockForUpdate(tx, shopId, productId);
      if (product.status === 'ARCHIVED') return { jobId: null, outcome: 'archived' };
      const main = await this.mainImages(tx, shopId, productId);
      if (main.length === 0) {
        if (manual) throw new DomainError('ENRICH_NO_IMAGE');
        return { jobId: null, outcome: 'no-image' };
      }
      const text = await tx.product.findUniqueOrThrow({
        where: { id_shopId: { id: productId, shopId } },
        select: { title: true, description: true },
      });
      const input: EnrichInput = enrichInputSchema.parse({
        productId,
        refs: main.map((m) => ({ mediaId: m.id, role: 'GARMENT' })),
        title: text.title,
        description: text.description?.trim() ? text.description.trim().slice(0, 4000) : null,
        categoryId: product.categoryId,
        categories: categories
          .filter((c) => c.isLeaf)
          .map((c) => ({ id: c.id, name: c.nameFa }))
          .slice(0, 200),
      });
      const runAfter = new Date(Date.now() + (manual ? 0 : ENRICH_DEBOUNCE_MS));

      const queued = await this.jobs.queuedForProduct(tx, shopId, TYPE, productId);
      // False when the worker claimed it in the meantime: that job has the old images, so a new
      // one is made below (the image set differs from it).
      if (queued && (await this.jobs.reschedule(tx, shopId, queued.id, TYPE, input, runAfter))) {
        return { jobId: queued.id, outcome: 'debounced' };
      }
      const [last] = await this.jobs.forProduct(tx, shopId, TYPE, productId);
      if (!manual && last && sameImages(last.input, input)) {
        return { jobId: null, outcome: 'unchanged' };
      }
      const monthStart = jalaliMonthStart();
      const counted = last !== undefined && last.createdAt >= monthStart;
      if (!counted) {
        const cap = await this.cap(tx);
        const used = await this.jobs.productsWithJobsSince(tx, shopId, TYPE, monthStart);
        if (used >= cap) {
          if (manual) throw new DomainError('ENRICH_CAP_REACHED', { cap });
          return { jobId: null, outcome: 'cap' };
        }
      }
      const job = await this.jobs.createAiJob(tx, shopId, {
        type: TYPE,
        input,
        runAfter,
        idempotencyKey: opts.idempotencyKey,
        userId: opts.userId,
      });
      return { jobId: job.id, outcome: 'created' };
    });
  }

  /** Main images (Q168): up to 3 approved originals, by position. */
  private async mainImages(tx: TenantTx, shopId: string, productId: string) {
    return (
      (await this.media.listForProducts(tx, shopId, [productId]))
        // A photoshoot image (aiGenerated) is not evidence of the real garment (Q186).
        .filter((m) => (m.status === 'APPROVED' || m.status === 'PUBLISHED') && !m.aiGenerated)
        .slice(0, ENRICH_MAX_IMAGES)
    );
  }

  private cap(tx?: TenantTx): Promise<number> {
    return this.settings.get('enrichment.monthlyProductCap', capSchema, DEFAULT_CAP, tx);
  }

  // ---------- results ----------

  async onJobFinished(job: FinishedJob): Promise<void> {
    if (job.type === 'MEDIA_PROCESS' && job.status === 'SUCCEEDED') {
      const row = await this.prisma.forShop(job.shopId, (tx) =>
        this.media.byJob(tx, job.shopId, job.id),
      );
      if (row?.productId) await this.trigger(job.shopId, row.productId, 'image');
      return;
    }
    if (job.type === TYPE && job.status === 'SUCCEEDED') await this.propose(job);
  }

  /**
   * Proposes the worker's attributes with source AI_EXTRACTED. Idempotent (a re-delivered
   * notification proposes the same values again). Skips: a key or value outside the
   * vocabulary, any measurement (there is none in the result schema; a stray key is dropped),
   * a value the merchant already rejected, and every merchant value (ProvenanceService).
   */
  async propose(job: FinishedJob): Promise<number> {
    const qc = z.object({ enrichment: enrichResultSchema }).safeParse(job.qc);
    if (!qc.success) return 0;
    const input = await this.inputOf(job);
    if (!input) return 0;
    const { productId } = input;
    const rejected = new Set(
      (await this.feedback.attributeDecisions(job.shopId, productId))
        .filter((d) => d.outcome === 'REJECTED' || d.outcome === 'CORRECTED')
        .map((d) => `${d.key}\u0000${d.value ?? ''}`),
    );
    return this.prisma.forShop(job.shopId, async (tx) => {
      const product = await tx.product.findUnique({
        where: { id_shopId: { id: productId, shopId: job.shopId } },
        select: { status: true },
      });
      if (!product || product.status === 'ARCHIVED') return 0;
      // The main images changed while the job ran: its result is stale, and the newer job made by
      // that change proposes instead.
      const main = await this.mainImages(tx, job.shopId, productId);
      if (main.map((m) => m.id).join(',') !== input.refs.map((r) => r.mediaId).join(',')) return 0;
      let written = 0;
      for (const [key, slot] of Object.entries(qc.data.enrichment.attributes)) {
        // A material percentage is a number the model cannot see: never taken from AI.
        const raw =
          key === 'material' && Array.isArray(slot.value)
            ? (slot.value as unknown[]).map((m) =>
                m && typeof m === 'object' ? { ...m, pct: null } : m,
              )
            : slot.value;
        const value = attributeValueSchemas[key as AttributeKey].safeParse(raw);
        if (!value.success) continue;
        if (rejected.has(`${key}\u0000${metaValue(value.data) ?? ''}`)) continue;
        const ok = await this.provenance.proposeAttribute(
          tx,
          job.shopId,
          productId,
          key,
          value.data,
          'AI_EXTRACTED',
          slot.confidence,
        );
        if (ok) written++;
      }
      return written;
    });
  }

  private async inputOf(job: Pick<FinishedJob, 'id' | 'shopId'>): Promise<EnrichInput | null> {
    const raw = await this.prisma.forShop(job.shopId, (tx) =>
      this.jobs.inputOf(tx, job.shopId, job.id, TYPE),
    );
    const input = enrichInputSchema.safeParse(raw);
    return input.success ? input.data : null;
  }

  // ---------- panel ----------

  async suggestions(shopId: string, productId: string): Promise<ProductSuggestions> {
    const decisions = await this.feedback.attributeDecisions(shopId, productId);
    const categories = await this.categories.all();
    return this.prisma.forShop(shopId, async (tx) => {
      const product = await tx.product.findUnique({
        where: { id_shopId: { id: productId, shopId } },
        select: { title: true, description: true, categoryId: true },
      });
      if (!product) throw new DomainError('PRODUCT_NOT_FOUND');
      const [latest] = await this.jobs.forProduct(tx, shopId, TYPE, productId);
      const [done] = await this.jobs.forProduct(tx, shopId, TYPE, productId, {
        status: 'SUCCEEDED',
      });
      const monthStart = jalaliMonthStart();
      const usage = {
        used: await this.jobs.productsWithJobsSince(tx, shopId, TYPE, monthStart),
        cap: await this.cap(tx),
      };
      const status = statusOf(latest);
      const empty = { title: null, description: null, category: null };
      if (!done) return { status, jobId: null, finishedAt: null, usage, ...empty };
      const result = z.object({ enrichment: enrichResultSchema }).safeParse(done.qc);
      if (!result.success) {
        return { status, jobId: done.id, finishedAt: iso(done.finishedAt), usage, ...empty };
      }
      const decided = new Set(decisions.filter((d) => d.jobId === done.id).map((d) => d.key));
      const r = result.data.enrichment;
      const cat = r.category ? categories.find((c) => c.id === r.category?.value) : undefined;
      return {
        status,
        jobId: done.id,
        finishedAt: iso(done.finishedAt),
        usage,
        title:
          r.title && !decided.has('title') && r.title !== product.title.trim() ? r.title : null,
        description:
          r.description &&
          !decided.has('description') &&
          r.description !== (product.description ?? '').trim()
            ? r.description
            : null,
        category:
          r.category && cat?.isLeaf && !decided.has('category') && cat.id !== product.categoryId
            ? { id: cat.id, name: cat.nameFa, confidence: r.category.confidence }
            : null,
      };
    });
  }

  /** Applies (accept) or dismisses a suggested title, description or category (task 3). */
  async decide(
    shopId: string,
    productId: string,
    body: SuggestionDecisionBody,
    userId: string,
  ): Promise<ProductSuggestions> {
    const current = await this.suggestions(shopId, productId);
    if (current.jobId !== body.jobId) throw new DomainError('SUGGESTION_NOT_FOUND');
    const suggested =
      body.field === 'category' ? current.category?.id : (current[body.field] ?? undefined);
    if (!suggested) throw new DomainError('SUGGESTION_NOT_FOUND');
    if (body.accept) {
      const patch =
        body.field === 'category'
          ? { categoryId: suggested }
          : body.field === 'title'
            ? { title: suggested }
            : { description: suggested };
      await this.products.update(shopId, productId, patch);
    }
    await this.feedback.record({
      actor: 'MERCHANT',
      target: 'ATTRIBUTE',
      shopId,
      productId,
      jobId: body.jobId,
      meta: {
        key: body.field,
        outcome: body.accept ? 'ACCEPTED' : 'REJECTED',
        aiValue: body.field === 'category' ? suggested : null,
        userId,
      },
    });
    return this.suggestions(shopId, productId);
  }

  /**
   * Feedback for each AI attribute the merchant confirmed, corrected or removed (docs/06: a
   * correction is a free correct label). Called after PUT attributes has committed.
   */
  async recordAttributeDecisions(
    shopId: string,
    productId: string,
    changes: readonly AiAttributeChange[],
  ): Promise<void> {
    if (changes.length === 0) return;
    const jobId = await this.prisma.forShop(shopId, async (tx) => {
      const [done] = await this.jobs.forProduct(tx, shopId, TYPE, productId, {
        status: 'SUCCEEDED',
      });
      return done?.id ?? null;
    });
    for (const c of changes) {
      const outcome: SuggestionOutcome =
        c.merchantValue === null
          ? 'REJECTED'
          : metaValue(c.merchantValue) === metaValue(c.aiValue)
            ? 'ACCEPTED'
            : 'CORRECTED';
      await this.feedback.record({
        actor: 'MERCHANT',
        target: 'ATTRIBUTE',
        shopId,
        productId,
        jobId,
        meta: {
          key: c.key,
          outcome,
          aiValue: metaValue(c.aiValue),
          merchantValue: metaValue(c.merchantValue),
        },
      });
    }
  }
}

function iso(d: Date | null): string | null {
  return d ? d.toISOString() : null;
}

function statusOf(job: ProductJob | undefined): ProductSuggestions['status'] {
  if (!job) return null;
  if (job.status === 'QUEUED' || job.status === 'RUNNING' || job.status === 'SUCCEEDED') {
    return job.status;
  }
  return 'FAILED';
}

/** Same main images as a job's input, in the same order (Q168). */
function sameImages(jobInput: unknown, next: EnrichInput): boolean {
  const prev = enrichInputSchema.safeParse(jobInput);
  if (!prev.success) return false;
  const ids = (i: EnrichInput) => i.refs.map((r) => r.mediaId).join(',');
  return ids(prev.data) === ids(next);
}
