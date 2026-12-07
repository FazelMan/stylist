import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Logger,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  type AdminAccountUsage,
  type AdminBatch,
  type AdminGrantRow,
  type AdminOverview,
  type AutoGrants,
  type Pricing,
  adminBatchBody,
  adminBatchReverseBody,
  adminBatchSelectBody,
  adminFreezeBody,
  adminGrantBody,
  adminReverseBody,
  autoGrantUpdateBody,
  ledgerKindSchema,
  pricingSchema,
} from '@stylist/contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { IdempotencyService } from '../../infra/idempotency.service';
import { AuditService } from '../audit';
import { type AccessClaims, CurrentAuth } from '../auth';
import { BillingService } from '../billing';
import {
  CreditsConsoleService,
  CreditsService,
  type WalletOwnerRef,
  auditRequest,
} from '../credits';
import { AdminBatchService } from './admin-batch.service';
import { AdminConsoleService } from './admin-console.service';
import { queryBool, queryDate, requestMeta, requireKey } from './admin-http';
import { AdminChange, AdminRead } from './admin.guards';

const DAY_MS = 86_400_000;
const batchCreateBody = z.union([adminBatchBody, adminBatchSelectBody]);
const EXPORT_COLUMNS = [
  'createdAt',
  'id',
  'accountId',
  'ownerType',
  'shopId',
  'userId',
  'kind',
  'amount',
  'balanceAfter',
  'reservedAfter',
  'jobId',
  'paymentId',
  'grantId',
  'batchId',
  'actorUserId',
  'noteFa',
] as const;

/** RFC 4180 cell; a leading = + - @ is prefixed so Excel never runs it as a formula. */
function csvCell(v: string | number | Date | null): string {
  if (v === null) return '';
  let s = v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@]/.test(s) && !/^-?\d+$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function parseKinds(v: string | undefined): z.infer<typeof ledgerKindSchema>[] | undefined {
  if (!v) return undefined;
  const parsed = z.array(ledgerKindSchema).safeParse(v.split(','));
  if (!parsed.success) throw new DomainError('VALIDATION_FAILED', { fields: ['kind'] });
  return parsed.data;
}

/**
 * Central credits console API (docs/07 §5.2, M1.11). Reads: SUPPORT and SUPER_ADMIN with a
 * console session. Changes: SUPER_ADMIN with a fresh step-up; each one is in AuditLog.
 */
@Controller('v1/admin/credits')
export class AdminCreditsController {
  private readonly logger = new Logger('AdminCredits');

  constructor(
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(CreditsConsoleService) private readonly creditsConsole: CreditsConsoleService,
    @Inject(AdminConsoleService) private readonly adminConsole: AdminConsoleService,
    @Inject(AdminBatchService) private readonly batches: AdminBatchService,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get('overview')
  @AdminRead()
  overview(@Query('from') from?: string, @Query('to') to?: string): Promise<AdminOverview> {
    const now = new Date();
    return this.adminConsole.overview(
      queryDate(from, new Date(now.getTime() - 30 * DAY_MS), 'from'),
      queryDate(to, now, 'to'),
      now,
    );
  }

  @Get('accounts')
  @AdminRead()
  accounts(
    @Query('q') q?: string,
    @Query('ownerType') ownerType?: string,
    @Query('frozen') frozen?: string,
    @Query('lowBalance') lowBalance?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.adminConsole.searchAccounts({
      q,
      ownerType: ownerType === 'SHOP' || ownerType === 'USER' ? ownerType : undefined,
      frozen: queryBool(frozen),
      lowBalance: queryBool(lowBalance),
      cursor,
    });
  }

  @Get('accounts/:accountId')
  @AdminRead()
  async account(@Param('accountId') accountId: string) {
    const wallet = await this.credits.get(accountId);
    const [summary, label, plan] = await Promise.all([
      this.credits.summary(accountId),
      this.adminConsole.accountLabel(accountId),
      this.billing.activePlan(accountId),
    ]);
    return {
      ...summary,
      plan,
      shopId: wallet.shopId,
      userId: wallet.userId,
      ...label,
    };
  }

  @Get('accounts/:accountId/ledger')
  @AdminRead()
  async ledger(
    @Param('accountId') accountId: string,
    @Query('cursor') cursor?: string,
    @Query('kind') kind?: string,
  ) {
    await this.credits.get(accountId);
    return this.credits.ledger(accountId, { cursor, kinds: parseKinds(kind) });
  }

  @Get('accounts/:accountId/usage')
  @AdminRead()
  async usage(@Param('accountId') accountId: string): Promise<AdminAccountUsage> {
    await this.credits.get(accountId);
    return this.adminConsole.usage(accountId);
  }

  @Get('accounts/:accountId/grants')
  @AdminRead()
  async grants(@Param('accountId') accountId: string): Promise<{ items: AdminGrantRow[] }> {
    return { items: await this.creditsConsole.grants(accountId) };
  }

  /**
   * Grant or deduct; the Idempotency-Key is required and is also the grant's unique key. A
   * recipient without a wallet gets one. `notify` tells the recipient (in-app, SMS optional).
   */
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
    return this.idempotency.run(`admin.grant:${auth.sub}`, idem, body, async () => {
      const result = await this.credits.adminGrant({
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
      });
      if (body.notify || body.notifySms) {
        // The grant is committed: a failed notice must not turn it into an error (and a retry).
        await this.adminConsole
          .notifyGrant(
            owner,
            body.direction,
            body.amount,
            body.recipientNote,
            body.notifySms === true,
          )
          .catch((err: unknown) => {
            this.logger.warn({ err: String(err) }, 'grant notification failed');
          });
      }
      return result;
    });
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

  // ---------- batches ----------

  @Get('batches')
  @AdminRead()
  async listBatches(
    @Query('cursor') cursor?: string,
  ): Promise<{ items: AdminBatch[]; nextCursor: string | null }> {
    const page = await this.creditsConsole.batches(cursor);
    return { items: page.items.map((b) => this.batches.view(b)), nextCursor: page.nextCursor };
  }

  @Get('batches/:batchId')
  @AdminRead()
  async getBatch(@Param('batchId') batchId: string): Promise<AdminBatch> {
    return this.batches.view(await this.creditsConsole.batch(batchId));
  }

  /** A DRAFT batch from an explicit list, a filter or a CSV (docs/07 §5.1 item 5). */
  @Post('batches')
  @AdminChange()
  async createBatch(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(batchCreateBody)) body: z.output<typeof batchCreateBody>,
    @Req() req: Request,
  ): Promise<AdminBatch> {
    if ('recipients' in body) {
      const { id } = await this.credits.createBatch({
        ...body,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : undefined,
        actorUserId: auth.sub,
      });
      await this.audit.record({
        actorUserId: auth.sub,
        shopId: null,
        action: 'CREDITS_BATCH_CREATED',
        targetType: 'GrantBatch',
        targetId: id,
        meta: { source: 'LIST', recipients: body.recipients.length },
      });
      return this.batches.view(await this.creditsConsole.batch(id));
    }
    return this.batches.create(body, auth.sub, requestMeta(req));
  }

  @Post('batches/:batchId/preview')
  @HttpCode(200)
  @AdminChange()
  async preview(
    @CurrentAuth() auth: AccessClaims,
    @Param('batchId') batchId: string,
    @Req() req: Request,
  ) {
    const result = await this.credits.previewBatch(batchId);
    await this.audit.record({
      actorUserId: auth.sub,
      shopId: null,
      action: 'CREDITS_BATCH_PREVIEWED',
      targetType: 'GrantBatch',
      targetId: batchId,
      meta: {
        count: result.count,
        total: result.total,
        invalid: result.invalid.length,
        request: auditRequest(requestMeta(req)),
      },
    });
    return result;
  }

  /** Starts (or resumes) a previewed batch in the background (Q140); poll GET /batches/:id. */
  @Post('batches/:batchId/execute')
  @HttpCode(202)
  @AdminChange()
  async execute(
    @CurrentAuth() auth: AccessClaims,
    @Param('batchId') batchId: string,
    @Req() req: Request,
  ): Promise<AdminBatch> {
    return this.batches.execute(batchId, auth.sub, requestMeta(req));
  }

  @Post('batches/:batchId/reverse')
  @HttpCode(200)
  @AdminChange()
  async reverseBatch(
    @CurrentAuth() auth: AccessClaims,
    @Param('batchId') batchId: string,
    @Body(new ZodBodyPipe(adminBatchReverseBody)) body: z.output<typeof adminBatchReverseBody>,
    @Req() req: Request,
  ) {
    return this.creditsConsole.reverseBatch(batchId, body.reasonText, auth.sub, requestMeta(req));
  }

  // ---------- pricing and auto-grants ----------

  @Get('pricing')
  @AdminRead()
  pricing(): Promise<Pricing> {
    return this.adminConsole.pricing();
  }

  @Put('pricing')
  @AdminChange()
  setPricing(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(pricingSchema)) body: Pricing,
    @Req() req: Request,
  ): Promise<Pricing> {
    return this.adminConsole.setPricing(body, auth.sub, requestMeta(req));
  }

  @Get('auto-grants')
  @AdminRead()
  async autoGrants(): Promise<AutoGrants> {
    const [rules, plans] = await Promise.all([
      this.creditsConsole.autoGrantRules(),
      this.billing.plans(),
    ]);
    return {
      rules,
      plans: plans.map((p) => ({
        code: p.code,
        nameFa: p.nameFa,
        monthlyCredits: p.monthlyCredits,
      })),
    };
  }

  @Put('auto-grants/:ruleId')
  @AdminChange()
  updateAutoGrant(
    @CurrentAuth() auth: AccessClaims,
    @Param('ruleId') ruleId: string,
    @Body(new ZodBodyPipe(autoGrantUpdateBody)) body: z.output<typeof autoGrantUpdateBody>,
    @Req() req: Request,
  ) {
    return this.creditsConsole.updateAutoGrantRule(ruleId, body, auth.sub, requestMeta(req));
  }

  // ---------- export ----------

  /** Ledger rows as CSV (UTF-8 with BOM for Excel), streamed page by page; the export is audited. */
  @Get('export')
  @AdminRead()
  async export(
    @CurrentAuth() auth: AccessClaims,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('kind') kind: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const now = new Date();
    const start = queryDate(from, new Date(now.getTime() - 30 * DAY_MS), 'from');
    const end = queryDate(to, now, 'to');
    const kinds = parseKinds(kind);
    if (kinds && kinds.length !== 1)
      throw new DomainError('VALIDATION_FAILED', { fields: ['kind'] });
    await this.audit.record({
      actorUserId: auth.sub,
      shopId: null,
      action: 'CREDITS_EXPORTED',
      targetType: 'CreditLedger',
      targetId: `${start.toISOString()}..${end.toISOString()}`,
      meta: { kind: kind ?? null, request: auditRequest(requestMeta(req)) },
    });
    const name = `credit-ledger-${start.toISOString().slice(0, 10)}-${end.toISOString().slice(0, 10)}.csv`;
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${name}"`);
    res.setHeader('cache-control', 'no-store');
    res.write(`\uFEFF${EXPORT_COLUMNS.join(',')}\r\n`);
    for await (const page of this.creditsConsole.exportLedger(start, end, kinds?.[0])) {
      res.write(
        page.map((r) => EXPORT_COLUMNS.map((c) => csvCell(r[c])).join(',')).join('\r\n') + '\r\n',
      );
    }
    res.end();
  }
}
