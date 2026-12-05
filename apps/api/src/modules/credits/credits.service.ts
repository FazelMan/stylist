import { Injectable } from '@nestjs/common';
import type { TenantTx } from '../../infra/prisma.service';

/**
 * Credit wallet and ledger (CLAUDE.md rule 5, docs/07). Until M1.6 these are stubs that do
 * nothing (Decision Q98); the call sites already sit where reservation and release belong:
 * reserve when a job is created, release when it is canceled or fails.
 */
@Injectable()
export class CreditsService {
  /* eslint-disable @typescript-eslint/no-unused-vars -- stubs until M1.6 (Q98); the signatures are final */
  /** Reserves `amount` credits for a new job, in the caller's transaction. Stub until M1.6. */
  reserveForJob(tx: TenantTx, shopId: string, jobId: string, amount: number): Promise<void> {
    return Promise.resolve();
  }

  /** Releases a job's reservation (cancel or failure). Stub until M1.6. */
  releaseForJob(tx: TenantTx, shopId: string, jobId: string): Promise<void> {
    return Promise.resolve();
  }
  /* eslint-enable @typescript-eslint/no-unused-vars */
}
