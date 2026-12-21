import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  aiAccountAddSchema,
  aiAccountKeySchema,
  aiAccountOrderSchema,
  aiAccountUpdateSchema,
  aiProviderPolicySchema,
  aiProviderSchema,
  type AiAccountAdd,
  type AiAccountUpdate,
  type AiProviderPolicy,
} from '@stylist/contracts';
import type { Request } from 'express';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { AiAccountsService } from '../../infra/ai-accounts/ai-accounts.service';
import { AuditService } from '../audit';
import { CurrentAuth, type AccessClaims } from '../auth';
import { auditRequest } from '../credits';
import { requestMeta } from './admin-http';
import { AdminChange, SuperAdminOnly } from './admin.guards';

const id = z.string().min(1).max(64);

/**
 * ADR 0075: the AI accounts page of the central console. SUPER_ADMIN only; changes need the
 * step-up. Keys come in, never go out (only the masked form), and never reach the audit log.
 */
@Controller('v1/admin')
export class AiAccountsController {
  constructor(
    @Inject(AiAccountsService) private readonly accounts: AiAccountsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get('ai-accounts')
  @SuperAdminOnly()
  @Header('Cache-Control', 'private, no-store')
  dashboard() {
    return this.accounts.dashboard();
  }

  @Post('ai-accounts')
  @AdminChange()
  @Header('Cache-Control', 'no-store')
  async add(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(aiAccountAddSchema)) body: AiAccountAdd,
    @Req() req: Request,
  ) {
    const account = await this.accounts.add(body, auth.sub);
    await this.record(auth, req, account.id, 'add', { provider: body.provider, name: body.name });
    return account;
  }

  @Post('ai-accounts/check-all')
  @AdminChange()
  async checkAll(@CurrentAuth() auth: AccessClaims, @Req() req: Request) {
    const checked = await this.accounts.checkAll();
    await this.record(auth, req, 'all', 'check-all', { checked });
    return { checked };
  }

  @Post('ai-accounts/order')
  @AdminChange()
  async reorder(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(aiAccountOrderSchema)) body: z.infer<typeof aiAccountOrderSchema>,
    @Req() req: Request,
  ) {
    await this.accounts.reorder(body.provider, body.ids, auth.sub);
    await this.record(auth, req, body.provider, 'reorder', { ids: body.ids });
    return { ok: true as const };
  }

  @Patch('ai-accounts/:id')
  @AdminChange()
  async update(
    @CurrentAuth() auth: AccessClaims,
    @Param('id') raw: string,
    @Body(new ZodBodyPipe(aiAccountUpdateSchema)) body: AiAccountUpdate,
    @Req() req: Request,
  ) {
    const account = await this.accounts.update(this.id(raw), body, auth.sub);
    await this.record(auth, req, account.id, 'update', { ...body });
    return account;
  }

  @Put('ai-accounts/:id/key')
  @AdminChange()
  @Header('Cache-Control', 'no-store')
  async rotateKey(
    @CurrentAuth() auth: AccessClaims,
    @Param('id') raw: string,
    @Body(new ZodBodyPipe(aiAccountKeySchema)) body: { key: string },
    @Req() req: Request,
  ) {
    const account = await this.accounts.rotateKey(this.id(raw), body.key, auth.sub);
    await this.record(auth, req, account.id, 'rotate-key', { maskedKey: account.maskedKey });
    return account;
  }

  @Post('ai-accounts/:id/check')
  @AdminChange()
  async check(@CurrentAuth() auth: AccessClaims, @Param('id') raw: string, @Req() req: Request) {
    const account = await this.accounts.check(this.id(raw));
    await this.record(auth, req, account.id, 'check', { health: account.health });
    return account;
  }

  @Delete('ai-accounts/:id')
  @AdminChange()
  async remove(@CurrentAuth() auth: AccessClaims, @Param('id') raw: string, @Req() req: Request) {
    const accountId = this.id(raw);
    await this.accounts.remove(accountId);
    await this.record(auth, req, accountId, 'remove', {});
    return { ok: true as const };
  }

  @Put('ai-providers/:provider/policy')
  @AdminChange()
  async policy(
    @CurrentAuth() auth: AccessClaims,
    @Param('provider') raw: string,
    @Body(new ZodBodyPipe(aiProviderPolicySchema)) body: AiProviderPolicy,
    @Req() req: Request,
  ) {
    const provider = aiProviderSchema.safeParse(raw);
    if (!provider.success) throw new DomainError('AI_PROVIDER_UNKNOWN');
    const saved = await this.accounts.setPolicy(provider.data, body, auth.sub);
    await this.record(auth, req, provider.data, 'policy', { ...saved });
    return saved;
  }

  private id(raw: string): string {
    const parsed = id.safeParse(raw);
    if (!parsed.success) throw new DomainError('AI_ACCOUNT_NOT_FOUND');
    return parsed.data;
  }

  private record(
    auth: AccessClaims,
    req: Request,
    targetId: string,
    operation: string,
    meta: Record<string, unknown>,
  ) {
    return this.audit.record({
      actorUserId: auth.sub,
      shopId: null,
      action: 'AI_ACCOUNT_CHANGED',
      targetType: 'AiAccount',
      targetId,
      meta: JSON.parse(
        JSON.stringify({ operation, ...meta, request: auditRequest(requestMeta(req)) }),
      ) as object,
    });
  }
}
