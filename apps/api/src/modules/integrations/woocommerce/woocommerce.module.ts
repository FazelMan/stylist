import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../../analytics';
import { CatalogModule } from '../../catalog';
import { CreditsModule } from '../../credits';
import { JobsModule } from '../../jobs';
import { MediaModule } from '../../media';
import { NotificationsModule } from '../../notifications';
import { ReturnsModule } from '../../returns';
import { ShopsModule } from '../../shops';
import { StudioModule } from '../../studio';
import {
  WooPanelController,
  WooPublicController,
  WooStudioController,
  WooWidgetController,
} from './woocommerce.controller';
import { WooConnectionService } from './woo-connection.service';
import { WooPluginService } from './woo-plugin.service';
import { WooPushService } from './woo-push.service';
import { WooSignatureGuard } from './woo-signature.guard';
import { WooScheduler } from './woo.scheduler';
import { WooSyncService } from './woo-sync.service';
import { WooWebhookService } from './woo-webhook.service';

/** M1.10: WooCommerce connection, sync, webhook, plugin API and photoshoot publishing. */
@Module({
  imports: [
    AnalyticsModule,
    CatalogModule,
    CreditsModule,
    JobsModule,
    MediaModule,
    NotificationsModule,
    ReturnsModule,
    ShopsModule,
    StudioModule,
  ],
  controllers: [WooPanelController, WooPublicController, WooWidgetController, WooStudioController],
  providers: [
    WooConnectionService,
    WooSyncService,
    WooWebhookService,
    WooPluginService,
    WooPushService,
    WooSignatureGuard,
    WooScheduler,
  ],
  exports: [WooConnectionService, WooSyncService],
})
export class WooCommerceModule {}
