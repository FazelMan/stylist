import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import {
  type TrendDashboard,
  type TrendReport,
  seasonKeySchema,
  trendDashboardQuery,
} from '@stylist/contracts';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { TrendsService } from './trends.service';

/** M3.6 (ADR 0034): published seasonal reports, open to everyone (aggregated and anonymous). */
@Controller('v1/public/trends')
export class PublicTrendsController {
  constructor(@Inject(TrendsService) private readonly trends: TrendsService) {}

  @Get('reports')
  reports(): Promise<{ items: { season: string; publishedAt: string }[] }> {
    return this.trends.publicReports();
  }

  @Get('reports/:season')
  report(@Param('season') season: string): Promise<TrendReport> {
    if (!seasonKeySchema.safeParse(season).success) {
      throw new DomainError('TRENDS_REPORT_NOT_FOUND');
    }
    return this.trends.publicReport(season);
  }
}

/** M3.6: the paid dashboard of a shop (a dashboard plan or a contract). */
@Controller('v1/shops/:shopId/trends')
export class TrendsDashboardController {
  constructor(@Inject(TrendsService) private readonly trends: TrendsService) {}

  @Get()
  @ShopRole('VIEWER')
  dashboard(
    @CurrentShop() a: ShopAccess,
    @Query(new ZodBodyPipe(trendDashboardQuery)) q: z.output<typeof trendDashboardQuery>,
  ): Promise<TrendDashboard> {
    return this.trends.dashboard(a.shopId, q.from, q.to);
  }
}
