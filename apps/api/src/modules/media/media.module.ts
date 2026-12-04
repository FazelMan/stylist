import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { MediaService } from './media.service';
import { MemoryPublicStorage, PUBLIC_STORAGE, S3PublicStorage } from './storage';

/** Media (CLAUDE.md rule 2): other modules call MediaService only. */
@Module({
  providers: [
    MediaService,
    {
      provide: PUBLIC_STORAGE,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.STORAGE_DRIVER === 'memory' ? new MemoryPublicStorage() : new S3PublicStorage(env),
    },
  ],
  exports: [MediaService],
})
export class MediaModule {}
