import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { CreditsConsoleService } from './credits-console.service';
import { CreditsService } from './credits.service';

/** Credits (CLAUDE.md rules 2 and 5): only CreditsService changes balances. */
@Module({
  imports: [AuditModule],
  providers: [CreditsService, CreditsConsoleService],
  exports: [CreditsService, CreditsConsoleService],
})
export class CreditsModule {}
