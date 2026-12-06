import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

export * from './generated/prisma/client';

/** Creates a Prisma client on the pg driver adapter (Prisma 7). One per process. */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}

// Types that extended clients ($extends) refer to; exported so consumers can name them.
export type {
  GlobalOmitConfig,
  TypeMap,
  TypeMapCb,
} from './generated/prisma/internal/prismaNamespace';
export { type IncompleteTrace, incompleteTraces } from './checks';
