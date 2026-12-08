import { Module } from '@nestjs/common';
import { IntegrationsFlagGuard } from '../../../common/integrations-flag.guard';
import { AuditModule } from '../../audit';
import { CatalogModule } from '../../catalog';
import { JobsModule } from '../../jobs';
import { NotificationsModule } from '../../notifications';
import { ShopsModule } from '../../shops';
import { StudioModule } from '../../studio';
import { TryonModule } from '../../tryon';
import { ApiKeyGuard } from './api-key.guard';
import { ApiKeysService } from './api-keys.service';
import {
  ApiKeysPanelController,
  SitesPanelController,
  WebhooksPanelController,
  WidgetV2Controller,
} from './developer.controller';
import { SellerApiController } from './seller-api.controller';
import { SitesService } from './sites.service';
import { WebhooksDispatcher } from './webhooks.dispatcher';
import { WebhooksService } from './webhooks.service';

/** M2.7 (ADR 0026): seller API keys and REST API, outbound webhooks, widget v2 for any site. */
@Module({
  imports: [
    AuditModule,
    CatalogModule,
    JobsModule,
    NotificationsModule,
    ShopsModule,
    StudioModule,
    TryonModule,
  ],
  controllers: [
    ApiKeysPanelController,
    WebhooksPanelController,
    SitesPanelController,
    WidgetV2Controller,
    SellerApiController,
  ],
  providers: [
    ApiKeysService,
    ApiKeyGuard,
    WebhooksService,
    WebhooksDispatcher,
    SitesService,
    IntegrationsFlagGuard,
  ],
  exports: [WebhooksService],
})
export class DeveloperModule {}
