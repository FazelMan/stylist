// Critical test — ADR 0086, in the spirit of CLAUDE.md rule 7: a shopper's recording is never kept.
// The table is outside the WAL, the worker clears the recording as it takes it, and no row is left
// after an answer, a refusal or a shopper who went away. No file and no log line carries what was
// said.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { drainWorker } from './helpers/ai-worker.js';

let api: TestApi;
let db: PrismaClient;
const worker = () => drainWorker(inject('databaseUrl'), inject('s3Endpoint'));

/** A second of sound (or silence) as the browser sends it: 16 kHz, mono, PCM16. */
function wav(value: number): Buffer {
  const pcm = Buffer.alloc(32_000);
  for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(value, i);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(16_000, 24);
  head.writeUInt32LE(32_000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

async function say(body: Buffer, path = '') {
  const res = await fetch(`${api.baseUrl}/v1/public/voice-search${path}`, {
    method: 'POST',
    headers: { 'content-type': 'audio/wav' },
    body: new Uint8Array(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

const waiting = () =>
  expect.poll(() => db.voiceSearch.count({ where: { status: 'QUEUED' } })).toBe(1);

beforeAll(async () => {
  api = await startTestApi({
    databaseUrl: inject('databaseUrl'),
    redisUrl: inject('redisUrl'),
    env: { OPENSEARCH_URL: inject('opensearchUrl'), OPENSEARCH_INDEX_PREFIX: 'crit-voice' },
  });
  db = createPrismaClient(inject('databaseUrl'));
  await db.setting.upsert({
    where: { key: 'features.v2' },
    create: { key: 'features.v2', value: { global: { voiceSearch: true } } },
    update: { value: { global: { voiceSearch: true } } },
  });
  await worker(); // publishes the recognizer: voice search on
});

afterAll(async () => {
  await db.setting.deleteMany({ where: { key: 'features.v2' } });
  await db.$disconnect();
  await api.close();
});

afterEach(async () => {
  await db.voiceSearch.deleteMany();
});

describe('recordings of voice search', () => {
  it('the table is not in the WAL', async () => {
    const rows = await db.$queryRaw<{ relpersistence: string }[]>`
      SELECT relpersistence::text FROM pg_class WHERE oid = 'voice_searches'::regclass`;
    expect(rows).toEqual([{ relpersistence: 'u' }]);
  });

  it('nothing is left after an answer, and the worker log does not say what was heard', async () => {
    const answer = say(wav(5000));
    await waiting();
    const log = await worker();
    expect(await answer).toEqual({ status: 200, json: { text: 'مانتو', language: 'fa' } });
    expect(log).not.toContain('مانتو');
    expect(await db.voiceSearch.count()).toBe(0);
  });

  it('nothing is left when no speech was heard', async () => {
    const answer = say(wav(0));
    await waiting();
    await worker();
    expect((await answer).status).toBe(422);
    expect(await db.voiceSearch.count()).toBe(0);
  });

  it('nothing is left of a recording read while the shopper still speaks', async () => {
    const answer = say(wav(5000), '/partial');
    await waiting();
    const log = await worker();
    expect(await answer).toEqual({ status: 200, json: { text: 'مانتو', language: 'fa' } });
    expect(log).not.toContain('مانتو');
    expect(await db.voiceSearch.count()).toBe(0);

    const silence = say(wav(0), '/partial');
    await waiting();
    await worker();
    expect(await silence).toEqual({ status: 200, json: { text: '', language: null } });
    expect(await db.voiceSearch.count()).toBe(0);
  });

  it('nothing is left when no worker answers', async () => {
    expect((await say(wav(5000))).status).toBe(503);
    expect((await say(wav(5000), '/partial')).status).toBe(503);
    expect(await db.voiceSearch.count()).toBe(0);
  }, 20_000);

  it('a row nobody came back for loses its recording when taken, and goes when it expires', async () => {
    const row = (id: string, expires: number) => ({
      id,
      audio: new Uint8Array(wav(5000)),
      expiresAt: new Date(Date.now() + expires),
    });
    await db.voiceSearch.createMany({ data: [row('left', 60_000), row('old', -1000)] });
    await worker();
    const rows = await db.voiceSearch.findMany();
    expect(rows.map((r) => [r.id, r.audio])).toEqual([['left', null]]);
  });
});
