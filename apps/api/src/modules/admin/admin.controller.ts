import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  adminBatchBody,
  adminFreezeBody,
  adminGrantBody,
  adminReverseBody,
  stepUpBody,
} from '@stylist/contracts';
import type { Request } from 'express';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { IdempotencyService } from '../../infra/idempotency.service';
import { type AccessClaims, CurrentAuth } from '../auth';
import { type AdminRequestMeta, CreditsService, type WalletOwnerRef } from '../credits';
import { AdminAuthService } from './admin-auth.service';
import { AdminChange, AdminRead, SuperAdminOnly } from './admin.guards';

function requireKey(key: string | undefined): string {
  if (!key) throw new DomainError('VALIDATION_FAILED', { fields: ['Idempotency-Key'] });
  return key;
}

/** IP and User-Agent for the audit entry of an admin change (docs/07 §6). */
function requestMeta(req: Request): AdminRequestMeta {
  return { ip: req.ip, userAgent: req.get('user-agent') };
}

/** TOTP step-up for SUPER_ADMIN (docs/07 §6, Q113). */
@Controller('v1/admin/auth')
export class AdminAuthController {
  constructor(@Inject(AdminAuthService) private readonly admin: AdminAuthService) {}

  @Post('step-up')
  @HttpCode(200)
  @SuperAdminOnly()
  async stepUp(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(stepUpBody)) body: z.output<typeof stepUpBody>,
  ) {
    return this.admin.stepUp(auth.sub, body.code);
  }
}

/**
 * Admin credits API (docs/07 §5, Q113; console UI in M1.11). Reads: SUPPORT and SUPER_ADMIN.
 * Changes: SUPER_ADMIN with a fresh step-up; each one is in AuditLog (CreditsService).
 */
@Controller('v1/admin/credits')
export class AdminCreditsController {
  constructor(
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get('accounts/:accountId')
  @AdminRead()
  async account(@Param('accountId') accountId: string) {
    const wallet = await this.credits.get(accountId);
    return {
      ...(await this.credits.summary(accountId)),
      shopId: wallet.shopId,
      userId: wallet.userId,
    };
  }

  @Get('accounts/:accountId/ledger')
  @AdminRead()
  async ledger(@Param('accountId') accountId: string, @Query('cursor') cursor?: string) {
    await this.credits.get(accountId);
    return this.credits.ledger(accountId, { cursor });
  }

  /** Grant or deduct; the Idempotency-Key is required and is also the grant's unique key. */
  @Post('grants')
  @AdminChange()
  async grant(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(adminGrantBody)) body: z.output<typeof adminGrantBody>,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: Request,
  ) {
    const idem = requireKey(key);
    const owner: WalletOwnerRef = body.shopId
      ? { shopId: body.shopId }
      : { userId: body.userId ?? '' };
    return this.idempotency.run(`admin.grant:${auth.sub}`, idem, body, () =>
      this.credits.adminGrant({
        owner,
        direction: body.direction,
        amount: body.amount,
        reasonCode: body.reasonCode,
        reasonText: body.reasonText,
        recipientNote: body.recipientNote,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : undefined,
        idempotencyKey: `admin:${idem}`,
        actorUserId: auth.sub,
        requestMeta: requestMeta(req),
      }),
    );
  }

  @Post('grants/:grantId/reverse')
  @HttpCode(200)
  @AdminChange()
  async reverse(
    @CurrentAuth() auth: AccessClaims,
    @Param('grantId') grantId: string,
    @Body(new ZodBodyPipe(adminReverseBody)) body: z.output<typeof adminReverseBody>,
    @Req() req: Request,
  ) {
    return this.credits.reverseGrant(grantId, body.reasonText, auth.sub, requestMeta(req));
  }

  @Post('accounts/:accountId/freeze')
  @HttpCode(200)
  @AdminChange()
  async freeze(
    @CurrentAuth() auth: AccessClaims,
    @Param('accountId') accountId: string,
    @Body(new ZodBodyPipe(adminFreezeBody)) body: z.output<typeof adminFreezeBody>,
    @Req() req: Request,
  ) {
    return this.credits.freeze(accountId, body.reason, auth.sub, requestMeta(req));
  }

  @Post('accounts/:accountId/unfreeze')
  @HttpCode(200)
  @AdminChange()
  async unfreeze(
    @CurrentAuth() auth: AccessClaims,
    @Param('accountId') accountId: string,
    @Req() req: Request,
  ) {
    return this.credits.unfreeze(accountId, auth.sub, requestMeta(req));
  }

  @Post('batches')
  @AdminChange()
  async createBatch(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(adminBatchBody)) body: z.output<typeof adminBatchBody>,
  ) {
    return this.credits.createBatch({
      ...body,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : undefined,
      actorUserId: auth.sub,
    });
  }

  @Post('batches/:batchId/preview')
  @HttpCode(200)
  @AdminChange()
  async preview(@Param('batchId') batchId: string) {
    return this.credits.previewBatch(batchId);
  }

  /** Runs (or resumes) a previewed batch. */
  @Post('batches/:batchId/execute')
  @HttpCode(200)
  @AdminChange()
  async execute(
    @CurrentAuth() auth: AccessClaims,
    @Param('batchId') batchId: string,
    @Req() req: Request,
  ) {
    return this.credits.executeBatch(batchId, {
      actorUserId: auth.sub,
      requestMeta: requestMeta(req),
    });
  }
}
