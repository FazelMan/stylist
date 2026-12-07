import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type {
  AdminBatch,
  BatchFilter,
  BatchInvalidRow,
  adminBatchSelectBody,
} from '@stylist/contracts';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { AuditService } from '../audit';
import { UsersService } from '../auth';
import { BillingService } from '../billing';
import {
  type AdminRequestMeta,
  type BatchRecipient,
  type BatchRow,
  CreditsConsoleService,
  CreditsService,
  auditRequest,
} from '../credits';
import { JobsService } from '../jobs';
import { ShopsService } from '../shops';
import { parseBatchCsv } from './batch-csv';

type SelectBody = z.output<typeof adminBatchSelectBody>;

const LOCK_SECONDS = 120;
const DAY_MS = 86_400_000;

interface StoredSelector {
  recipients?: unknown[];
  source?: { kind?: string; invalidRows?: BatchInvalidRow[] };
}

/**
 * Batch grants chosen by a filter or a CSV (docs/07 §5.1 item 5), and the background runner
 * (Q140): `execute` marks the batch RUNNING and returns; the runner grants in chunks of 500 under
 * a Redis lock, so two API instances never run the same batch. A batch left RUNNING by a stopped
 * API is resumed at start-up; per-recipient idempotency keys prevent double grants.
 */
@Injectable()
export class AdminBatchService implements OnApplicationBootstrap {
  private readonly logger = new Logger('AdminBatch');
  private readonly running = new Map<string, Promise<void>>();

  constructor(
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(CreditsConsoleService) private readonly console: CreditsConsoleService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.CREDITS_SCHEDULER) return;
    void this.console.runningBatchIds().then((ids) => {
      for (const id of ids) this.kick(id);
    });
  }

  /** A DRAFT batch from a filter or a CSV; unmatched CSV rows are kept and shown in the preview. */
  async create(
    body: SelectBody,
    actorUserId: string,
    request: AdminRequestMeta,
  ): Promise<AdminBatch> {
    let recipients: BatchRecipient[];
    let invalidRows: BatchInvalidRow[] = [];
    let source: { kind: 'FILTER' | 'CSV'; filter?: BatchFilter; invalidRows?: BatchInvalidRow[] };
    if ('filter' in body) {
      const owners = await this.resolveFilter(body.filter);
      recipients = owners.map((owner) => ({ owner, amount: body.amount }));
      source = { kind: 'FILTER', filter: body.filter };
    } else {
      const parsed = parseBatchCsv(body.csv);
      invalidRows = parsed.invalid;
      const phones = parsed.rows.flatMap((r) => ('phone' in r.target ? [r.target.phone] : []));
      const slugs = parsed.rows.flatMap((r) => ('slug' in r.target ? [r.target.slug] : []));
      const [userIds, shopIds] = await Promise.all([
        this.users.idsByPhones(phones),
        this.shops.idsBySlugs(slugs),
      ]);
      recipients = [];
      for (const r of parsed.rows) {
        const id = 'phone' in r.target ? userIds.get(r.target.phone) : shopIds.get(r.target.slug);
        if (!id) {
          invalidRows.push({ line: r.line, raw: r.raw, reason: 'NOT_FOUND' });
          continue;
        }
        recipients.push({
          owner: 'phone' in r.target ? { userId: id } : { shopId: id },
          amount: r.amount,
        });
      }
      invalidRows.sort((a, b) => a.line - b.line);
      source = { kind: 'CSV', invalidRows };
    }
    if (recipients.length === 0) {
      throw new DomainError('VALIDATION_FAILED', {
        fields: ['recipients'],
        invalidRows,
      });
    }
    const { id } = await this.credits.createBatch({
      name: body.name,
      recipients,
      reasonCode: body.reasonCode,
      reasonText: body.reasonText,
      recipientNote: body.recipientNote,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : undefined,
      actorUserId,
      source,
    });
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'CREDITS_BATCH_CREATED',
      targetType: 'GrantBatch',
      targetId: id,
      meta: {
        source: source.kind,
        recipients: recipients.length,
        invalidRows: invalidRows.length,
        request: auditRequest(request),
      },
    });
    return this.view(await this.console.batch(id));
  }

  /** Starts (or resumes) a previewed batch in the background. */
  async execute(
    batchId: string,
    actorUserId: string,
    request: AdminRequestMeta,
  ): Promise<AdminBatch> {
    await this.console.markRunning(batchId);
    this.kick(batchId, { actorUserId, request });
    return this.view(await this.console.batch(batchId));
  }

  /** Waits for a running batch of this process (tests). */
  async settled(batchId: string): Promise<void> {
    await this.running.get(batchId);
  }

  view(b: BatchRow): AdminBatch {
    const selector = (b.selector ?? {}) as StoredSelector;
    const kind = selector.source?.kind;
    return {
      id: b.id,
      name: b.name,
      status: b.status,
      source: kind === 'FILTER' || kind === 'CSV' ? kind : 'LIST',
      reasonCode: b.reasonCode,
      reasonText: b.reasonText,
      recipientNote: b.recipientNote,
      expiresAt: b.expiresAt?.toISOString() ?? null,
      recipients: Array.isArray(selector.recipients) ? selector.recipients.length : 0,
      previewCount: b.previewCount,
      previewTotal: b.previewTotal,
      doneCount: b.doneCount,
      actorUserId: b.actorUserId,
      createdAt: b.createdAt.toISOString(),
      invalidRows: selector.source?.invalidRows ?? [],
    };
  }

  private kick(
    batchId: string,
    by?: { actorUserId: string; request: AdminRequestMeta },
    retries = 0,
  ): void {
    if (this.running.has(batchId)) return;
    const run = this.run(batchId, by, retries).finally(() => this.running.delete(batchId));
    this.running.set(batchId, run);
  }

  private async run(
    batchId: string,
    by?: { actorUserId: string; request: AdminRequestMeta },
    retries = 0,
  ): Promise<void> {
    const lock = `batch-run:${batchId}`;
    if ((await this.redis.set(lock, '1', 'EX', LOCK_SECONDS, 'NX')) === null) {
      // After a crash the old run's lock lives until its TTL: a resume at start-up tries again
      // once it has expired (a live run elsewhere keeps renewing it, so this stays a no-op).
      if (!by && retries < 3) {
        setTimeout(
          () => {
            this.kick(batchId, undefined, retries + 1);
          },
          (LOCK_SECONDS + 5) * 1000,
        ).unref();
      }
      return;
    }
    try {
      await this.credits.executeBatch(batchId, {
        ...(by ? { actorUserId: by.actorUserId, requestMeta: by.request } : {}),
        onChunk: async () => {
          await this.redis.set(lock, '1', 'EX', LOCK_SECONDS);
        },
      });
    } catch (err) {
      // The batch is FAILED with its progress kept; execute again resumes it.
      this.logger.error({ batchId, err: String(err) }, 'batch run failed');
    } finally {
      await this.redis.del(lock);
    }
  }

  private async resolveFilter(f: BatchFilter): Promise<BatchRecipient['owner'][]> {
    const createdFrom = f.createdFrom ? new Date(f.createdFrom) : undefined;
    const createdTo = f.createdTo ? new Date(f.createdTo) : undefined;
    const since = f.activeDays ? new Date(Date.now() - f.activeDays * DAY_MS) : undefined;
    if (f.target === 'USERS') {
      const ids = await this.users.idsForBatch({
        ...(createdFrom ? { createdFrom } : {}),
        ...(createdTo ? { createdTo } : {}),
        ...(since ? { activeSince: since } : {}),
      });
      return ids.map((userId) => ({ userId }));
    }
    let ids = await this.shops.idsForBatch({
      ...(createdFrom ? { createdFrom } : {}),
      ...(createdTo ? { createdTo } : {}),
    });
    if (since) {
      const active = new Set(await this.jobs.activeShopIds(since));
      ids = ids.filter((id) => active.has(id));
    }
    if (f.planCode) {
      const accounts = await this.console.accounts(await this.billing.accountIdsOnPlan(f.planCode));
      const onPlan = new Set([...accounts.values()].flatMap((a) => (a.shopId ? [a.shopId] : [])));
      ids = ids.filter((id) => onPlan.has(id));
    }
    return ids.map((shopId) => ({ shopId }));
  }
}
