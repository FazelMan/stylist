import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import type { TestProject } from 'vitest/node';
import { ensureDockerHost } from '@stylist/config/docker-host';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    redisUrl: string;
  }
}

let pg: StartedPostgreSqlContainer | undefined;
let redis: StartedRedisContainer | undefined;

/** Real Postgres 16 (with the Prisma migrations) and Redis 7, same images as infra/docker-compose.yml. */
export async function setup(project: TestProject): Promise<void> {
  ensureDockerHost();
  [pg, redis] = await Promise.all([
    new PostgreSqlContainer('postgres:16.11-alpine').start(),
    new RedisContainer('redis:7.4-alpine').start(),
  ]);
  const databaseUrl = pg.getConnectionUri();
  const dbDir = path.resolve(__dirname, '../../../../packages/db');
  execFileSync(path.join(dbDir, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], {
    cwd: dbDir,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'pipe',
  });
  project.provide('databaseUrl', databaseUrl);
  project.provide('redisUrl', redis.getConnectionUrl());
}

export async function teardown(): Promise<void> {
  await Promise.all([pg?.stop(), redis?.stop()]);
}
