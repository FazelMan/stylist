// Critical test — CLAUDE.md rule 7 «حذف عکس خریدار», ADR 0021 decision 5 (M2.2): a buyer photo
// sent to visual search is deleted from shopper-private as soon as the worker has read it,
// whatever the outcome (garments found, unreadable file); a query never submitted goes with its
// photo when it expires (24 hours); the stored query keeps no key to a photo.
import { deflateSync } from 'node:zlib';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { S3_PASSWORD, S3_USER } from '../global-setup.js';
import { drainWorker } from './helpers/ai-worker.js';

let api: TestApi;
let db: PrismaClient;
let s3: S3Client;
const worker = () => drainWorker(inject('databaseUrl'), inject('s3Endpoint'));

/** A 64×64 gray PNG, without an image library. */
function tinyPng(): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = (crcTable[(c ^ x) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(64, 0);
  header.writeUInt32BE(64, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc((64 * 3 + 1) * 64, 128);
  for (let y = 0; y < 64; y++) raw[y * (64 * 3 + 1)] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function exists(key: string): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: 'shopper-private', Key: key }));
    return true;
  } catch {
    return false;
  }
}

async function post(path: string, body?: unknown) {
  const res = await fetch(`${api.baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : null) as Record<string, unknown> };
}

/** Uploads a photo through the signed URL; returns the query id and its storage key. */
async function upload(bytes: Buffer): Promise<{ id: string; key: string }> {
  const res = await post('/v1/public/visual-search', {
    contentType: 'image/png',
    bytes: bytes.length,
  });
  expect(res.status).toBe(201);
  const { id, uploadUrl, headers } = res.json as {
    id: string;
    uploadUrl: string;
    headers: Record<string, string>;
  };
  expect((await fetch(uploadUrl, { method: 'PUT', headers, body: bytes })).status).toBe(200);
  const row = await db.visualSearch.findUniqueOrThrow({ where: { id } });
  expect(row.imageKey).toBeTruthy();
  expect(await exists(row.imageKey ?? '')).toBe(true);
  return { id, key: row.imageKey ?? '' };
}

beforeAll(async () => {
  api = await startTestApi({
    databaseUrl: inject('databaseUrl'),
    redisUrl: inject('redisUrl'),
    env: {
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: inject('s3Endpoint'),
      S3_ACCESS_KEY: S3_USER,
      S3_SECRET_KEY: S3_PASSWORD,
      OPENSEARCH_URL: inject('opensearchUrl'),
      OPENSEARCH_INDEX_PREFIX: 'crit-visual',
    },
  });
  db = createPrismaClient(inject('databaseUrl'));
  s3 = new S3Client({
    endpoint: inject('s3Endpoint'),
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: S3_USER, secretAccessKey: S3_PASSWORD },
  });
  // Other critical tests save console flags in the shared database; search is on here.
  await db.setting.deleteMany({ where: { key: 'features' } });
  await api.search.ensureIndex();
  await worker(); // publishes the embedder's model: visual search on
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('buyer photos of visual search (rule 7)', () => {
  it('deleted right after a successful check; no key stays on the row', async () => {
    const q = await upload(tinyPng());
    expect((await post(`/v1/public/visual-search/${q.id}/submit`)).status).toBe(200);
    await worker();
    const row = await db.visualSearch.findUniqueOrThrow({ where: { id: q.id } });
    expect(row.status).toBe('DONE');
    expect(row.imageKey).toBeNull();
    expect(await exists(q.key)).toBe(false);
  });

  it('deleted when the file is unreadable too', async () => {
    const q = await upload(Buffer.from('definitely not an image'));
    expect((await post(`/v1/public/visual-search/${q.id}/submit`)).status).toBe(200);
    await worker();
    const row = await db.visualSearch.findUniqueOrThrow({ where: { id: q.id } });
    expect(row.status).toBe('FAILED');
    expect(row.imageKey).toBeNull();
    expect(await exists(q.key)).toBe(false);
  });

  it('a query never submitted expires within 24 hours, with its photo', async () => {
    const q = await upload(tinyPng());
    const row = await db.visualSearch.findUniqueOrThrow({ where: { id: q.id } });
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeLessThanOrEqual(86_400_000);
    await db.visualSearch.update({
      where: { id: q.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await worker();
    expect(await db.visualSearch.findUnique({ where: { id: q.id } })).toBeNull();
    expect(await exists(q.key)).toBe(false);
  });

  it('a query whose worker vanished on its last attempt fails, and its photo is deleted', async () => {
    const q = await upload(tinyPng());
    await db.visualSearch.update({
      where: { id: q.id },
      data: { status: 'RUNNING', attempts: 3, lockedUntil: new Date(Date.now() - 1000) },
    });
    await worker();
    const row = await db.visualSearch.findUniqueOrThrow({ where: { id: q.id } });
    expect(row.status).toBe('FAILED');
    expect(row.errorCode).toBe('WORKER_LOST');
    expect(row.imageKey).toBeNull();
    expect(await exists(q.key)).toBe(false);
  });
});
