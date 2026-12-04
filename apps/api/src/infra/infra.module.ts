import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { REDIS, RedisService } from './redis.service';

@Global()
@Module({
  providers: [
    PrismaService,
    RedisService,
    { provide: REDIS, useFactory: (r: RedisService) => r.client, inject: [RedisService] },
  ],
  exports: [PrismaService, RedisService, REDIS],
})
export class InfraModule {}
