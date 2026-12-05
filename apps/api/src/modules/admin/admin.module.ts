import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { CreditsModule } from '../credits';
import { ShopsModule } from '../shops';
import { AdminOwnersProvider } from './admin-owners.provider';
import { AdminAuthService } from './admin-auth.service';
import { AdminAuthController, AdminCreditsController } from './admin.controller';
import { PlatformRoleGuard } from './admin.guards';

/**
 * Central console API (CLAUDE.md rule 2). M1.6 has only the credits routes and the TOTP
 * step-up (Q113); the console UI, its own session and the IP list come in M1.11.
 */
@Module({
  imports: [AuditModule, CreditsModule, ShopsModule],
  controllers: [AdminAuthController, AdminCreditsController],
  providers: [AdminAuthService, AdminOwnersProvider, PlatformRoleGuard],
  exports: [AdminAuthService],
})
export class AdminModule {}
