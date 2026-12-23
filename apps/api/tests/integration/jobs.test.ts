// docs/phases/phase-1-mvp.md M1.5: AI jobs against real Postgres, Redis, MinIO and the real
// Python worker with FAKE_PROVIDER=1 (acceptance 1–3; PROGRESS.md M1.5 plan, integration tests).
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AiJobType, JobView } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PrismaService } from '../../src/infra/prisma.service';
import { CreditsService } from '../../src/modules/credits';
import { JobsDoneListener, JobsService } from '../../src/modules/jobs';
import { S3_TEST_PASSWORD, S3_TEST_USER } from '../helpers/s3';
import { type RunningWorker, drainWorker, startWorker } from '../helpers/worker';
import { type TestApp, startApp } from './app';

const JPEG = readFileSync(path.join(__dirname, '../fixtures/garment-600x800.jpg'));
const scratch = mkdtempSync(path.join(tmpdir(), 'stylist-m15-'));

let t: TestApp;
let db: PrismaClient;
let baseUrl: string;
let seq = 0;
const nextPhone = () => `+98937${String(1_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const dbUrl = () => inject('databaseUrl');
const s3 = () => inject('s3Endpoint');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Seller {
  token: string;
  shopId: string;
  garmentId: string;
}

async function until<T>(
  what: string,
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  timeoutMs = 30_000,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(v)}`);
    await sleep(100);
  }
}

/** A shop with one APPROVED garment photo (upload → MEDIA_PROCESS by the real worker). */
async function newSeller(slug: string): Promise<Seller> {
  const owner = await t.login(nextPhone());
  const shop = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  const shopId = (shop.body as { id: string }).id;
  // M1.6: jobs reserve credits; 1000 covers the 100-job run (STUDIO_DRESS = 7 each).
  await t.app.get(CreditsService).adminGrant({
    owner: { shopId },
    direction: 'GRANT',
    amount: 1000,
    reasonCode: 'TEST',
    reasonText: 'integration setup',
    idempotencyKey: `it-fund-${shopId}`,
    actorUserId: owner.userId,
  });
  const signed = await http()
    .post(`/v1/shops/${shopId}/media/upload-url`)
    .set(bearer(owner.token))
    .send({ contentType: 'image/jpeg', bytes: JPEG.length, productId: null })
    .expect(201);
  const { uploadUrl, headers, mediaId } = signed.body as {
    uploadUrl: string;
    headers: Record<string, string>;
    mediaId: string;
  };
  expect((await fetch(uploadUrl, { method: 'PUT', headers, body: JPEG })).status).toBe(200);
  await http()
    .post(`/v1/shops/${shopId}/media/${mediaId}/complete`)
    .set(bearer(owner.token))
    .expect(200);
  await drainWorker(dbUrl(), s3());
  const media = await db.media.findUniqueOrThrow({ where: { id: mediaId } });
  expect(media.status).toBe('APPROVED');
  return { token: owner.token, shopId, garmentId: mediaId };
}

async function createJob(
  s: Seller,
  type: AiJobType = 'STUDIO_DRESS',
  idempotencyKey?: string,
): Promise<string> {
  const input = {
    refs: [{ mediaId: s.garmentId, role: 'GARMENT' }],
    structured: { category: 'women.tops.shirts', lengthClass: 'HIP', fit: 'REGULAR' },
  };
  const { id } = await t.app
    .get(PrismaService)
    .forShop(s.shopId, (tx) =>
      t.app.get(JobsService).createAiJob(tx, s.shopId, { type, input, idempotencyKey }),
    );
  return id;
}

const job = (id: string) => db.job.findUniqueOrThrow({ where: { id } });
const traces = (jobId: string) =>
  db.generationTrace.findMany({ where: { jobId }, orderBy: { attempt: 'asc' } });
const generated = (jobId: string) => db.media.findMany({ where: { jobId, kind: 'GENERATED' } });

function script(name: string, routes: Record<string, string>): string {
  const file = path.join(scratch, `${name}.yaml`);
  writeFileSync(
    file,
    Object.entries(routes)
      .map(([k, v]) => `"${k}": "${v}"\n`)
      .join(''),
  );
  return file;
}

// garment_on_model in config/routing.yaml: GEMINI, GPT, then GEMINI once more (APInex only since
// P0.3, ADR 0018).
const GEMINI = 'apinex:grok-imagine-2';
const GPT = 'apinex:free/grok-imagine-2';

beforeAll(async () => {
  t = await startApp({
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: s3(),
    S3_ACCESS_KEY: S3_TEST_USER,
    S3_SECRET_KEY: S3_TEST_PASSWORD,
    JOBS_LISTENER: 'true',
    // Long backup poll: SSE updates in these tests must come from jobs_done.
    JOBS_SSE_POLL_MS: '60000',
  });
  await t.app.listen(0, '127.0.0.1');
  baseUrl = (await t.app.getUrl()).replace('[::1]', '127.0.0.1');
  db = createPrismaClient(dbUrl());
  await until(
    'jobs_done listener',
    () => Promise.resolve(t.app.get(JobsDoneListener).listening),
    Boolean,
  );
});

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('100 concurrent jobs, 4 workers (acceptance 1)', () => {
  it('every job succeeds once, with one trace, one provider call and one Media row', async () => {
    const s = await newSeller('m15-hundred');
    // Created ten at a time (each is its own shop transaction; the pool is small).
    const ids: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      ids.push(...(await Promise.all(Array.from({ length: 10 }, () => createJob(s)))));
    }
    const callLog = path.join(scratch, 'hundred.jsonl');
    const start = new Date();
    const env = { FAKE_PROVIDER_CALL_LOG: callLog };
    await Promise.all(Array.from({ length: 4 }, () => drainWorker(dbUrl(), s3(), env)));

    const jobs = await db.job.findMany({ where: { id: { in: ids } } });
    expect(jobs.map((j) => [j.status, j.attempts, j.outputKeys.length])).toEqual(
      ids.map(() => ['SUCCEEDED', 1, 1]),
    );
    const rows = await db.generationTrace.groupBy({
      by: ['jobId'],
      where: { jobId: { in: ids } },
      _count: { _all: true },
    });
    expect(rows).toHaveLength(100);
    expect(rows.every((r) => r._count._all === 1)).toBe(true);
    const passed = await db.generationTrace.count({
      where: { jobId: { in: ids }, finalVerdict: 'PASS', outputKey: { not: null } },
    });
    expect(passed).toBe(100);
    // One provider call per trace. The queue is shared with the other integration files: a job one
    // of them left behind is drained here too, with its own trace.
    const traced = await db.generationTrace.count({ where: { createdAt: { gte: start } } });
    expect(readFileSync(callLog, 'utf8').trim().split('\n')).toHaveLength(traced);

    const media = await until(
      'generated media',
      () => db.media.findMany({ where: { jobId: { in: ids } } }),
      (m) => m.length >= 100,
    );
    expect(new Set(media.map((m) => m.jobId)).size).toBe(100);
    expect(
      media.every((m) => m.kind === 'GENERATED' && m.status === 'PENDING' && m.aiGenerated),
    ).toBe(true);
    expect(media.every((m) => m.width * 3 === m.height * 2 && m.width >= 1024)).toBe(true);
    // Credits (CLAUDE.md rule 5): every delivered job is charged exactly once.
    const wallet = await until(
      'all captures',
      () => db.creditAccount.findFirstOrThrow({ where: { shopId: s.shopId } }),
      (w) => w.reserved === 0,
    );
    expect(wallet.balance).toBe(30 + 1000 - 100 * 7); // welcome credit (seed) + funding - 100 jobs
    expect(await db.creditLedger.count({ where: { jobId: { in: ids }, kind: 'CAPTURE' } })).toBe(
      100,
    );
  }, 240_000);
});

describe('worker failure and shutdown', () => {
  let s: Seller;
  beforeAll(async () => {
    s = await newSeller('m15-workers');
  });

  const running = (id: string) =>
    until(
      `job ${id} RUNNING`,
      () => job(id),
      (j) => j.status === 'RUNNING',
    );

  it('a worker killed mid-job: the job is reclaimed after the lock expires and finished once (acceptance 2)', async () => {
    const id = await createJob(s);
    const a = await startWorker(dbUrl(), s3(), {
      FAKE_PROVIDER_SCRIPT: script('slow-kill', { '*': 'slow:5000' }),
      WORKER_LOCK_SECONDS: '3',
      WORKER_HEARTBEAT_SECONDS: '1',
    });
    await running(id);
    a.proc.kill('SIGKILL');
    expect(await a.exited).toBe('SIGKILL');
    await until(
      'lock expiry',
      () => job(id),
      (j) => (j.lockedUntil?.getTime() ?? 0) < Date.now(),
      10_000,
    );
    await drainWorker(dbUrl(), s3());
    const done = await job(id);
    expect(done).toMatchObject({ status: 'SUCCEEDED', attempts: 2 });
    expect(done.outputKeys).toEqual([
      expect.stringMatching(new RegExp(`/jobs/${id}/a2-0\\.webp$`)),
    ]);
    expect(await traces(id)).toHaveLength(1);
    expect(
      await until(
        'media',
        () => generated(id),
        (m) => m.length === 1,
      ),
    ).toHaveLength(1);
  });

  it('a stalled worker that wakes up after its job was reclaimed cannot write (fencing)', async () => {
    const id = await createJob(s);
    const a = await startWorker(dbUrl(), s3(), {
      FAKE_PROVIDER_SCRIPT: script('slow-stall', { '*': 'slow:2500' }),
      WORKER_LOCK_SECONDS: '2',
      WORKER_HEARTBEAT_SECONDS: '1',
    });
    try {
      await running(id);
      a.proc.kill('SIGSTOP'); // no heartbeats
      await until(
        'lock expiry',
        () => job(id),
        (j) => (j.lockedUntil?.getTime() ?? 0) < Date.now(),
        10_000,
      );
      await drainWorker(dbUrl(), s3());
      expect(await job(id)).toMatchObject({ status: 'SUCCEEDED', attempts: 2 });
      a.proc.kill('SIGCONT');
      await until(
        'stale worker gives up',
        () => Promise.resolve(a.output()),
        (o) => o.includes('lock-lost'),
      );
    } finally {
      a.proc.kill('SIGCONT');
      a.proc.kill('SIGTERM');
      await a.exited;
    }
    const done = await job(id);
    expect(done).toMatchObject({ status: 'SUCCEEDED', attempts: 2 });
    expect(done.outputKeys).toEqual([expect.stringMatching(/\/a2-0\.webp$/)]);
    expect(await traces(id)).toHaveLength(1);
    expect(
      await until(
        'media',
        () => generated(id),
        (m) => m.length === 1,
      ),
    ).toHaveLength(1);
  });

  it('SIGTERM: a job that outlives the grace period goes back to the queue, not counted (Q97)', async () => {
    const id = await createJob(s);
    const a = await startWorker(dbUrl(), s3(), {
      FAKE_PROVIDER_SCRIPT: script('slow-term', { '*': 'slow:6000' }),
      WORKER_SHUTDOWN_GRACE_SECONDS: '1',
    });
    await running(id);
    a.proc.kill('SIGTERM');
    expect(await a.exited).toBe(0);
    expect(await job(id)).toMatchObject({ status: 'QUEUED', attempts: 0, lockedUntil: null });
    await drainWorker(dbUrl(), s3());
    expect(await job(id)).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
  });

  it('SIGTERM: a job that ends within the grace period is finished before exit', async () => {
    const id = await createJob(s);
    const a = await startWorker(dbUrl(), s3(), {
      FAKE_PROVIDER_SCRIPT: script('slow-grace', { '*': 'slow:1500' }),
      WORKER_SHUTDOWN_GRACE_SECONDS: '20',
    });
    await running(id);
    a.proc.kill('SIGTERM');
    expect(await a.exited).toBe(0);
    expect(await job(id)).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
  });

  it('heartbeat: a job longer than the lock is not claimed by another worker', async () => {
    const id = await createJob(s);
    const a: RunningWorker = await startWorker(dbUrl(), s3(), {
      FAKE_PROVIDER_SCRIPT: script('slow-beat', { '*': 'slow:6000' }),
      WORKER_LOCK_SECONDS: '2',
      WORKER_HEARTBEAT_SECONDS: '1',
    });
    try {
      await running(id);
      await sleep(2500); // past the first lock
      await drainWorker(dbUrl(), s3()); // finds nothing to claim
      await until(
        'job done',
        () => job(id),
        (j) => j.status === 'SUCCEEDED',
        20_000,
      );
    } finally {
      a.proc.kill('SIGTERM');
      await a.exited;
    }
    expect(await job(id)).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
    expect(await traces(id)).toHaveLength(1);
  });
});

describe('fallback end to end (acceptance 3)', () => {
  let s: Seller;
  beforeAll(async () => {
    s = await newSeller('m15-fallback');
    // No experiment split: the first route is always tried first.
    await db.setting.update({
      where: { key: 'ai.routing.overrides' },
      data: { value: { experiments: {} } },
    });
  });
  afterAll(async () => {
    await db.setting.update({ where: { key: 'ai.routing.overrides' }, data: { value: {} } });
  });

  it.each([
    ['timeout', 'TIMEOUT'],
    ['refused', 'CONTENT_REFUSED'],
    ['5xx', 'PROVIDER_5XX'],
    ['rate_limited', 'RATE_LIMITED'],
  ])('first route %s → second route succeeds with two traces', async (behaviour, reason) => {
    const id = await createJob(s);
    await drainWorker(dbUrl(), s3(), {
      FAKE_PROVIDER_SCRIPT: script(`fb-${behaviour}`, { [GEMINI]: behaviour, [GPT]: 'ok' }),
    });
    expect(await job(id)).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
    const rows = await traces(id);
    expect(rows.map((r) => [r.providerModel, r.fallbackReason, r.finalVerdict])).toEqual([
      ['grok-imagine-2', reason, 'FAIL'],
      ['free/grok-imagine-2', null, 'PASS'],
    ]);
    expect(rows[1]?.outputKey).toBeTruthy();
  });

  it('every route failing → FAILED with the last error code and nothing stored', async () => {
    const id = await createJob(s);
    await drainWorker(dbUrl(), s3(), {
      FAKE_PROVIDER_SCRIPT: script('fb-all', { [GEMINI]: 'timeout', [GPT]: 'refused' }),
    });
    const done = await job(id);
    expect(done).toMatchObject({ status: 'FAILED', errorCode: 'PROVIDER_TIMEOUT', outputKeys: [] });
    expect((await traces(id)).map((r) => r.fallbackReason)).toEqual([
      'TIMEOUT',
      'CONTENT_REFUSED',
      null,
    ]);
    // A failed job is not charged: its reservation is released.
    const kinds = await until(
      'release',
      () => db.creditLedger.findMany({ where: { jobId: id }, select: { kind: true } }),
      (rows) => rows.length === 2,
    );
    expect(kinds.map((k) => k.kind).sort()).toEqual(['RELEASE', 'RESERVE']);
  });
});

describe('job API: GET, SSE, cancel, listener', () => {
  let s: Seller;
  let other: Seller;
  beforeAll(async () => {
    s = await newSeller('m15-api');
    other = await newSeller('m15-api-other');
  });

  it('SSE: current status first, then the final status from jobs_done, then closes', async () => {
    const id = await createJob(s);
    const res = await fetch(`${baseUrl}/v1/jobs/${id}/events`, { headers: bearer(s.token) });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/event-stream/);
    const body = res.text();
    await drainWorker(dbUrl(), s3());
    const events = (await body)
      .split('\n\n')
      .filter((e) => e.startsWith('event: status'))
      .map((e) => JSON.parse(e.split('\ndata: ')[1] ?? 'null') as JobView);
    expect(events[0]?.status).toBe('QUEUED');
    const last = events.at(-1);
    expect(last).toMatchObject({ id, status: 'SUCCEEDED', errorCode: null, attempts: 1 });
    expect(last?.outputMediaIds).toHaveLength(1);
    expect(last?.qc.map((c) => c.check)).toContain('color_delta_e');
    expect(JSON.stringify(last?.qc)).not.toContain('threshold');
  });

  it('GET returns the job to members and 404 to another shop', async () => {
    const id = await createJob(s);
    const res = await http().get(`/v1/jobs/${id}`).set(bearer(s.token)).expect(200);
    expect(res.body).toMatchObject({ id, status: 'QUEUED', costCredits: 7, outputMediaIds: [] });
    const denied = await http().get(`/v1/jobs/${id}`).set(bearer(other.token)).expect(404);
    expect(denied.body).toMatchObject({ error: { code: 'JOB_NOT_FOUND' } });
    await http().get(`/v1/jobs/${id}`).expect(401);
    await http().post(`/v1/jobs/${id}/cancel`).set(bearer(s.token)).expect(200);
  });

  it('cancels a QUEUED job (idempotent) and refuses a RUNNING one with 409', async () => {
    const id = await createJob(s);
    const first = await http()
      .post(`/v1/jobs/${id}/cancel`)
      .set({ ...bearer(s.token), 'Idempotency-Key': `cancel-${id}` })
      .expect(200);
    expect(first.body).toMatchObject({ id, status: 'CANCELED' });
    const replay = await http()
      .post(`/v1/jobs/${id}/cancel`)
      .set({ ...bearer(s.token), 'Idempotency-Key': `cancel-${id}` })
      .expect(200);
    expect(replay.body).toEqual(first.body);
    const again = await http().post(`/v1/jobs/${id}/cancel`).set(bearer(s.token)).expect(409);
    expect(again.body).toMatchObject({ error: { code: 'JOB_NOT_CANCELABLE' } });

    const busy = await createJob(s);
    await db.job.update({
      where: { id: busy },
      data: { status: 'RUNNING', attempts: 1, lockedUntil: new Date(Date.now() + 60_000) },
    });
    try {
      await http().post(`/v1/jobs/${busy}/cancel`).set(bearer(s.token)).expect(409);
      expect(await job(busy)).toMatchObject({ status: 'RUNNING' });
    } finally {
      await db.job.update({ where: { id: busy }, data: { status: 'CANCELED', lockedUntil: null } });
    }
    await http().post(`/v1/jobs/${busy}/cancel`).set(bearer(other.token)).expect(404);
  });

  it('a repeated jobs_done does not create duplicate media', async () => {
    const id = await createJob(s);
    await drainWorker(dbUrl(), s3());
    await until(
      'media',
      () => generated(id),
      (m) => m.length === 1,
    );
    const listener = t.app.get(JobsDoneListener);
    await Promise.all([listener.handle(id), listener.handle(id)]);
    expect(await generated(id)).toHaveLength(1);
  });

  it('a failed job creates no media', async () => {
    await db.setting.update({
      where: { key: 'ai.routing.overrides' },
      data: { value: { experiments: {} } },
    });
    try {
      const id = await createJob(s);
      await drainWorker(dbUrl(), s3(), {
        FAKE_PROVIDER_SCRIPT: script('api-fail', { '*': 'malformed' }),
      });
      expect(await job(id)).toMatchObject({ status: 'FAILED', errorCode: 'PROVIDER_ERROR' });
      await t.app.get(JobsDoneListener).handle(id);
      expect(await generated(id)).toHaveLength(0);
      const view = await http().get(`/v1/jobs/${id}`).set(bearer(s.token)).expect(200);
      expect((view.body as JobView).errorMessage).toContain('اعتباری کم نشد');
    } finally {
      await db.setting.update({ where: { key: 'ai.routing.overrides' }, data: { value: {} } });
    }
  });
});
