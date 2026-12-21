import { Body, Controller, Get, HttpCode, Inject, Post, Query } from '@nestjs/common';
import {
  type AdminCostReport,
  type AdminPricing,
  adminOpsEndpoints as ep,
  costGroupSchema,
} from '@stylist/contracts';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { type AccessClaims, CurrentAuth } from '../auth';
import { queryDate } from './admin-http';
import { AdminChange, SuperAdminOnly } from './admin.guards';
import { CostPricingService } from './cost-pricing.service';

const DAY_MS = 86_400_000;
const MAX_DAYS = 92;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * ADR 0080: what the platform pays for AI, per shop, model, section and day, in rial at the
 * dollar rate of each moment, against the credits charged at the credit value of their moment.
 * SUPER_ADMIN only (reads too: it is the platform's own economics); changes need a step-up.
 */
@Controller('v1/admin')
export class AdminCostsController {
  constructor(@Inject(CostPricingService) private readonly pricing: CostPricingService) {}

  @Get('cost-report')
  @SuperAdminOnly()
  report(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('shopId') shopId?: string,
    @Query('groupBy') groupBy?: string,
  ): Promise<AdminCostReport> {
    const end = queryDate(to, new Date(), 'to');
    const start = queryDate(from, new Date(end.getTime() - 30 * DAY_MS), 'from');
    if (start >= end || end.getTime() - start.getTime() > MAX_DAYS * DAY_MS)
      throw new DomainError('VALIDATION_FAILED', { fields: ['from', 'to'] });
    const group = costGroupSchema.safeParse(groupBy || 'DAY');
    if (!group.success) throw new DomainError('VALIDATION_FAILED', { fields: ['groupBy'] });
    if (shopId && !ID.test(shopId))
      throw new DomainError('VALIDATION_FAILED', { fields: ['shopId'] });
    return this.pricing.report(start, end, shopId || null, group.data);
  }

  @Get('pricing')
  @SuperAdminOnly()
  view(): Promise<AdminPricing> {
    return this.pricing.view();
  }

  @Post('pricing/credit')
  @HttpCode(200)
  @AdminChange()
  setCredit(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(ep.setCreditPrice.request))
    body: z.output<typeof ep.setCreditPrice.request>,
  ): Promise<AdminPricing> {
    return this.pricing.setCreditPrice(auth.sub, body.rialPerCredit);
  }

  @Post('pricing/usd-rate')
  @HttpCode(200)
  @AdminChange()
  setUsdRate(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(ep.setUsdRate.request)) body: z.output<typeof ep.setUsdRate.request>,
  ): Promise<AdminPricing> {
    return this.pricing.setUsdRate(auth.sub, body.rialPerUsd);
  }

  @Post('pricing/model')
  @HttpCode(200)
  @AdminChange()
  setModel(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(ep.setModelPrice.request))
    body: z.output<typeof ep.setModelPrice.request>,
  ): Promise<AdminPricing> {
    return this.pricing.setModelPrice(auth.sub, body);
  }
}
