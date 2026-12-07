import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

export * from './generated/prisma/client';

/**
 * Creates a Prisma client on the pg driver adapter (Prisma 7). One per process, plus at most a
 * small side pool (`max`) for reads made while the main pool's connections are inside transactions.
 */
export function createPrismaClient(databaseUrl: string, opts: { max?: number } = {}): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: databaseUrl,
      ...(opts.max ? { max: opts.max } : {}),
    }),
  });
}

// Types that extended clients ($extends) refer to; exported so consumers can name them.
export type {
  GlobalOmitConfig,
  TypeMap,
  TypeMapCb,
} from './generated/prisma/internal/prismaNamespace';
export { type IncompleteTrace, incompleteTraces } from './checks';
