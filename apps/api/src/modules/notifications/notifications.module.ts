import { Module } from '@nestjs/common';
import { ShopsModule } from '../shops';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

/** In-app notifications (M1.11, ADR 0015). UsersService and the SMS provider come from AuthModule. */
@Module({
  imports: [ShopsModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
