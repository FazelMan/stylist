import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { MinioContainer, type StartedMinioContainer } from '@testcontainers/minio';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import type { TestProject } from 'vitest/node';
import { ensureDockerHost } from '@stylist/config/docker-host';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    redisUrl: string;
    s3Endpoint: string;
  }
}

let pg: StartedPostgreSqlContainer | undefined;
let redis: StartedRedisContainer | undefined;
let minio: StartedMinioContainer | undefined;

/** Same MinIO build as infra/docker-compose.yml (Q47). */
const MINIO_IMAGE =
  'pgsty/minio:RELEASE.2026-08-04T00-00-00Z@sha256:b6bfe7239bfc83fb90d31612d9704d86039dd714f7904b3f1ad68f211e602372';

/**
 * Real Postgres 16 (Prisma migrations + seed), Redis 7 and MinIO, same images as
 * infra/docker-compose.yml.
 */
export async function setup(project: TestProject): Promise<void> {
  ensureDockerHost();
  [pg, redis, minio] = await Promise.all([
    new PostgreSqlContainer('postgres:16.11-alpine').start(),
    new RedisContainer('redis:7.4-alpine').start(),
    new MinioContainer(MINIO_IMAGE)
      .withUsername(S3_TEST_USER)
      .withPassword(S3_TEST_PASSWORD)
      .start(),
  ]);
  const databaseUrl = pg.getConnectionUri();
  const dbDir = path.resolve(__dirname, '../../../../packages/db');
  execFileSync(path.join(dbDir, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], {
    cwd: dbDir,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'pipe',
  });
  // Categories and settings (docs/02 §2) are needed by the catalog.
  execFileSync(path.join(dbDir, 'node_modules/.bin/tsx'), ['prisma/seed.ts'], {
    cwd: dbDir,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'pipe',
  });
  const s3Endpoint = minio.getConnectionUrl();
  const s3 = new S3Client({
    endpoint: s3Endpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: S3_TEST_USER, secretAccessKey: S3_TEST_PASSWORD },
  });
  for (const Bucket of ['public-media', 'shop-private', 'shopper-private']) {
    await s3.send(new CreateBucketCommand({ Bucket }));
  }
  s3.destroy();
  project.provide('databaseUrl', databaseUrl);
  project.provide('s3Endpoint', s3Endpoint);
  project.provide('redisUrl', redis.getConnectionUrl());
}

export async function teardown(): Promise<void> {
  await Promise.all([pg?.stop(), redis?.stop(), minio?.stop()]);
}
