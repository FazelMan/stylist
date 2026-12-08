import { Module } from '@nestjs/common';
import { IntegrationsFlagGuard } from '../../../common/integrations-flag.guard';
import { CatalogModule } from '../../catalog';
import { MediaModule } from '../../media';
import { NotificationsModule } from '../../notifications';
import { ShopsModule } from '../../shops';
import { WooCommerceModule } from '../woocommerce';
import { FeedExportService } from './feed-export.service';
import { FeedsPanelController, FeedsPublicController } from './feeds.controller';
import { FeedsScheduler } from './feeds.scheduler';
import { FeedsService } from './feeds.service';

/** M2.7 (ADR 0026): inbound product feed and public feed export. */
@Module({
  imports: [CatalogModule, MediaModule, NotificationsModule, ShopsModule, WooCommerceModule],
  controllers: [FeedsPanelController, FeedsPublicController],
  providers: [FeedsService, FeedExportService, FeedsScheduler, IntegrationsFlagGuard],
  exports: [FeedsService],
})
export class FeedsModule {}
