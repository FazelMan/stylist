// Critical test — M1.5 acceptance 4, CLAUDE.md rule 1, ADR 0011: when the admin turns off
// `allows_personal_images` for a provider, a shopper photo never reaches that provider, not even
// as a fallback. Real API, real Postgres and MinIO, the real Python worker with FAKE_PROVIDER=1;
// the fake provider's call log shows every call that would have left the process.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { S3_PASSWORD, S3_USER } from '../global-setup.js';
import { drainWorker } from './helpers/ai-worker.js';

const PHOTO = readFileSync(
  path.resolve(import.meta.dirname, '../../../apps/api/tests/fixtures/garment-600x800.jpg'),
);
const scratch = mkdtempSync(path.join(tmpdir(), 'stylist-killswitch-'));
const OPENROUTER = {
  provider: 'openrouter',
  protocol: 'openrouter_images',
  model: 'google/gemini-3.1-flash-image',
};
const APINEX = {
  provider: 'apinex',
  protocol: 'openai_images',
  compose_refs: true,
  model: 'test/apinex-image',
};

let api: TestApi;
let db: PrismaClient;
let shopId: string;
let personId: string;
let garmentId: string;

async function setSetting(key: string, value: object): Promise<void> {
  await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

/** M1.9: the shopper's own photo lives in shopper-private, as an APPROVED shopper photo. */
async function shopperPhoto(): Promise<string> {
  const storageKey = 'p/kill-switch-person';
  const s3 = new S3Client({
    endpoint: inject('s3Endpoint'),
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: S3_USER, secretAccessKey: S3_PASSWORD },
  });
  await s3.send(
    new PutObjectCommand({
      Bucket: 'shopper-private',
      Key: storageKey,
      Body: PHOTO,
      ContentType: 'image/jpeg',
    }),
  );
  s3.destroy();
  const session = await db.shopperSession.create({ data: { ipHash: 'kill-switch' } });
  const photo = await db.shopperPhoto.create({
    data: {
      shopId,
      sessionId: session.id,
      storageKey,
      consentAt: new Date(),
      expiresAt: new Date(Date.now() + 86_400_000),
      status: 'APPROVED',
      bytes: PHOTO.length,
    },
  });
  return photo.id;
}

async function approvedMedia(name: string): Promise<string> {
  const storageKey = `shops/${shopId}/media/${name}.jpg`;
  const s3 = new S3Client({
    endpoint: inject('s3Endpoint'),
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: S3_USER, secretAccessKey: S3_PASSWORD },
  });
  await s3.send(
    new PutObjectCommand({
      Bucket: 'shop-private',
      Key: storageKey,
      Body: PHOTO,
      ContentType: 'image/jpeg',
    }),
  );
  s3.destroy();
  const media = await db.media.create({
    data: {
      shopId,
      kind: 'ORIGINAL',
      status: 'APPROVED',
      storageKey,
      width: 600,
      height: 800,
      bytes: PHOTO.length,
      sha256: name.padEnd(64, '0'),
    },
  });
  return media.id;
}

/** Runs one job through the real worker; returns the job, its traces and the provider calls. */
async function run(type: 'CONSUMER_TRYON' | 'STUDIO_DRESS', name: string) {
  const refs =
    type === 'CONSUMER_TRYON'
      ? [
          { mediaId: personId, role: 'PERSON' },
          { mediaId: garmentId, role: 'GARMENT' },
        ]
      : [{ mediaId: garmentId, role: 'GARMENT' }];
  const { id } = await api.createAiJob(shopId, {
    type,
    input: { refs, structured: { category: 'women.tops.shirts' } },
  });
  const callLog = path.join(scratch, `${name}.jsonl`);
  writeFileSync(callLog, '');
  const script = path.join(scratch, `${name}.yaml`);
  // The APInex fallback times out, so every route of the job is tried.
  writeFileSync(script, `"apinex:${APINEX.model}": timeout\n`);
  await drainWorker(inject('databaseUrl'), inject('s3Endpoint'), {
    FAKE_PROVIDER_SCRIPT: script,
    FAKE_PROVIDER_CALL_LOG: callLog,
  });
  const calls = readFileSync(callLog, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { provider: string; model: string });
  return {
    job: await db.job.findUniqueOrThrow({ where: { id } }),
    traces: await db.generationTrace.findMany({
      where: { jobId: id },
      orderBy: { attempt: 'asc' },
    }),
    calls,
  };
}

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  const owner = await api.login('+989350000801');
  shopId = (
    await db.shop.create({
      data: {
        slug: 'kill-switch',
        name: 'کلید قطع',
        members: { create: { userId: owner.userId, role: 'OWNER' } },
      },
    })
  ).id;
  await api.fund({ shopId }, 200);
  personId = await shopperPhoto();
  garmentId = await approvedMedia('garment');
  // Test routing: OpenRouter first, APInex as the fallback, for both job types.
  await setSetting('ai.routing.overrides', {
    capabilities: { consumer_tryon: [OPENROUTER, APINEX], garment_on_model: [OPENROUTER, APINEX] },
    experiments: {},
  });
});

beforeEach(async () => {
  await setSetting('ai.providers.overrides', { openrouter: { allows_personal_images: false } });
});

afterAll(async () => {
  await setSetting('ai.providers.overrides', {});
  await setSetting('ai.routing.overrides', {});
  await db.$disconnect();
  await api.close();
});

describe('allows_personal_images kill switch (acceptance 4)', () => {
  it('a shopper photo job never calls OpenRouter, not even as a fallback', async () => {
    const { job, traces, calls } = await run('CONSUMER_TRYON', 'tryon');
    expect(calls.map((c) => c.provider)).toEqual(['apinex']);
    expect(traces.map((t) => t.adapter)).toEqual(['fake:apinex/openai_images']);
    expect(traces.some((t) => t.adapter.includes('openrouter'))).toBe(false);
    expect(job).toMatchObject({ status: 'FAILED', errorCode: 'PROVIDER_TIMEOUT', outputKeys: [] });
    expect(JSON.stringify(job.qc)).toContain('PERSONAL_IMAGES_BLOCKED');
  });

  it('with no allowed provider left the job fails with PROVIDER_ERROR and no call at all', async () => {
    await setSetting('ai.providers.overrides', {
      openrouter: { allows_personal_images: false },
      apinex: { allows_personal_images: false },
    });
    const { job, traces, calls } = await run('CONSUMER_TRYON', 'tryon-none');
    expect(calls).toEqual([]);
    expect(traces).toEqual([]);
    expect(job).toMatchObject({ status: 'FAILED', errorCode: 'PROVIDER_ERROR' });
  });

  it('acts on the next job without a worker restart, and only on shopper photos', async () => {
    const { job, calls } = await run('STUDIO_DRESS', 'studio');
    // A studio job carries no shopper photo: OpenRouter is still used.
    expect(calls.map((c) => c.provider)).toEqual(['openrouter']);
    expect(job.status).toBe('SUCCEEDED');
  });

  it('turning the switch back on lets shopper photos reach the provider again', async () => {
    await setSetting('ai.providers.overrides', {});
    const { job, calls } = await run('CONSUMER_TRYON', 'tryon-on');
    expect(calls.map((c) => c.provider)).toEqual(['openrouter']);
    expect(job.status).toBe('SUCCEEDED');
  });
});
