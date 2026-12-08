import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { FeedbackModule } from '../feedback';
import { MediaModule } from '../media';
import { ShopsModule } from '../shops';
import { TrainingService } from './training.service';

/** M4.1 (ADR 0036, SCP-0017): consented training data for the domestic models (CLI only). */
@Module({
  imports: [AuditModule, FeedbackModule, MediaModule, ShopsModule],
  providers: [TrainingService],
  exports: [TrainingService],
})
export class TrainingModule {}
