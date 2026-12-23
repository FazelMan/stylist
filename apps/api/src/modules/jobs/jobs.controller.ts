import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  aiStatusStudioType,
  type AiStatus,
  type JobView,
  type ShopRoleName,
} from '@stylist/contracts';
import type { Request, Response } from 'express';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { IdempotencyService } from '../../infra/idempotency.service';
import { type AccessClaims, AuthGuard, CurrentAuth } from '../auth';
import { JobsDoneListener } from './jobs-done.listener';
import { JobsService, isFinal } from './jobs.service';

const RANK: Record<ShopRoleName, number> = { VIEWER: 1, EDITOR: 2, OWNER: 3 };

/**
 * Job status for sellers (M1.5). Not under /v1/shops/:shopId: the job's shop is resolved first
 * and the caller must be a member of it; anyone else gets 404 JOB_NOT_FOUND, so another shop's
 * job ids are not revealed (Decision Q87; listed in tenant-endpoints NOT_SHOP_SCOPED).
 */
@Controller('v1/jobs')
@UseGuards(AuthGuard)
export class JobsController {
  constructor(
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(JobsDoneListener) private readonly listener: JobsDoneListener,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get(':jobId')
  async get(@CurrentAuth() auth: AccessClaims, @Param('jobId') jobId: string): Promise<JobView> {
    const shopId = await this.access(auth, jobId, 'VIEWER');
    return this.jobs.view(shopId, jobId);
  }

  @Post(':jobId/cancel')
  @HttpCode(200)
  async cancel(
    @CurrentAuth() auth: AccessClaims,
    @Param('jobId') jobId: string,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<JobView> {
    const shopId = await this.access(auth, jobId, 'EDITOR');
    return this.idempotency.run(`jobs.cancel:${shopId}`, key, { jobId }, () =>
      this.jobs.cancel(shopId, jobId),
    );
  }

  /**
   * Server-sent events (text/event-stream): the current status first, then `event: status` on
   * every change (jobs_done notification, or the backup poll), closed after a final status.
   * A comment line every JOBS_SSE_HEARTBEAT_MS keeps proxies from closing an idle stream.
   */
  @Get(':jobId/events')
  async events(
    @CurrentAuth() auth: AccessClaims,
    @Param('jobId') jobId: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const shopId = await this.access(auth, jobId, 'VIEWER');
    const first = await this.jobs.view(shopId, jobId);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    let last = '';
    let closed = false;
    const timers: NodeJS.Timeout[] = [];
    let unsubscribe = (): void => undefined;
    const close = (): void => {
      if (closed) return;
      closed = true;
      for (const t of timers) clearInterval(t);
      unsubscribe();
      res.end();
    };
    const send = (view: JobView): void => {
      const body = JSON.stringify(view);
      if (body !== last && !closed) {
        last = body;
        res.write(`event: status\ndata: ${body}\n\n`);
      }
      if (isFinal(view.status)) close();
    };
    let chain: Promise<void> = Promise.resolve();
    const refresh = (): void => {
      chain = chain
        .then(async () => {
          if (!closed) send(await this.jobs.view(shopId, jobId));
        })
        .catch(() => {
          close();
        });
    };
    req.on('close', close);
    send(first);
    if (isFinal(first.status)) return;
    unsubscribe = this.listener.subscribe(jobId, refresh);
    timers.push(setInterval(refresh, this.env.JOBS_SSE_POLL_MS));
    timers.push(
      setInterval(() => {
        if (!closed) res.write(': ping\n\n');
      }, this.env.JOBS_SSE_HEARTBEAT_MS),
    );
  }

  /** Returns the job's shop if the caller has at least `minimum` there; otherwise 404. */
  private async access(auth: AccessClaims, jobId: string, minimum: ShopRoleName): Promise<string> {
    const found = await this.jobs.access(auth.sub, jobId);
    if (!found) throw new DomainError('JOB_NOT_FOUND');
    if (RANK[found.role] < RANK[minimum]) throw new DomainError('SHOP_FORBIDDEN');
    return found.shopId;
  }
}

/**
 * M1.12 «AI در دسترس نیست»: public, so the storefront and the panel can disable the studio and
 * try-on buttons with a clear message (listed in tenant-endpoints NOT_SHOP_SCOPED).
 */
@Controller('v1/public')
export class AiStatusController {
  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

  @Get('ai-status')
  status(
    @Res({ passthrough: true }) res: Response,
    @Query('type') type?: string,
  ): Promise<AiStatus> {
    res.setHeader('Cache-Control', 'public, max-age=15');
    // ADR 0074, ADR 0082: the studio asks about one switched studio type; any other value means
    // the platform.
    return this.jobs.aiStatus(new Date(), aiStatusStudioType(type));
  }
}
