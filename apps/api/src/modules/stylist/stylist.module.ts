import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog';
import { RadarModule } from '../radar';
import { SearchModule } from '../search';
import { ShopsModule } from '../shops';
import { StorefrontModule } from '../storefront';
import { StylistController } from './stylist.controller';
import { StylistService } from './stylist.service';

/** M3.1 (ADR 0029): multi-shop stylist over the public catalog (SCP-0013). */
@Module({
  imports: [CatalogModule, RadarModule, SearchModule, ShopsModule, StorefrontModule],
  controllers: [StylistController],
  providers: [StylistService],
  exports: [StylistService],
})
export class StylistModule {}
