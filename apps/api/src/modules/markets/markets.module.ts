import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { CatalogModule } from '../catalog';
import { ShopsModule } from '../shops';
import { MarketsService } from './markets.service';

/** M3.7 (ADR 0035, SCP-0016): regional markets (operator configuration; CLI only). */
@Module({
  imports: [AuditModule, CatalogModule, ShopsModule],
  providers: [MarketsService],
  exports: [MarketsService],
})
export class MarketsModule {}
