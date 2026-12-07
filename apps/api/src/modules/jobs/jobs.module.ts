import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { AuditModule } from '../audit';
import { CreditsModule } from '../credits';
import { JobsDoneListener, LISTEN_CONNECTION_FACTORY, pgListenFactory } from './jobs-done.listener';
import { AiStatusController, JobsController } from './jobs.controller';
import { JobsConsoleService } from './jobs-console.service';
import { JobsService } from './jobs.service';

/**
 * Job queue (CLAUDE.md rule 2): other modules call JobsService only. Media and shops import this
 * module, so it imports neither back: they register hooks on JobsService instead (generated
 * media, output lookup, membership).
 */
@Module({
  imports: [AuditModule, CreditsModule],
  controllers: [JobsController, AiStatusController],
  providers: [
    JobsService,
    JobsConsoleService,
    JobsDoneListener,
    {
      provide: LISTEN_CONNECTION_FACTORY,
      inject: [ENV],
      useFactory: (env: Env) => pgListenFactory(env),
    },
  ],
  exports: [JobsService, JobsConsoleService, JobsDoneListener],
})
export class JobsModule {}
