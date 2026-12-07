import { Module, forwardRef } from '@nestjs/common';
import { AnalyticsModule } from '../analytics';
import { BillingModule } from '../billing';
import { CatalogModule } from '../catalog';
import { FeedbackModule } from '../feedback';
import { NotificationsModule } from '../notifications';
import { ShopsModule } from '../shops';
import { BuyerController, ShopOrdersController } from './buyer.controller';
import { BuyerService } from './buyer.service';
import { DirectoryService } from './directory.service';
import { OrderIntentsService } from './order-intents.service';
import { OrdersService } from './orders.service';
import { StorefrontController } from './storefront.controller';
import { StorefrontService } from './storefront.service';

/**
 * Storefront (docs/01: public storefront data, SEO, OrderIntent; phase-1 M1.4). Phase-2 M2.6
 * adds orders, the buyer account, the shop directory and ratings (ADR 0025).
 */
@Module({
  // forwardRef: the catalog asks this module about order intents (Decision Q68).
  imports: [
    ShopsModule,
    AnalyticsModule,
    FeedbackModule,
    BillingModule,
    NotificationsModule,
    forwardRef(() => CatalogModule),
  ],
  controllers: [StorefrontController, BuyerController, ShopOrdersController],
  providers: [
    OrderIntentsService,
    StorefrontService,
    OrdersService,
    BuyerService,
    DirectoryService,
  ],
  exports: [OrderIntentsService, StorefrontService, OrdersService],
})
export class StorefrontModule {}
