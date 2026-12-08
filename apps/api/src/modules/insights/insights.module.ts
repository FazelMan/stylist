import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics';
import { BillingModule } from '../billing';
import { CatalogModule } from '../catalog';
import { JobsModule } from '../jobs';
import { SearchModule } from '../search';
import { ShopsModule } from '../shops';
import { StorefrontModule } from '../storefront';
import { InsightsController } from './insights.controller';
import { InsightsService } from './insights.service';

/** M2.8 (ADR 0027): the seller's dashboard over data owned by other modules. */
@Module({
  imports: [
    AnalyticsModule,
    BillingModule,
    CatalogModule,
    JobsModule,
    SearchModule,
    ShopsModule,
    StorefrontModule,
  ],
  controllers: [InsightsController],
  providers: [InsightsService],
})
export class InsightsModule {}
