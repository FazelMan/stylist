// Public surface of the shops module (CLAUDE.md rule 2).
export { ShopsModule } from './shops.module';
export { ShopsService, type AdminShopRow, type SearchShopProfile } from './shops.service';
export { MembersService } from './members.service';
export { ChannelsService } from './channels.service';
export { CurrentShop, SHOP_ROLE_KEY, ShopRole, ShopRoleGuard, type ShopAccess } from './shop-role';
export { DnsTxtResolver, DomainsService } from './domains.service';
