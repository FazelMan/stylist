import { type DynamicModule, Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { pinoParams } from './common/log';
import { ENV, type Env } from './config/env';
import { HealthController } from './health/health.controller';
import { InfraModule } from './infra/infra.module';
import { AdminModule } from './modules/admin';
import { AuditModule } from './modules/audit';
import { AuthModule } from './modules/auth';
import { BillingModule } from './modules/billing';
import { CatalogModule } from './modules/catalog';
import { AnalyticsModule } from './modules/analytics';
import { CreditsModule } from './modules/credits';
import { DevModule } from './modules/dev';
import { FeedbackModule } from './modules/feedback';
import { DeveloperModule } from './modules/integrations/developer';
import { FeedsModule } from './modules/integrations/feeds';
import { WooCommerceModule } from './modules/integrations/woocommerce';
import { InsightsModule } from './modules/insights';
import { ReturnsModule } from './modules/returns';
import { TrendsModule } from './modules/trends';
import { MarketsModule } from './modules/markets';
import { TrainingModule } from './modules/training';
import { AgentModule } from './modules/agent';
import { SupplyModule } from './modules/supply';
import { ClosetModule } from './modules/closet';
import { StylistModule } from './modules/stylist';
import { JobsModule } from './modules/jobs';
import { MediaModule } from './modules/media';
import { NotificationsModule } from './modules/notifications';
import { SearchModule } from './modules/search';
import { RadarModule } from './modules/radar';
import { ShopsModule } from './modules/shops';
import { StorefrontModule } from './modules/storefront';
import { StudioModule } from './modules/studio';
import { TryonModule } from './modules/tryon';

@Module({})
export class AppModule {
  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        LoggerModule.forRoot(pinoParams(env)),
        InfraModule,
        AuthModule.register(env),
        ShopsModule,
        CatalogModule,
        MediaModule,
        StudioModule,
        TryonModule,
        JobsModule,
        CreditsModule,
        BillingModule,
        StorefrontModule,
        WooCommerceModule,
        FeedsModule,
        DeveloperModule,
        AdminModule,
        NotificationsModule,
        AuditModule,
        FeedbackModule,
        AnalyticsModule,
        SearchModule,
        RadarModule,
        InsightsModule,
        StylistModule,
        ReturnsModule,
        TrendsModule,
        MarketsModule,
        TrainingModule,
        ClosetModule,
        AgentModule,
        SupplyModule,
        DevModule.register(env),
      ],
      controllers: [HealthController],
      providers: [{ provide: ENV, useValue: env }],
      exports: [ENV],
    };
  }
}
