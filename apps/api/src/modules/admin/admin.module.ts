import { PrivateBetaController, PrivateOwnerGuard } from './private-beta.controller';
import { Module } from '@nestjs/common';
import { AdminCostsController } from './admin-costs.controller';
import { CostPricingService } from './cost-pricing.service';
import { AnalyticsModule } from '../analytics';
import { AuditModule } from '../audit';
import { CatalogModule } from '../catalog';
import { BillingModule } from '../billing';
import { CreditsModule } from '../credits';
import { FeedbackModule } from '../feedback';
import { JobsModule } from '../jobs';
import { MediaModule } from '../media';
import { NotificationsModule } from '../notifications';
import { ShopsModule } from '../shops';
import { StorefrontModule } from '../storefront';
import { WooCommerceModule } from '../integrations/woocommerce';
import { TryonModule } from '../tryon';
import { AdminAuthService } from './admin-auth.service';
import { AiAccountsController } from './ai-accounts.controller';
import { EgressController } from './egress/egress.controller';
import { EgressService } from './egress/egress.service';
import { AdminBatchService } from './admin-batch.service';
import { AdminConsoleService } from './admin-console.service';
import { AdminCreditsController } from './admin-credits.controller';
import { AdminFeaturesController } from './admin-features.controller';
import { AdminDirectoryController } from './admin-directory.controller';
import { AdminOpsController, ReportsController } from './admin-ops.controller';
import { AdminReferralsController } from './admin-referrals.controller';
import { AdminQualityService } from './admin-quality.service';
import { AdminReportsService } from './admin-reports.service';
import { AdminOwnersProvider } from './admin-owners.provider';
import { AdminAuthController } from './admin.controller';
import { PlatformRoleGuard } from './admin.guards';
import { OpsScheduler } from './ops.scheduler';

/**
 * Central console API (CLAUDE.md rule 2, docs/07 §5–6, M1.11): its own session with TOTP, the
 * credits console, shops and users. Every other module is reached through its public service.
 */
@Module({
  imports: [
    AnalyticsModule,
    AuditModule,
    BillingModule,
    CatalogModule,
    FeedbackModule,
    CreditsModule,
    JobsModule,
    MediaModule,
    NotificationsModule,
    ShopsModule,
    StorefrontModule,
    TryonModule,
    WooCommerceModule,
  ],
  controllers: [
    AdminCostsController,
    AiAccountsController,
    EgressController,
    PrivateBetaController,
    AdminAuthController,
    AdminCreditsController,
    AdminDirectoryController,
    AdminFeaturesController,
    AdminOpsController,
    AdminReferralsController,
    ReportsController,
  ],
  providers: [
    CostPricingService,
    EgressService,
    PrivateOwnerGuard,
    AdminQualityService,
    OpsScheduler,
    AdminAuthService,
    AdminBatchService,
    AdminConsoleService,
    AdminOwnersProvider,
    AdminReportsService,
    PlatformRoleGuard,
  ],
  exports: [AdminAuthService, AdminReportsService, PlatformRoleGuard],
})
export class AdminModule {}
