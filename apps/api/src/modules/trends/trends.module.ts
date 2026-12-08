import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { BillingModule } from '../billing';
import { CatalogModule } from '../catalog';
import { CreditsModule } from '../credits';
import { JobsModule } from '../jobs';
import { SearchModule } from '../search';
import { ShopsModule } from '../shops';
import { StorefrontModule } from '../storefront';
import { PublicTrendsController, TrendsDashboardController } from './trends.controller';
import { TrendsScheduler } from './trends.scheduler';
import { TrendsService } from './trends.service';

/** M3.6 (ADR 0034, SCP-0015): the Iran fashion trend index. */
@Module({
  imports: [
    AuditModule,
    BillingModule,
    CatalogModule,
    CreditsModule,
    JobsModule,
    SearchModule,
    ShopsModule,
    StorefrontModule,
  ],
  controllers: [PublicTrendsController, TrendsDashboardController],
  providers: [TrendsService, TrendsScheduler],
  exports: [TrendsService],
})
export class TrendsModule {}
