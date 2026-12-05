import { Global, Module } from '@nestjs/common';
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
    { provide: REDIS, useFactory: (r: RedisService) => r.client, inject: [RedisService] },
  ],
  exports: [PrismaService, RedisService, REDIS, IdempotencyService, SettingsService],
})
export class InfraModule {}
