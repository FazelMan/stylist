import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { CatalogModule } from '../catalog';
import { CreditsModule } from '../credits';
import { FeedbackModule } from '../feedback';
import { JobsModule } from '../jobs';
import { MediaModule, MemoryPrivateStorage, S3PrivateStorage } from '../media';
import { ShopsModule } from '../shops';
import { StudioModule } from '../studio';
import { TryonController, TryonShopController } from './tryon.controller';
import { TryonHistoryController } from './tryon-history.controller';
import { TryonHistoryService } from './tryon-history.service';
import { SHOPPER_STORAGE, TryonRetentionService } from './tryon-retention.service';
import { TryonSessionService } from './tryon-session.service';
import { TryonService } from './tryon.service';

/**
 * Module boundary for "tryon" (CLAUDE.md rule 2): shopper sessions, `shopper_photos` and the
 * shopper-private bucket (rule 7). M1.13 retention; M1.9 the try-on flow. Everything else through
 * the public services of catalog, studio (garment photos, personas), media, jobs, credits,
 * shops and feedback.
 */
@Module({
  imports: [
    CatalogModule,
    CreditsModule,
    FeedbackModule,
    JobsModule,
    MediaModule,
    ShopsModule,
    StudioModule,
  ],
  controllers: [TryonController, TryonShopController, TryonHistoryController],
  providers: [
    TryonRetentionService,
    TryonSessionService,
    TryonService,
    TryonHistoryService,
    {
      provide: SHOPPER_STORAGE,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.STORAGE_DRIVER === 'memory'
          ? new MemoryPrivateStorage()
          : new S3PrivateStorage(env, env.S3_BUCKET_SHOPPER),
    },
  ],
  exports: [TryonRetentionService, TryonSessionService, TryonService],
})
export class TryonModule {}
