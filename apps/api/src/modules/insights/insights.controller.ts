import { Controller, Get, Inject, Query } from '@nestjs/common';
import { type Insights, insightsQuery } from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { InsightsService } from './insights.service';

/** M2.8: the seller's dashboard; every member may read it. */
@Controller('v1/shops/:shopId/insights')
export class InsightsController {
  constructor(@Inject(InsightsService) private readonly insights: InsightsService) {}

  @Get()
  @ShopRole('VIEWER')
  get(@CurrentShop() a: ShopAccess, @Query() query: Record<string, unknown>): Promise<Insights> {
    const parsed = insightsQuery.safeParse(query);
    if (!parsed.success) throw new DomainError('VALIDATION_FAILED', { fields: ['days'] });
    return this.insights.get(a.shopId, parsed.data.days);
  }
}
