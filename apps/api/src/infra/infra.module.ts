import { Global, Module } from '@nestjs/common';
import { FeaturesService } from './features.service';
import { IdempotencyService } from './idempotency.service';
import { PrismaService } from './prisma.service';
import { REDIS, RedisService } from './redis.service';
import { SettingsService } from './settings.service';

@Global()
@Module({
  providers: [
    PrismaService,
    IdempotencyService,
    RedisService,
    SettingsService,
    FeaturesService,
    { provide: REDIS, useFactory: (r: RedisService) => r.client, inject: [RedisService] },
  ],
  exports: [
    PrismaService,
    RedisService,
    REDIS,
    IdempotencyService,
    SettingsService,
    FeaturesService,
  ],
})
export class InfraModule {}
