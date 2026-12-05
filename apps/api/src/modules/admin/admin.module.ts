import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { CatalogModule } from '../catalog';
import { BillingModule } from '../billing';
import { CreditsModule } from '../credits';
import { JobsModule } from '../jobs';
import { NotificationsModule } from '../notifications';
import { ShopsModule } from '../shops';
import { AdminAuthService } from './admin-auth.service';
import { AdminBatchService } from './admin-batch.service';
import { AdminConsoleService } from './admin-console.service';
import { AdminCreditsController } from './admin-credits.controller';
import { AdminDirectoryController } from './admin-directory.controller';
import { AdminOwnersProvider } from './admin-owners.provider';
import { AdminAuthController } from './admin.controller';
import { PlatformRoleGuard } from './admin.guards';

/**
 * Central console API (CLAUDE.md rule 2, docs/07 §5–6, M1.11): its own session with TOTP, the
 * credits console, shops and users. Every other module is reached through its public service.
 */
@Module({
  imports: [
    AuditModule,
    BillingModule,
    CatalogModule,
    CreditsModule,
    JobsModule,
    NotificationsModule,
    ShopsModule,
  ],
  controllers: [AdminAuthController, AdminCreditsController, AdminDirectoryController],
  providers: [
    AdminAuthService,
    AdminBatchService,
    AdminConsoleService,
    AdminOwnersProvider,
    PlatformRoleGuard,
  ],
  exports: [AdminAuthService],
})
export class AdminModule {}
