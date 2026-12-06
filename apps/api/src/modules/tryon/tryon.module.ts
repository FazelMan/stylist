import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { MemoryPrivateStorage, S3PrivateStorage } from '../media';
import { SHOPPER_STORAGE, TryonRetentionService } from './tryon-retention.service';

/**
 * Module boundary for "tryon" (CLAUDE.md rule 2). M1.13: retention of shopper photos in their own
 * bucket (rule 7); the try-on flow comes with M1.9.
 */
@Module({
  providers: [
    TryonRetentionService,
    {
      provide: SHOPPER_STORAGE,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.STORAGE_DRIVER === 'memory'
          ? new MemoryPrivateStorage()
          : new S3PrivateStorage(env, env.S3_BUCKET_SHOPPER),
    },
  ],
  exports: [TryonRetentionService],
})
export class TryonModule {}
