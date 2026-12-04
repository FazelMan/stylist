import { Module } from '@nestjs/common';
import { AuditService } from './audit.service';

/** Audit trail (CLAUDE.md rule 2): other modules call AuditService only. */
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
