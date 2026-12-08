import { Body, Controller, Get, Inject, Put, Req } from '@nestjs/common';
import { type ReferralPricing, referralPricingSchema } from '@stylist/contracts';
import type { Request } from 'express';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { type AccessClaims, CurrentAuth } from '../auth';
import { ReferralsService } from '../billing';
import { requestMeta } from './admin-http';
import { AdminChange, AdminRead } from './admin.guards';

/**
 * M2.9 (ADR 0028): the price model of order clicks from public search [مدل قیمت پیکربندی].
 * Changed only by SUPER_ADMIN with step-up (AdminChange), recorded in AuditLog.
 */
@Controller('v1/admin/referral-pricing')
export class AdminReferralsController {
  constructor(@Inject(ReferralsService) private readonly referrals: ReferralsService) {}

  @Get()
  @AdminRead()
  pricing(): Promise<ReferralPricing> {
    return this.referrals.pricing();
  }

  @Put()
  @AdminChange()
  setPricing(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(referralPricingSchema)) body: ReferralPricing,
    @Req() req: Request,
  ): Promise<ReferralPricing> {
    return this.referrals.setPricing(body, auth.sub, requestMeta(req));
  }
}
