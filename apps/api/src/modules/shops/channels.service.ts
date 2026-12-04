import { Inject, Injectable } from '@nestjs/common';
import { type ChannelView, type MessengerType, channelLink } from '@stylist/contracts';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';

export interface ChannelInput {
  type: MessengerType;
  /** Already normalized by the contract schema (Decision Q54). */
  value: string;
  enabled: boolean;
}

/** Messenger channels of a shop (docs phase-1 M1.2 task 3). */
@Injectable()
export class ChannelsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(shopId: string): Promise<ChannelView[]> {
    return this.prisma.forShop(shopId, async (tx) => this.read(tx, shopId));
  }

  /** Replaces the whole list; the array order becomes `position` (Decision Q55). */
  async replace(shopId: string, channels: ChannelInput[]): Promise<ChannelView[]> {
    return this.prisma.forShop(shopId, async (tx) => {
      await tx.messengerChannel.deleteMany({ where: { shopId } });
      if (channels.length > 0) {
        await tx.messengerChannel.createMany({
          data: channels.map((c, position) => ({ shopId, ...c, position })),
        });
      }
      return this.read(tx, shopId);
    });
  }

  private async read(tx: TenantTx, shopId: string): Promise<ChannelView[]> {
    const rows = await tx.messengerChannel.findMany({
      where: { shopId },
      orderBy: { position: 'asc' },
      select: { id: true, type: true, value: true, enabled: true, position: true },
    });
    return rows.map((r) => ({ ...r, link: channelLink(r.type, r.value) }));
  }
}
