// Critical test — CLAUDE.md rule 8 and docs/08 §5: provider provenance metadata (C2PA/JUMBF in
// APP11, XMP in APP1) is never stripped. The real Python worker (FAKE_PROVIDER=1, behaviour
// "provenance": the fake signs its JPEG like a real provider) runs a photoshoot shot through
// colour correction and finishing; every output file still carries the provider's segments.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { S3_PASSWORD, S3_USER } from '../global-setup.js';
import { drainWorker } from './helpers/ai-worker.js';
import { readPrivate, shootShop } from './helpers/photoshoot.js';

// The same bytes as FAKE_XMP / FAKE_JUMBF in apps/ai-worker/src/ai_worker/router/fake.py.
const XMP = Buffer.from(
  'http://ns.adobe.com/xap/1.0/\x00<x:xmpmeta>fake-provider</x:xmpmeta>',
  'latin1',
);
const JUMBF = Buffer.from(
  'JP\x00\x01\x00\x00\x00\x01\x00\x00\x00\x18jumbfake-c2pa-manifest!',
  'latin1',
);

let api: TestApi;
let db: PrismaClient;
let script: string;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** RIFF chunks of a WebP file: fourcc → payload. */
function riff(webp: Buffer): Map<string, Buffer> {
  expect(webp.subarray(0, 4).toString('latin1')).toBe('RIFF');
  const out = new Map<string, Buffer>();
  let i = 12;
  while (i + 8 <= webp.length) {
    const size = webp.readUInt32LE(i + 4);
    out.set(webp.subarray(i, i + 4).toString('latin1'), webp.subarray(i + 8, i + 8 + size));
    i += 8 + size + (size % 2);
  }
  return out;
}

/** JPEG marker segments before the scan: [marker, payload]. */
function segments(jpeg: Buffer): [number, Buffer][] {
  expect(jpeg.readUInt16BE(0)).toBe(0xffd8);
  const out: [number, Buffer][] = [];
  let i = 2;
  while (i + 4 <= jpeg.length && jpeg[i] === 0xff) {
    const marker = jpeg[i + 1] ?? 0;
    if (marker === 0xda || marker === 0xd9) break;
    const len = jpeg.readUInt16BE(i + 2);
    out.push([marker, jpeg.subarray(i + 4, i + 2 + len)]);
    i += 2 + len;
  }
  return out;
}

beforeAll(async () => {
  // Real S3: publishing copies the output into the product's media, read again by the worker.
  api = await startTestApi({
    databaseUrl: inject('databaseUrl'),
    redisUrl: inject('redisUrl'),
    env: {
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: inject('s3Endpoint'),
      S3_ACCESS_KEY: S3_USER,
      S3_SECRET_KEY: S3_PASSWORD,
    },
  });
  db = createPrismaClient(inject('databaseUrl'));
  const scratch = mkdtempSync(path.join(tmpdir(), 'stylist-ps-provenance-'));
  script = path.join(scratch, 'script.yaml');
  writeFileSync(script, '"*": provenance\n');
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('photoshoot outputs keep provider provenance', () => {
  it('every finished JPEG has the provider APP1 XMP and APP11 JUMBF segments', async () => {
    const s = await shootShop(api, db, '+989350000902', 'crit-ps-provenance');
    const res = await s.call(
      'POST',
      `/v1/shops/${s.shopId}/photoshoot/batches`,
      { productIds: [s.productId], shotTypes: ['FRONT_FULL'], identityPackId: s.packId },
      { 'Idempotency-Key': 'crit-provenance-1' },
    );
    expect(res.status).toBe(201);
    const batchId = (res.json as { id: string }).id;

    await drainWorker(inject('databaseUrl'), inject('s3Endpoint'), {
      FAKE_PROVIDER_SCRIPT: script,
    });

    const job = await db.job.findFirstOrThrow({ where: { photoshootBatchId: batchId } });
    expect(['SUCCEEDED', 'NEEDS_REVIEW']).toContain(job.status);
    expect(job.outputKeys.length).toBeGreaterThan(0);
    // The local steps ran (the file was really re-encoded, not passed through).
    const adapters = (await db.generationTrace.findMany({ where: { jobId: job.id } })).map(
      (t) => t.adapter,
    );
    expect(adapters).toEqual(expect.arrayContaining(['local/color_lab', 'local/finishing']));

    for (const key of job.outputKeys) {
      const segs = segments(await readPrivate(key));
      const app1 = segs.filter(([m]) => m === 0xe1).map(([, p]) => p);
      const app11 = segs.filter(([m]) => m === 0xeb).map(([, p]) => p);
      expect(
        app1.some((p) => p.equals(XMP)),
        `XMP kept in ${key}`,
      ).toBe(true);
      expect(
        app11.some((p) => p.equals(JUMBF)),
        `JUMBF kept in ${key}`,
      ).toBe(true);
      // An sRGB ICC profile was added by finishing, next to (not instead of) the provenance.
      expect(
        segs.some(([m, p]) => m === 0xe2 && p.subarray(0, 11).toString() === 'ICC_PROFILE'),
      ).toBe(true);
    }
  });

  it('the image published to the storefront keeps them too (original JPEG and WebP copies)', async () => {
    const s = await shootShop(api, db, '+989350000903', 'crit-ps-published');
    const res = await s.call(
      'POST',
      `/v1/shops/${s.shopId}/photoshoot/batches`,
      { productIds: [s.productId], shotTypes: ['FRONT_FULL'], identityPackId: s.packId },
      { 'Idempotency-Key': 'crit-provenance-2' },
    );
    expect(res.status).toBe(201);
    const batchId = (res.json as { id: string }).id;
    await drainWorker(inject('databaseUrl'), inject('s3Endpoint'), {
      FAKE_PROVIDER_SCRIPT: script,
    });
    // The API's job listener turns the outputs into GENERATED media; then the batch is in review.
    for (let i = 0; ; i++) {
      const b = await s.call('GET', `/v1/shops/${s.shopId}/photoshoot/batches/${batchId}`);
      if ((b.json as { status: string }).status === 'REVIEW') break;
      if (i > 200) throw new Error('batch never reached REVIEW');
      await sleep(100);
    }
    expect(
      (await s.call('POST', `/v1/shops/${s.shopId}/photoshoot/batches/${batchId}/approve-all`, {}))
        .status,
    ).toBe(200);
    const pub = await s.call(
      'POST',
      `/v1/shops/${s.shopId}/photoshoot/batches/${batchId}/publish`,
      { target: 'STOREFRONT', featuredShot: null },
      { 'Idempotency-Key': 'crit-provenance-pub' },
    );
    expect(pub.status).toBe(200);
    // The copied image is processed like any upload (MEDIA_PROCESS) by the worker.
    await drainWorker(inject('databaseUrl'), inject('s3Endpoint'));
    const media = await db.media.findFirstOrThrow({
      where: { productId: s.productId, kind: 'ORIGINAL', aiGenerated: true },
    });
    expect(['APPROVED', 'PUBLISHED']).toContain(media.status);

    const original = segments(await readPrivate(media.storageKey));
    expect(original.some(([m, p]) => m === 0xe1 && p.equals(XMP))).toBe(true);
    expect(original.some(([m, p]) => m === 0xeb && p.equals(JUMBF))).toBe(true);
    const job = await db.job.findUniqueOrThrow({ where: { id: media.jobId ?? '' } });
    const publicKeys = job.outputKeys.filter((k) => k.endsWith('.webp'));
    expect(publicKeys.length).toBeGreaterThan(0);
    for (const key of publicKeys) {
      // The same bytes are what the storefront serves once the product is public.
      const chunks = riff(await readPrivate(key));
      expect(chunks.get('XMP ')?.toString('latin1'), `XMP in ${key}`).toBe(
        XMP.subarray('http://ns.adobe.com/xap/1.0/\x00'.length).toString('latin1'),
      );
      expect(chunks.get('C2PA')?.includes(JUMBF.subarray(16)), `C2PA in ${key}`).toBe(true);
    }
  });
});
