import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { type MemberView, type ResponseOf, shopEndpoints } from '@stylist/contracts';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { MembersService } from './members.service';
import { CurrentShop, type ShopAccess, ShopRole } from './shop-role';

@Controller('v1/shops/:shopId/members')
export class MembersController {
  constructor(@Inject(MembersService) private readonly members: MembersService) {}

  @Get()
  @ShopRole('VIEWER')
  async list(@CurrentShop() access: ShopAccess): Promise<ResponseOf<typeof shopEndpoints.members>> {
    return { members: await this.members.list(access.shopId) };
  }

  @Post()
  @ShopRole('OWNER')
  async invite(
    @CurrentShop() access: ShopAccess,
    @Body(new ZodBodyPipe(shopEndpoints.inviteMember.request))
    body: z.output<typeof shopEndpoints.inviteMember.request>,
  ): Promise<MemberView> {
    return this.members.invite(access, body.phone, body.role);
  }

  @Delete(':userId')
  @HttpCode(204)
  @ShopRole('OWNER')
  async remove(@CurrentShop() access: ShopAccess, @Param('userId') userId: string): Promise<void> {
    await this.members.remove(access, userId);
  }
}
