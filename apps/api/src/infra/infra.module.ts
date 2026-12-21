import { Global, Module } from '@nestjs/common';
import { AiAccountsService } from './ai-accounts/ai-accounts.service';
import { AiKeySocket } from './ai-accounts/key-socket';
import { FeaturesService } from './features.service';
import { IdempotencyService } from './idempotency.service';
import { PrismaService } from './prisma.service';
import { REDIS, RedisService } from './redis.service';
import { ENV, type Env } from '../config/env';
import { MemorySecretStore, SECRET_STORE, VaultSecretStore } from './secret-store';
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
    // ADR 0075: AI account keys and proxy outbounds; tests without a Vault keep them in memory.
    {
      provide: SECRET_STORE,
      useFactory: (env: Env) =>
        env.NODE_ENV === 'test' && !env.VAULT_ADDR
          ? new MemorySecretStore()
          : new VaultSecretStore(env),
      inject: [ENV],
    },
    AiAccountsService,
    AiKeySocket,
  ],
  exports: [
    PrismaService,
    RedisService,
    REDIS,
    IdempotencyService,
    SettingsService,
    FeaturesService,
    SECRET_STORE,
    AiAccountsService,
  ],
})
export class InfraModule {}
