import { Body, Controller, Get, Inject, Put } from '@nestjs/common';
import { type ResponseOf, shopEndpoints } from '@stylist/contracts';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { ChannelsService } from './channels.service';
import { CurrentShop, type ShopAccess, ShopRole } from './shop-role';

type ChannelList = ResponseOf<typeof shopEndpoints.channels>;

@Controller('v1/shops/:shopId/channels')
export class ChannelsController {
  constructor(@Inject(ChannelsService) private readonly channels: ChannelsService) {}

  @Get()
  @ShopRole('VIEWER')
  async list(@CurrentShop() access: ShopAccess): Promise<ChannelList> {
    return { channels: await this.channels.list(access.shopId) };
  }

  /** Full replacement (Decision Q57: OWNER and EDITOR). */
  @Put()
  @ShopRole('EDITOR')
  async replace(
    @CurrentShop() access: ShopAccess,
    @Body(new ZodBodyPipe(shopEndpoints.putChannels.request))
    body: z.output<typeof shopEndpoints.putChannels.request>,
  ): Promise<ChannelList> {
    return { channels: await this.channels.replace(access.shopId, body.channels) };
  }
}
