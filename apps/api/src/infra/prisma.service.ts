import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { ENV, type Env } from '../config/env';
import { assertTenantScope, tenantContext } from './tenant';

function guard(raw: PrismaClient) {
  return raw.$extends({
    name: 'tenant-scope',
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          assertTenantScope(model, operation, args, tenantContext.getStore()?.shopId);
          return query(args);
        },
      },
    },
  });
}

/** Prisma client that rejects tenant-model queries without a shopId (CLAUDE.md rule 3). */
export type GuardedClient = ReturnType<typeof guard>;
/** Transaction client handed to PrismaService.forShop() callbacks. */
export type TenantTx = Parameters<Parameters<GuardedClient['$transaction']>[0]>[0];

/** Holds the single PrismaClient of the process. */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  private readonly logger = new Logger('Prisma');
  private readonly raw: PrismaClient;
  /** Guarded client: every query on a tenant model must name its shopId. */
  readonly client: GuardedClient;

  constructor(@Inject(ENV) env: Env) {
    this.raw = createPrismaClient(env.DATABASE_URL);
    this.client = guard(this.raw);
  }

  /**
   * Runs `fn` in a transaction scoped to one shop: Postgres RLS applies (role stylist_app,
   * app.shop_id; Decision Q52) and every tenant query must use this shopId.
   */
  async forShop<T>(shopId: string, fn: (tx: TenantTx) => Promise<T>): Promise<T> {
    if (tenantContext.getStore()) throw new Error('forShop() cannot be nested');
    return tenantContext.run({ shopId }, () =>
      this.client.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE stylist_app');
        await tx.$queryRaw`SELECT set_config('app.shop_id', ${shopId}, true)`;
        return fn(tx);
      }),
    );
  }

  /**
   * The unguarded client, for system and admin paths that legitimately work across shops
   * (e.g. listing the caller's memberships). `reason` documents the call site.
   */
  unscoped(reason: string): PrismaClient {
    this.logger.debug({ reason }, 'unscoped prisma access');
    return this.raw;
  }

  async onModuleDestroy(): Promise<void> {
    await this.raw.$disconnect();
  }
}
