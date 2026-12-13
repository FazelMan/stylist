import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { AuthModule } from '../auth';
import { CatalogModule } from '../catalog';
import { SearchModule } from '../search';
import { ShopsModule } from '../shops';
import { StorefrontModule } from '../storefront';
import { ClosetController } from './closet.controller';
import { ClosetService } from './closet.service';
import { FamilyController } from './family.controller';
import { FamilyService } from './family.service';

/** M4.2 (ADR 0037, SCP-0018): the buyer's digital closet. */
@Module({
  imports: [AuditModule, AuthModule, CatalogModule, SearchModule, ShopsModule, StorefrontModule],
  controllers: [ClosetController, FamilyController],
  providers: [ClosetService, FamilyService],
  exports: [ClosetService, FamilyService],
})
export class ClosetModule {}
