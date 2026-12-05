import { Controller, Get, HttpCode, Inject, Param, Post, UseGuards } from '@nestjs/common';
import type { NotificationList } from '@stylist/contracts';
import { type AccessClaims, AuthGuard, CurrentAuth } from '../auth';
import { NotificationsService } from './notifications.service';

/** The caller's own notifications (panel and admin bell). */
@Controller('v1/me/notifications')
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly service: NotificationsService) {}

  @Get()
  list(@CurrentAuth() auth: AccessClaims): Promise<NotificationList> {
    return this.service.list(auth.sub);
  }

  @Post('read-all')
  @HttpCode(200)
  async markAllRead(@CurrentAuth() auth: AccessClaims): Promise<{ ok: true }> {
    await this.service.markAllRead(auth.sub);
    return { ok: true };
  }

  @Post(':id/read')
  @HttpCode(200)
  async markRead(
    @CurrentAuth() auth: AccessClaims,
    @Param('id') id: string,
  ): Promise<{ ok: true }> {
    await this.service.markRead(auth.sub, id);
    return { ok: true };
  }
}
