import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { MinioContainer, type StartedMinioContainer } from '@testcontainers/minio';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import type { TestProject } from 'vitest/node';
import { ensureDockerHost } from '@stylist/config/docker-host';

let pg: StartedPostgreSqlContainer | undefined;
let redis: StartedRedisContainer | undefined;
let minio: StartedMinioContainer | undefined;

/** MinIO credentials of this suite's container (read by the ai-worker in ai-kill-switch). */
export const S3_USER = 'stylist';
export const S3_PASSWORD = 'stylist-critical-secret';
/** Same MinIO build as infra/docker-compose.yml (Q47). */
const MINIO_IMAGE =
  'pgsty/minio:RELEASE.2026-08-04T00-00-00Z@sha256:b6bfe7239bfc83fb90d31612d9704d86039dd714f7904b3f1ad68f211e602372';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    redisUrl: string;
    s3Endpoint: string;
  }
}

/**
 * Starts Postgres 16 (with the real Prisma migrations, packages/db), Redis 7 and MinIO (the
 * ai-worker reads reference images from shop-private).
 */
export async function setup(project: TestProject): Promise<void> {
  ensureDockerHost();
  [pg, redis, minio] = await Promise.all([
    new PostgreSqlContainer('postgres:16.11-alpine').start(),
    new RedisContainer('redis:7.4-alpine').start(),
    new MinioContainer(MINIO_IMAGE).withUsername(S3_USER).withPassword(S3_PASSWORD).start(),
  ]);
  const databaseUrl = pg.getConnectionUri();
  const dbDir = path.resolve(import.meta.dirname, '../db');
  execFileSync(path.join(dbDir, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], {
    cwd: dbDir,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'pipe',
  });
  const s3Endpoint = minio.getConnectionUrl();
  const s3 = new S3Client({
    endpoint: s3Endpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: S3_USER, secretAccessKey: S3_PASSWORD },
  });
  for (const Bucket of ['public-media', 'shop-private', 'shopper-private']) {
    await s3.send(new CreateBucketCommand({ Bucket }));
  }
  s3.destroy();
  project.provide('databaseUrl', databaseUrl);
  project.provide('redisUrl', redis.getConnectionUrl());
  project.provide('s3Endpoint', s3Endpoint);
}

export async function teardown(): Promise<void> {
  await Promise.all([pg?.stop(), redis?.stop(), minio?.stop()]);
}
