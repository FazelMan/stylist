import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { FeaturesService } from '../../infra/features.service';
import {
  type BatchView,
  FIDELITY_REASONS,
  FREE_REGENERATIONS,
  type FeedbackReason,
  type PhotoshootRequestBody,
  type PhotoshootShotInput,
  type PreflightResult,
  type PublishBatchBody,
  SHOT_TYPES,
  type ShotCell,
  type ShotType,
  batchListSchema,
  photoshootShotInputSchema,
  preflightIssueSchema,
} from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { ProductsService } from '../catalog';
import { FeedbackService } from '../feedback';
import { type BatchJob, type FinishedJob, JobsService, isFinal } from '../jobs';
import {
  GeneratedMediaService,
  StudioMediaService,
  type StudioMediaRow,
  type ZipEntry,
} from '../media';
import { BrandKitService, shotOrder } from './brand-kit.service';
import { type BatchItem, PreflightService } from './preflight.service';

const PRODUCING = new Set(['SUCCEEDED', 'NEEDS_REVIEW']);
/** Shown first in a cell (docs/08 §2 step 8); the rest are «سایر کاندیدها». */
const TOP_IMAGES = 2;
/** Collection shots wait behind single jobs (docs/08 §3 item 2, SCP-0008). */
const BATCH_PRIORITY = -1;
const BATCH_LIST_LIMIT = 50;

const itemsSchema = z
  .array(
    z.object({
      productId: z.string(),
      colorName: z.string().nullable(),
      modelSize: z.string().nullable(),
      garmentKind: z.string().nullable(),
    }),
  )
  .catch([]);
const storedPreflightSchema = z
  .object({ issues: z.array(preflightIssueSchema).catch([]), runnable: z.number().int().catch(0) })
  .catch({ issues: [], runnable: 0 });

interface Cell {
  productId: string;
  shotType: ShotType;
  colorName: string | null;
  jobs: { job: BatchJob; input: PhotoshootShotInput }[];
}

/** Latest job per product × shot; regenerations are later jobs of the same cell. */
function cellsOf(jobs: BatchJob[]): Map<string, Cell> {
  const cells = new Map<string, Cell>();
  for (const job of jobs) {
    if (job.type !== 'PHOTOSHOOT_SHOT') continue;
    const input = photoshootShotInputSchema.safeParse(job.input);
    if (!input.success) continue;
    const key = `${input.data.productId}:${input.data.shotType}`;
    const cell = cells.get(key) ?? {
      productId: input.data.productId,
      shotType: input.data.shotType,
      colorName: input.data.colorName,
      jobs: [],
    };
    cell.jobs.push({ job, input: input.data });
    cells.set(key, cell);
  }
  return cells;
}

const latest = (cell: Cell) => {
  const last = cell.jobs[cell.jobs.length - 1];
  if (!last) throw new Error('empty cell');
  return last;
};

/** Free regenerations used: fidelity reasons that were not charged (Q184). */
function freeUsed(cell: Cell): number {
  return cell.jobs.filter(
    ({ job, input }) =>
      input.regenerate !== null &&
      FIDELITY_REASONS.includes(input.regenerate.reason) &&
      job.costCredits === 0,
  ).length;
}

const safeName = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 60) || 'item';

/**
 * Virtual photoshoot batches (docs/08, M1.7 الف tasks 2, 5 and 6): preflight, one transaction
 * that reserves the whole collection, a review grid, approve / reject / regenerate with a coded
 * reason, and publishing to the storefront or a ZIP.
 */
/** Publishes a batch to an external target (WooCommerce, M1.10). */
export type ExternalPublisher = (
  shopId: string,
  batchId: string,
  featuredShot: ShotType | null,
) => Promise<{ published: number; zipUrl: string | null }>;

@Injectable()
export class PhotoshootService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(StudioMediaService) private readonly media: StudioMediaService,
    @Inject(GeneratedMediaService) private readonly generated: GeneratedMediaService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
    @Inject(PreflightService) private readonly preflightService: PreflightService,
    @Inject(BrandKitService) private readonly brandKits: BrandKitService,
    @Inject(FeaturesService) private readonly features: FeaturesService,
  ) {}

  onModuleInit(): void {
    this.jobs.onJobFinished(async (job) => {
      if (job.type === 'PHOTOSHOOT_SHOT') await this.onShotFinished(job);
    });
  }

  preflight(shopId: string, body: PhotoshootRequestBody): Promise<PreflightResult> {
    return this.prisma.forShop(shopId, async (tx) => {
      return (await this.preflightService.run(tx, shopId, body)).result;
    });
  }

  async list(shopId: string): Promise<z.output<typeof batchListSchema>> {
    return this.prisma.forShop(shopId, async (tx) => {
      const rows = await tx.photoshootBatch.findMany({
        where: { shopId },
        orderBy: { createdAt: 'desc' },
        take: BATCH_LIST_LIMIT,
        select: { id: true, status: true, productIds: true, preflight: true, createdAt: true },
      });
      return rows.map((r) => ({
        id: r.id,
        status: r.status,
        products: r.productIds.length,
        shots: storedPreflightSchema.parse(r.preflight).runnable,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  /**
   * Creates the batch and all its shot jobs in one transaction: the whole collection is reserved
   * at once, or nothing is (docs/08 §4). Preflight runs again; only runnable shots get a job.
   */
  async create(
    shopId: string,
    userId: string,
    body: PhotoshootRequestBody,
    idempotencyKey: string | undefined,
  ): Promise<BatchView> {
    if (!idempotencyKey) throw new DomainError('IDEMPOTENCY_KEY_REQUIRED');
    await this.features.assertEnabled('photoshoot', { shopId });
    return this.prisma.forShop(shopId, async (tx) => {
      const existing = await tx.photoshootBatch.findUnique({
        where: { shopId_idempotencyKey: { shopId, idempotencyKey } },
        select: { id: true },
      });
      if (existing) return this.viewIn(tx, shopId, existing.id);
      const { result, plans, items } = await this.preflightService.run(tx, shopId, body);
      if (plans.length === 0) throw new DomainError('PHOTOSHOOT_NOTHING_TO_RUN');
      const batch = await tx.photoshootBatch.create({
        data: {
          shopId,
          identityPackId: body.identityPackId,
          productIds: [...new Set(plans.map((p) => p.productId))],
          shotTypes: [...new Set(body.shotTypes)],
          status: 'RUNNING',
          preflight: { issues: result.issues, runnable: plans.length } as Prisma.InputJsonValue,
          items: items as unknown as Prisma.InputJsonValue,
          idempotencyKey,
          createdBy: userId,
        },
        select: { id: true },
      });
      for (const plan of plans) {
        await this.jobs.createAiJob(tx, shopId, {
          type: 'PHOTOSHOOT_SHOT',
          input: { ...plan.input, batchId: batch.id },
          userId,
          priority: BATCH_PRIORITY,
          photoshootBatchId: batch.id,
        });
      }
      return this.viewIn(tx, shopId, batch.id);
    });
  }

  view(shopId: string, batchId: string): Promise<BatchView> {
    return this.prisma.forShop(shopId, (tx) => this.viewIn(tx, shopId, batchId));
  }

  /** Approves chosen images of a finished shot; feedback ACCEPTED (docs/06 §3). */
  async approve(
    shopId: string,
    userId: string,
    jobId: string,
    mediaIds: readonly string[],
  ): Promise<BatchView> {
    const { batchId, productId, shotType } = await this.prisma.forShop(shopId, async (tx) => {
      const { job, input, outputs } = await this.shot(tx, shopId, jobId);
      const own = new Set(outputs.map((o) => o.id));
      if (!mediaIds.every((id) => own.has(id))) throw new DomainError('PHOTOSHOOT_IMAGE_INVALID');
      await this.media.setStatus(tx, shopId, mediaIds, 'APPROVED');
      return {
        batchId: job.photoshootBatchId ?? '',
        productId: input.productId,
        shotType: input.shotType,
      };
    });
    await this.feedback.record({
      actor: 'MERCHANT',
      target: 'STUDIO_RESULT',
      shopId,
      jobId,
      productId,
      rating: 5,
      meta: { decision: 'ACCEPTED', shotType, userId, images: mediaIds.length },
    });
    return this.view(shopId, batchId);
  }

  /** Rejects every undecided image of a shot with coded reasons (docs/06 §3). */
  async reject(
    shopId: string,
    userId: string,
    jobId: string,
    reasons: readonly FeedbackReason[],
    comment: string | null,
  ): Promise<BatchView> {
    const { batchId, productId, shotType } = await this.prisma.forShop(shopId, async (tx) => {
      const { job, input, outputs } = await this.shot(tx, shopId, jobId);
      await this.media.setStatus(
        tx,
        shopId,
        outputs.filter((o) => o.status !== 'PUBLISHED').map((o) => o.id),
        'REJECTED',
      );
      return {
        batchId: job.photoshootBatchId ?? '',
        productId: input.productId,
        shotType: input.shotType,
      };
    });
    await this.feedback.record({
      actor: 'MERCHANT',
      target: 'STUDIO_RESULT',
      shopId,
      jobId,
      productId,
      rating: 1,
      reasons,
      comment,
      meta: { decision: 'REJECTED', shotType, userId },
    });
    return this.view(shopId, batchId);
  }

  /**
   * Makes the shot again with the merchant's reason (docs/08 §4): free up to
   * FREE_REGENERATIONS times per shot for a fidelity reason (Q184), otherwise the normal cost.
   */
  async regenerate(
    shopId: string,
    userId: string,
    jobId: string,
    body: { reason: FeedbackReason; comment: string | null },
    idempotencyKey: string | undefined,
  ): Promise<BatchView> {
    const { batchId, productId, shotType, newJobId } = await this.prisma.forShop(
      shopId,
      async (tx) => {
        const { job, input, outputs } = await this.shot(tx, shopId, jobId);
        const batchId = job.photoshootBatchId ?? '';
        await tx.$queryRaw`SELECT id FROM photoshoot_batches WHERE id = ${batchId} AND "shopId" = ${shopId} FOR UPDATE`;
        const cell = cellsOf(await this.jobs.forBatch(tx, shopId, batchId)).get(
          `${input.productId}:${input.shotType}`,
        );
        if (!cell || latest(cell).job.id !== jobId) {
          throw new DomainError('PHOTOSHOOT_SHOT_NOT_READY');
        }
        const free = FIDELITY_REASONS.includes(body.reason) && freeUsed(cell) < FREE_REGENERATIONS;
        const created = await this.jobs.createAiJob(tx, shopId, {
          type: 'PHOTOSHOOT_SHOT',
          input: { ...input, regenerate: { reason: body.reason, comment: body.comment } },
          userId,
          free,
          idempotencyKey: idempotencyKey ? `photoshoot.regenerate:${idempotencyKey}` : undefined,
          photoshootBatchId: batchId,
        });
        if (created.created) {
          await this.media.setStatus(
            tx,
            shopId,
            outputs.filter((o) => o.status === 'PENDING').map((o) => o.id),
            'REJECTED',
          );
          await tx.photoshootBatch.update({
            where: { id_shopId: { id: batchId, shopId } },
            data: { status: 'RUNNING' },
          });
        }
        return {
          batchId,
          productId: input.productId,
          shotType: input.shotType,
          newJobId: created.created ? created.id : null,
        };
      },
    );
    if (newJobId) {
      await this.feedback.record({
        actor: 'MERCHANT',
        target: 'STUDIO_RESULT',
        shopId,
        jobId,
        productId,
        rating: 1,
        reasons: [body.reason],
        comment: body.comment,
        meta: { decision: 'REGENERATE', shotType, userId, newJobId },
      });
    }
    return this.view(shopId, batchId);
  }

  /** Approves the best image of every finished shot that has no decision yet. */
  async approveAll(shopId: string, userId: string, batchId: string): Promise<BatchView> {
    const approved = await this.prisma.forShop(shopId, async (tx) => {
      await this.mustFindBatch(tx, shopId, batchId);
      const cells = cellsOf(await this.jobs.forBatch(tx, shopId, batchId));
      const last = [...cells.values()].map(latest).filter(({ job }) => PRODUCING.has(job.status));
      const outputs = await this.media.outputsOf(
        tx,
        shopId,
        last.map(({ job }) => job.id),
      );
      const done: { jobId: string; productId: string; shotType: ShotType; mediaId: string }[] = [];
      for (const { job, input } of last) {
        const rows = outputs.get(job.id) ?? [];
        const best = rows[0];
        if (!best || rows.some((r) => r.status !== 'PENDING')) continue;
        await this.media.setStatus(tx, shopId, [best.id], 'APPROVED');
        done.push({
          jobId: job.id,
          productId: input.productId,
          shotType: input.shotType,
          mediaId: best.id,
        });
      }
      return done;
    });
    for (const d of approved) {
      await this.feedback.record({
        actor: 'MERCHANT',
        target: 'STUDIO_RESULT',
        shopId,
        jobId: d.jobId,
        productId: d.productId,
        rating: 5,
        meta: { decision: 'ACCEPTED', shotType: d.shotType, userId, bulk: true },
      });
    }
    return this.view(shopId, batchId);
  }

  /**
   * Publishes the approved images (docs/08 §2 step 9, Q186). STOREFRONT: each becomes a product
   * image (AI-generated, processed like an upload), ordered by the Shot List with the featured
   * shot first, before the product's existing images. ZIP: `{sku}_{shot}.jpg` files of the
   * provider's output, provenance kept (rule 8), in shop-private behind a short signed URL.
   */
  private externalPublisher: ExternalPublisher | null = null;

  /** integrations/woocommerce registers the WOOCOMMERCE target (M1.10); none = not connected. */
  setExternalPublisher(publisher: ExternalPublisher): void {
    this.externalPublisher = publisher;
  }

  /** Approved images of a batch per product, in gallery order (featured shot first). */
  private async approvedByProduct(
    tx: TenantTx,
    shopId: string,
    batchId: string,
    target: PublishBatchBody['target'],
    featuredShot: ShotType | null,
  ) {
    const batch = await this.mustFindBatch(tx, shopId, batchId);
    const items = new Map(itemsSchema.parse(batch.items).map((i) => [i.productId, i]));
    const cells = [...cellsOf(await this.jobs.forBatch(tx, shopId, batchId)).values()];
    const jobIds = cells.flatMap((c) => c.jobs.map(({ job }) => job.id));
    const outputs = await this.media.outputsOf(tx, shopId, jobIds);
    const kit = await this.brandKits.getIn(tx, shopId);
    const byProduct = new Map<string, StudioMediaRow[]>();
    for (const cell of cells) {
      for (const { job } of cell.jobs) {
        for (const row of outputs.get(job.id) ?? []) {
          const wanted =
            target === 'ZIP'
              ? row.status === 'APPROVED' || row.status === 'PUBLISHED'
              : row.status === 'APPROVED';
          if (!wanted) continue;
          const list = byProduct.get(cell.productId) ?? [];
          list.push({ ...row, shotType: row.shotType ?? cell.shotType });
          byProduct.set(cell.productId, list);
        }
      }
    }
    for (const [productId, rows] of byProduct) {
      const kind = items.get(productId)?.garmentKind;
      const order = shotOrder(kit, (kind ?? 'OTHER') as Parameters<typeof shotOrder>[1]);
      const rank = (s: ShotType | null) =>
        s === null ? 99 : s === featuredShot ? -1 : order.indexOf(s);
      rows.sort((a, b) => rank(a.shotType) - rank(b.shotType) || a.position - b.position);
    }
    const count = [...byProduct.values()].reduce((n, rows) => n + rows.length, 0);
    return { items, outputs, byProduct, count };
  }

  /**
   * For an external target: approved images per product with short-lived URLs of the provider
   * files (provenance kept). Nothing is changed.
   */
  async approvedForExternal(
    shopId: string,
    batchId: string,
    featuredShot: ShotType | null,
  ): Promise<
    { productId: string; images: { mediaId: string; shotType: ShotType | null; url: string }[] }[]
  > {
    const { byProduct } = await this.prisma.forShop(shopId, (tx) =>
      this.approvedByProduct(tx, shopId, batchId, 'WOOCOMMERCE', featuredShot),
    );
    const out = [];
    for (const [productId, rows] of byProduct) {
      const images = [];
      for (const r of rows) {
        images.push({ mediaId: r.id, shotType: r.shotType, url: await this.media.imageUrl(r) });
      }
      out.push({ productId, images });
    }
    return out;
  }

  /**
   * The external target took these images: they are PUBLISHED, and the batch is DONE once every
   * product went through (`done`).
   */
  async markExternallyPublished(
    shopId: string,
    batchId: string,
    mediaIds: readonly string[],
    done = true,
  ): Promise<void> {
    await this.prisma.forShop(shopId, async (tx) => {
      await this.mustFindBatch(tx, shopId, batchId);
      await this.media.markPublished(tx, shopId, mediaIds);
      if (!done) return;
      await tx.photoshootBatch.update({
        where: { id_shopId: { id: batchId, shopId } },
        data: { status: 'DONE' },
      });
    });
  }

  async publish(
    shopId: string,
    userId: string,
    batchId: string,
    body: PublishBatchBody,
  ): Promise<{ published: number; zipUrl: string | null }> {
    if (body.target === 'WOOCOMMERCE') {
      if (!this.externalPublisher) throw new DomainError('WOOCOMMERCE_NOT_CONNECTED');
      return this.externalPublisher(shopId, batchId, body.featuredShot ?? null);
    }
    return this.prisma.forShop(shopId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM photoshoot_batches WHERE id = ${batchId} AND "shopId" = ${shopId} FOR UPDATE`;
      const { items, outputs, byProduct, count } = await this.approvedByProduct(
        tx,
        shopId,
        batchId,
        body.target,
        body.featuredShot ?? null,
      );

      if (body.target === 'ZIP') {
        if (count === 0) throw new DomainError('PHOTOSHOOT_NOTHING_APPROVED');
        const entries: ZipEntry[] = [];
        const used = new Set<string>();
        for (const [productId, rows] of byProduct) {
          const product = await this.products.view(tx, shopId, productId);
          const color = items.get(productId)?.colorName ?? null;
          const size = items.get(productId)?.modelSize ?? null;
          const sku =
            product.variants.find((v) => v.colorName === color && v.size === size && v.sku)?.sku ??
            product.variants.find((v) => v.colorName === color && v.sku)?.sku ??
            product.variants.find((v) => v.sku)?.sku ??
            productId;
          for (const row of rows) {
            const data = await this.media.read(row);
            if (!data) continue;
            const base = `${safeName(sku)}_${(row.shotType ?? 'SHOT').toLowerCase()}`;
            let name = `${base}.jpg`;
            for (let i = 2; used.has(name); i++) name = `${base}_${i}.jpg`;
            used.add(name);
            entries.push({ name, data });
          }
        }
        const zipKey = await this.media.putZip(shopId, batchId, entries);
        await tx.photoshootBatch.update({
          where: { id_shopId: { id: batchId, shopId } },
          data: { zipKey },
        });
        return { published: entries.length, zipUrl: await this.media.zipUrl(shopId, zipKey) };
      }

      // STOREFRONT. A repeat after a successful publish finds nothing approved: no new copies.
      if (count === 0) {
        const anyPublished = [...outputs.values()].flat().some((r) => r.status === 'PUBLISHED');
        if (!anyPublished) throw new DomainError('PHOTOSHOOT_NOTHING_APPROVED');
        return { published: 0, zipUrl: null };
      }
      for (const [productId, rows] of byProduct) {
        await this.products.lockForUpdate(tx, shopId, productId);
        await this.media.shiftProductImages(tx, shopId, productId, rows.length);
        let position = 0;
        for (const row of rows) {
          await this.media.importToProduct(tx, row, {
            productId,
            colorName: items.get(productId)?.colorName ?? row.colorName,
            position: position++,
            userId,
          });
        }
        await this.media.markPublished(
          tx,
          shopId,
          rows.map((r) => r.id),
        );
        await this.products.touch(tx, shopId, productId);
      }
      await tx.photoshootBatch.update({
        where: { id_shopId: { id: batchId, shopId } },
        data: { status: 'DONE' },
      });
      return { published: count, zipUrl: null };
    });
  }

  /** PHOTOSHOOT_SHOT finished: tag its outputs, and the batch goes to REVIEW when all are done. */
  async onShotFinished(job: FinishedJob): Promise<void> {
    if (PRODUCING.has(job.status)) await this.generated.createGenerated(job);
    await this.prisma.forShop(job.shopId, async (tx) => {
      const row = await this.jobs.batchJob(tx, job.shopId, job.id);
      const input = photoshootShotInputSchema.safeParse(row?.input);
      if (!row?.photoshootBatchId || !input.success) return;
      await this.media.tagShot(tx, job.shopId, job.id, {
        shotType: input.data.shotType,
        colorName: input.data.colorName,
      });
      const batchId = row.photoshootBatchId;
      await tx.$queryRaw`SELECT id FROM photoshoot_batches WHERE id = ${batchId} AND "shopId" = ${job.shopId} FOR UPDATE`;
      const jobs = await this.jobs.forBatch(tx, job.shopId, batchId);
      if (jobs.every((j) => isFinal(j.status))) {
        await tx.photoshootBatch.updateMany({
          where: { id: batchId, shopId: job.shopId, status: 'RUNNING' },
          data: { status: 'REVIEW' },
        });
      }
    });
  }

  // ---------- internals ----------

  private async mustFindBatch(tx: TenantTx, shopId: string, batchId: string) {
    const batch = await tx.photoshootBatch.findUnique({
      where: { id_shopId: { id: batchId, shopId } },
      select: {
        id: true,
        status: true,
        identityPackId: true,
        shotTypes: true,
        createdAt: true,
        preflight: true,
        items: true,
        zipKey: true,
      },
    });
    if (!batch) throw new DomainError('PHOTOSHOOT_BATCH_NOT_FOUND');
    return batch;
  }

  /** A finished shot job of this shop with its outputs. */
  private async shot(tx: TenantTx, shopId: string, jobId: string) {
    const job = await this.jobs.batchJob(tx, shopId, jobId);
    const input = photoshootShotInputSchema.safeParse(job?.input);
    if (!job || job.type !== 'PHOTOSHOOT_SHOT' || !job.photoshootBatchId || !input.success) {
      throw new DomainError('PHOTOSHOOT_SHOT_NOT_FOUND');
    }
    if (!isFinal(job.status)) throw new DomainError('PHOTOSHOOT_SHOT_NOT_READY');
    const outputs = (await this.media.outputsOf(tx, shopId, [jobId])).get(jobId) ?? [];
    return { job, input: input.data, outputs };
  }

  private async viewIn(tx: TenantTx, shopId: string, batchId: string): Promise<BatchView> {
    const batch = await this.mustFindBatch(tx, shopId, batchId);
    const jobs = await this.jobs.forBatch(tx, shopId, batchId);
    const cells = cellsOf(jobs);
    const lastJobs = [...cells.values()].map((c) => latest(c).job.id);
    const outputs = await this.media.outputsOf(tx, shopId, lastJobs);
    const stored = storedPreflightSchema.parse(batch.preflight);
    const items = itemsSchema.parse(batch.items);
    const order = (s: ShotType) => SHOT_TYPES.indexOf(s);

    const rows: BatchView['rows'] = [];
    for (const item of items) {
      const productCells = [...cells.values()]
        .filter((c) => c.productId === item.productId)
        .sort((a, b) => order(a.shotType) - order(b.shotType));
      if (productCells.length === 0) continue;
      const title = await this.products
        .view(tx, shopId, item.productId)
        .then((p) => p.title)
        .catch(() => '');
      const shots: ShotCell[] = [];
      for (const cell of productCells) {
        const { job } = latest(cell);
        const images = await this.images(outputs.get(job.id) ?? []);
        shots.push({
          shotType: cell.shotType,
          jobId: job.id,
          status: job.status,
          errorCode: job.errorCode,
          images: images.slice(0, TOP_IMAGES),
          others: images.slice(TOP_IMAGES),
          qc: job.checks,
          regenerations: cell.jobs.length - 1,
          freeRegenerationsLeft: Math.max(0, FREE_REGENERATIONS - freeUsed(cell)),
        });
      }
      const firstCell = productCells.find((c) => c.shotType !== 'BACK_FULL') ?? productCells[0];
      const garmentId = firstCell
        ? latest(firstCell).input.refs.find((r) => r.role === 'GARMENT')?.mediaId
        : undefined;
      const garmentRow = garmentId ? await this.media.find(tx, shopId, garmentId) : null;
      rows.push({
        productId: item.productId,
        title,
        colorName: item.colorName,
        garmentRef: garmentRow
          ? { mediaId: garmentRow.id, url: await this.media.imageUrl(garmentRow) }
          : null,
        shots,
      });
    }
    return {
      id: batch.id,
      status: batch.status,
      identityPackId: batch.identityPackId,
      shotTypes: batch.shotTypes,
      createdAt: batch.createdAt.toISOString(),
      costCredits: jobs.reduce((n, j) => n + j.costCredits, 0),
      issues: stored.issues,
      rows,
      zipUrl: await this.media.zipUrl(shopId, batch.zipKey),
    };
  }

  private async images(rows: StudioMediaRow[]): Promise<ShotCell['images']> {
    const out: ShotCell['images'] = [];
    for (const r of rows) {
      out.push({
        mediaId: r.id,
        url: await this.media.imageUrl(r),
        status: r.status,
        rank: r.position,
      });
    }
    return out;
  }
}

export type { BatchItem };
