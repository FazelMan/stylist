import { StyleRoomController } from './style-room.controller';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { CatalogModule } from '../catalog';
import { FeedbackModule } from '../feedback';
import { JobsModule } from '../jobs';
import { RadarModule } from '../radar';
import { SearchModule } from '../search';
import { ShopsModule } from '../shops';
import { StorefrontModule } from '../storefront';
import { StylistController } from './stylist.controller';
import { StylistExpertService } from './stylist-expert.service';
import { StylistService } from './stylist.service';

/** M3.1 (ADR 0029): multi-shop stylist over the public catalog (SCP-0013). */
@Module({
  imports: [
    AuditModule,
    CatalogModule,
    FeedbackModule,
    JobsModule,
    RadarModule,
    SearchModule,
    ShopsModule,
    StorefrontModule,
  ],
  controllers: [StylistController, StyleRoomController],
  providers: [StylistService, StylistExpertService],
  exports: [StylistService],
})
export class StylistModule {}
