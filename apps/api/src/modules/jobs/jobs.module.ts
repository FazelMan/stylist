import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { CreditsModule } from '../credits';
import { JobsDoneListener, LISTEN_CONNECTION_FACTORY, pgListenFactory } from './jobs-done.listener';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';

/**
 * Job queue (CLAUDE.md rule 2): other modules call JobsService only. Media and shops import this
 * module, so it imports neither back: they register hooks on JobsService instead (generated
 * media, output lookup, membership).
 */
@Module({
  imports: [CreditsModule],
  controllers: [JobsController],
  providers: [
    JobsService,
    JobsDoneListener,
    {
      provide: LISTEN_CONNECTION_FACTORY,
      inject: [ENV],
      useFactory: (env: Env) => pgListenFactory(env),
    },
  ],
  exports: [JobsService, JobsDoneListener],
})
export class JobsModule {}
