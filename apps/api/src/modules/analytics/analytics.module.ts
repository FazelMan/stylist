import { Module } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';

/**
 * Product analytics (docs/06 §6, ADR 0017). Imports nothing, so every module may record events;
 * the public batch endpoint lives with the storefront, which resolves the shop.
 */
@Module({
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
