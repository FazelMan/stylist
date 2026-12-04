import { Global, Module } from '@nestjs/common';
import { IdempotencyService } from './idempotency.service';
import { PrismaService } from './prisma.service';
import { REDIS, RedisService } from './redis.service';

@Global()
@Module({
  providers: [
    PrismaService,
    IdempotencyService,
    RedisService,
    { provide: REDIS, useFactory: (r: RedisService) => r.client, inject: [RedisService] },
  ],
  exports: [PrismaService, RedisService, REDIS, IdempotencyService],
})
export class InfraModule {}
