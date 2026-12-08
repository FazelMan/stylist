import { Module } from '@nestjs/common';
import { IntegrationsFlagGuard } from '../../../common/integrations-flag.guard';
import { AuditModule } from '../../audit';
import { CatalogModule } from '../../catalog';
import { JobsModule } from '../../jobs';
import { NotificationsModule } from '../../notifications';
import { SearchModule } from '../../search';
import { ShopsModule } from '../../shops';
import { StorefrontModule } from '../../storefront';
import { StudioModule } from '../../studio';
import { StylistModule } from '../../stylist';
import { TryonModule } from '../../tryon';
import { ApiKeyGuard } from './api-key.guard';
import { MeterInterceptor } from './api-meter.interceptor';
import { ApiKeysService } from './api-keys.service';
import {
  ApiKeysPanelController,
  SitesPanelController,
  WebhooksPanelController,
  WidgetV2Controller,
} from './developer.controller';
import { PlatformApiController } from './platform-api.controller';
import { SellerApiController } from './seller-api.controller';
import { SitesService } from './sites.service';
import { WebhooksDispatcher } from './webhooks.dispatcher';
import { WebhooksService } from './webhooks.service';

/**
 * M2.7 (ADR 0026): seller API keys and REST API, outbound webhooks, widget v2 for any site.
 * M3.5 (ADR 0033): the public platform API /v2 with sandbox keys and usage metering.
 */
@Module({
  imports: [
    AuditModule,
    CatalogModule,
    JobsModule,
    NotificationsModule,
    ShopsModule,
    StudioModule,
    TryonModule,
    // M3.5 (ADR 0033): the /v2 products.
    SearchModule,
    StorefrontModule,
    StylistModule,
  ],
  controllers: [
    ApiKeysPanelController,
    WebhooksPanelController,
    SitesPanelController,
    WidgetV2Controller,
    SellerApiController,
    PlatformApiController,
  ],
  providers: [
    ApiKeysService,
    ApiKeyGuard,
    MeterInterceptor,
    WebhooksService,
    WebhooksDispatcher,
    SitesService,
    IntegrationsFlagGuard,
  ],
  exports: [WebhooksService],
})
export class DeveloperModule {}
