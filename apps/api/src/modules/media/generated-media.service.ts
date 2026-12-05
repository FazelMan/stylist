import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { type FinishedJob, JobsService } from '../jobs';

const PRODUCING = new Set(['SUCCEEDED', 'NEEDS_REVIEW']);

/**
 * Media rows for AI outputs (M1.5; Decision Q20: the worker writes only `jobs` and
 * GenerationTrace). When a job finishes SUCCEEDED or NEEDS_REVIEW, each output in `job.qc.outputs`
 * becomes `Media{kind=GENERATED, status=PENDING, aiGenerated=true}` in the job's shop. Idempotent:
 * a re-delivered notification (listener reconnect, catch-up scan) creates nothing twice.
 */
@Injectable()
export class GeneratedMediaService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JobsService) private readonly jobs: JobsService,
  ) {}

  onModuleInit(): void {
    this.jobs.onJobFinished(async (job) => {
      await this.createGenerated(job);
    });
    this.jobs.provideOutputMedia((tx, shopId, jobId) => this.outputIds(tx, shopId, jobId));
  }

  /** Creates the missing Media rows of a finished job; returns their count. */
  async createGenerated(job: FinishedJob): Promise<number> {
    if (!PRODUCING.has(job.status) || job.outputs.length === 0) return 0;
    // Only keys under this job's own prefix: a row never points into another shop's files.
    const prefix = `shops/${job.shopId}/jobs/${job.id}/`;
    const outputs = job.outputs.filter((o) => o.key.startsWith(prefix) && !o.key.includes('..'));
    return this.prisma.forShop(job.shopId, async (tx) => {
      // Two API instances may handle the same notification: serialise per job.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${job.id}))`;
      const existing = await tx.media.findMany({
        where: { shopId: job.shopId, jobId: job.id },
        select: { storageKey: true },
      });
      const have = new Set(existing.map((m) => m.storageKey));
      const missing = outputs.filter((o) => !have.has(o.key));
      if (missing.length === 0) return 0;
      const { count } = await tx.media.createMany({
        data: missing.map((o, i) => ({
          shopId: job.shopId,
          kind: 'GENERATED' as const,
          status: 'PENDING' as const,
          storageKey: o.key,
          width: o.width,
          height: o.height,
          bytes: o.bytes,
          sha256: o.sha256,
          aiGenerated: true,
          jobId: job.id,
          position: existing.length + i,
        })),
      });
      return count;
    });
  }

  private async outputIds(tx: TenantTx, shopId: string, jobId: string): Promise<string[]> {
    const rows = await tx.media.findMany({
      where: { shopId, jobId, kind: 'GENERATED' },
      select: { id: true },
      orderBy: { position: 'asc' },
    });
    return rows.map((r) => r.id);
  }
}
