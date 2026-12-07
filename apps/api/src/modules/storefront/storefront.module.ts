import { Module, forwardRef } from '@nestjs/common';
import { AnalyticsModule } from '../analytics';
import { CatalogModule } from '../catalog';
import { FeedbackModule } from '../feedback';
import { ShopsModule } from '../shops';
import { OrderIntentsService } from './order-intents.service';
import { StorefrontController } from './storefront.controller';
import { StorefrontService } from './storefront.service';

/** Storefront (docs/01: public storefront data, SEO, OrderIntent; phase-1 M1.4). */
@Module({
  // forwardRef: the catalog asks this module about order intents (Decision Q68).
  imports: [ShopsModule, AnalyticsModule, FeedbackModule, forwardRef(() => CatalogModule)],
  controllers: [StorefrontController],
  providers: [OrderIntentsService, StorefrontService],
  exports: [OrderIntentsService, StorefrontService],
})
export class StorefrontModule {}
