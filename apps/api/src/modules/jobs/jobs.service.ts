import { Injectable } from '@nestjs/common';
import { mediaProcessInputSchema } from '@stylist/contracts';
import type { TenantTx } from '../../infra/prisma.service';

/**
 * The shared job queue (table `jobs`, docs/01 §4). M1.3 only enqueues MEDIA_PROCESS (Decision
 * Q60): not an AI job, so no credits are reserved and no Model Router is involved. M1.5 adds the
 * AI job types, credit reservation and status polling.
 */
@Injectable()
export class JobsService {
  /** Queues processing of one uploaded image, in the caller's transaction. Returns the job id. */
  async enqueueMediaProcess(
    tx: TenantTx,
    shopId: string,
    mediaId: string,
    userId: string,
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

  /** errorCode of each job (for media rejected by the worker). */
  async errorCodes(tx: TenantTx, shopId: string, jobIds: string[]): Promise<Map<string, string>> {
    if (jobIds.length === 0) return new Map();
    const rows = await tx.job.findMany({
      where: { shopId, id: { in: jobIds }, errorCode: { not: null } },
      select: { id: true, errorCode: true },
    });
    return new Map(rows.flatMap((r) => (r.errorCode ? [[r.id, r.errorCode] as const] : [])));
  }
}
