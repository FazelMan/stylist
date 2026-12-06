import { ExternalMediaService } from './external-media.service';
import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { JobsModule } from '../jobs';
import { GeneratedMediaService } from './generated-media.service';
import { MediaService } from './media.service';
import { MemoryPrivateStorage, PRIVATE_STORAGE, S3PrivateStorage } from './private-storage';
import { ProductMediaService } from './product-media.service';
import { StudioMediaService } from './studio-media.service';
import { MemoryPublicStorage, PUBLIC_STORAGE, S3PublicStorage } from './storage';

/** Media (CLAUDE.md rule 2): other modules call MediaService and ProductMediaService only. */
@Module({
  imports: [JobsModule],
  providers: [
    ExternalMediaService,
    MediaService,
    ProductMediaService,
    GeneratedMediaService,
    StudioMediaService,
    {
      provide: PUBLIC_STORAGE,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.STORAGE_DRIVER === 'memory' ? new MemoryPublicStorage() : new S3PublicStorage(env),
    },
    {
      provide: PRIVATE_STORAGE,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.STORAGE_DRIVER === 'memory' ? new MemoryPrivateStorage() : new S3PrivateStorage(env),
    },
  ],
  exports: [
    ExternalMediaService,
    MediaService,
    ProductMediaService,
    GeneratedMediaService,
    StudioMediaService,
  ],
})
export class MediaModule {}
