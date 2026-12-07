import { AnalyticsModule } from '../analytics';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { CreditsModule } from '../credits';
import { JobsModule } from '../jobs';
import { MediaModule } from '../media';
import { ChannelsController } from './channels.controller';
import { ChannelsService } from './channels.service';
import { DomainsController, PublicDomainsController } from './domains.controller';
import { DnsTxtResolver, DomainsService } from './domains.service';
import { JobsMembership } from './jobs-membership';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';
import { ShopRoleGuard } from './shop-role';
import { ShopsController } from './shops.controller';
import { ShopsService } from './shops.service';

/** Shops, members and messenger channels (docs phase-1 M1.2); domains (M2.6, ADR 0025). */
@Module({
  imports: [AnalyticsModule, AuditModule, CreditsModule, MediaModule, JobsModule],
  controllers: [
    ShopsController,
    MembersController,
    ChannelsController,
    DomainsController,
    PublicDomainsController,
  ],
  providers: [
    ShopsService,
    MembersService,
    ChannelsService,
    ShopRoleGuard,
    JobsMembership,
    DomainsService,
    DnsTxtResolver,
  ],
  exports: [ShopsService, MembersService, ChannelsService, ShopRoleGuard],
})
export class ShopsModule {}
