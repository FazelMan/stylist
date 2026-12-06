import { Module } from '@nestjs/common';
import { ShopsModule } from '../shops';
import { FeedbackController } from './feedback.controller';
import { FeedbackService } from './feedback.service';

/** Feedback (docs/06 §3–4, ADR 0017): the only writer of `feedback`. */
@Module({
  imports: [ShopsModule],
  controllers: [FeedbackController],
  providers: [FeedbackService],
  exports: [FeedbackService],
})
export class FeedbackModule {}
