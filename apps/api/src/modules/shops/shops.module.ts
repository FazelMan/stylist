import { AnalyticsModule } from '../analytics';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { CreditsModule } from '../credits';
import { JobsModule } from '../jobs';
import { MediaModule } from '../media';
import { ChannelsController } from './channels.controller';
import { ChannelsService } from './channels.service';
import { JobsMembership } from './jobs-membership';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';
import { ShopRoleGuard } from './shop-role';
import { ShopsController } from './shops.controller';
import { ShopsService } from './shops.service';

/** Shops, members and messenger channels (docs phase-1 M1.2). */
@Module({
  imports: [AnalyticsModule, AuditModule, CreditsModule, MediaModule, JobsModule],
  controllers: [ShopsController, MembersController, ChannelsController],
  providers: [ShopsService, MembersService, ChannelsService, ShopRoleGuard, JobsMembership],
  exports: [ShopsService, MembersService, ChannelsService, ShopRoleGuard],
})
export class ShopsModule {}
