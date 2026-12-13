import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics';
import { CatalogModule } from '../catalog';
import { ReturnsModule } from '../returns';
import { SearchModule } from '../search';
import { ShopsModule } from '../shops';
import { StorefrontModule } from '../storefront';
import { SupplyController } from './supply.controller';
import { SupplyService } from './supply.service';

/** M4.5 (ADR 0040, SCP-0021): intelligence for production and supply. */
@Module({
  imports: [
    AnalyticsModule,
    CatalogModule,
    ReturnsModule,
    SearchModule,
    ShopsModule,
    StorefrontModule,
  ],
  controllers: [SupplyController],
  providers: [SupplyService],
  exports: [SupplyService],
})
export class SupplyModule {}
