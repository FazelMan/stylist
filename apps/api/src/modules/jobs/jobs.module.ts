import { Module } from '@nestjs/common';
import { JobsService } from './jobs.service';

/** Job queue (CLAUDE.md rule 2); other modules call JobsService only. */
@Module({ providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
