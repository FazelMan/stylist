import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { MediaModule } from '../media';
import { ChannelsController } from './channels.controller';
import { ChannelsService } from './channels.service';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';
import { ShopRoleGuard } from './shop-role';
import { ShopsController } from './shops.controller';
import { ShopsService } from './shops.service';

/** Shops, members and messenger channels (docs phase-1 M1.2). */
@Module({
  imports: [AuditModule, MediaModule],
  controllers: [ShopsController, MembersController, ChannelsController],
  providers: [ShopsService, MembersService, ChannelsService, ShopRoleGuard],
  exports: [ShopsService, MembersService, ChannelsService, ShopRoleGuard],
})
export class ShopsModule {}
