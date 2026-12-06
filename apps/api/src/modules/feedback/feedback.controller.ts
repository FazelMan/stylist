import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { npsBody, type NpsBody, type NpsStatus } from '@stylist/contracts';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { FeedbackService } from './feedback.service';

/** Monthly seller NPS in the panel (M1.13 task 5, Q157): any member answers for themself. */
@Controller('v1/shops/:shopId/feedback/nps')
export class FeedbackController {
  constructor(@Inject(FeedbackService) private readonly feedback: FeedbackService) {}

  @Get()
  @ShopRole('VIEWER')
  async status(@CurrentShop() access: ShopAccess): Promise<NpsStatus> {
    return { due: await this.feedback.npsDue(access.shopId, access.userId) };
  }

  @Post()
  @ShopRole('VIEWER')
  @HttpCode(200)
  async submit(
    @CurrentShop() access: ShopAccess,
    @Body(new ZodBodyPipe(npsBody)) body: NpsBody,
  ): Promise<{ ok: true }> {
    await this.feedback.submitNps(access.shopId, access.userId, body);
    return { ok: true };
  }

  @Post('later')
  @ShopRole('VIEWER')
  @HttpCode(200)
  async later(@CurrentShop() access: ShopAccess): Promise<{ ok: true }> {
    await this.feedback.npsLater(access.shopId, access.userId);
    return { ok: true };
  }
}
