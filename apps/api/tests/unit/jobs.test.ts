import { EventEmitter } from 'node:events';
import { context, propagation, trace } from '@opentelemetry/api';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import type { PrismaService, TenantTx } from '../../src/infra/prisma.service';
import type { SettingsService } from '../../src/infra/settings.service';
import { CreditsService } from '../../src/modules/credits/credits.service';
import { JobsDoneListener, type ListenConnection } from '../../src/modules/jobs/jobs-done.listener';
import { JobsController } from '../../src/modules/jobs/jobs.controller';
import {
  type FinishedJob,
  JobsService,
  jobErrorMessage,
  parseOutputs,
} from '../../src/modules/jobs/jobs.service';
import type { IdempotencyService } from '../../src/infra/idempotency.service';
import { testEnv } from '../helpers/env';

const VALID_INPUT = {
  refs: [
    { mediaId: 'm-person', role: 'PERSONA' },
    { mediaId: 'm-garment', role: 'GARMENT' },
  ],
  structured: { category: 'women.tops.shirts' },
};

interface Row {
  id: string;
  shopId: string;
  idempotencyKey: string | null;
  [k: string]: unknown;
}

/** Just enough of a transaction for createAiJob: a unique (shopId, idempotencyKey) index. */
function jobTx() {
  const rows: Row[] = [];
  const tx = {
    job: {
      createMany: vi.fn(({ data }: { data: Row[] }) => {
        let count = 0;
        for (const row of data) {
          const dup = rows.some(
            (r) =>
              r.idempotencyKey !== null &&
              r.shopId === row.shopId &&
              r.idempotencyKey === row.idempotencyKey,
          );
          if (!dup) {
            rows.push(row);
            count += 1;
          }
        }
        return Promise.resolve({ count });
      }),
      findFirst: vi.fn(({ where }: { where: { shopId: string; idempotencyKey: string } }) => {
        const row = rows.find(
          (r) => r.shopId === where.shopId && r.idempotencyKey === where.idempotencyKey,
        );
        return Promise.resolve(row ? { id: row.id } : null);
      }),
      findUniqueOrThrow: vi.fn(
        ({
          where,
        }: {
          where: { shopId_idempotencyKey: { shopId: string; idempotencyKey: string } };
        }) => {
          const k = where.shopId_idempotencyKey;
          const row = rows.find(
            (r) => r.shopId === k.shopId && r.idempotencyKey === k.idempotencyKey,
          );
          return row ? Promise.resolve({ id: row.id }) : Promise.reject(new Error('not found'));
        },
      ),
    },
  };
  return { rows, tx: tx as unknown as TenantTx };
}

function settings(values: Record<string, unknown> = {}): SettingsService {
  return {
    get: (
      key: string,
      schema: { safeParse(v: unknown): { success: boolean; data?: unknown } },
      fallback: unknown,
    ) => {
      const parsed = schema.safeParse(values[key]);
      return Promise.resolve(parsed.success ? parsed.data : fallback);
    },
  } as unknown as SettingsService;
}

function service(values: Record<string, unknown> = {}, prisma: unknown = null) {
  const credits = new CreditsService(null as unknown as PrismaService, null as never);
  // The wallet SQL is covered by the critical tests; here only the calls matter.
  vi.spyOn(credits, 'accountFor').mockResolvedValue('acc-shop');
  vi.spyOn(credits, 'costFor').mockImplementation((_tx, _acc, base) => Promise.resolve(base));
  const reserve = vi.spyOn(credits, 'reserve').mockResolvedValue();
  const capture = vi.spyOn(credits, 'capture').mockResolvedValue();
  const release = vi.spyOn(credits, 'release').mockResolvedValue();
  const jobs = new JobsService(prisma as PrismaService, settings(values), credits, testEnv());
  // AI availability has its own tests below; here the providers are up.
  vi.spyOn(jobs, 'assertAiAvailable').mockResolvedValue();
  return { jobs, reserve, capture, release };
}

describe('JobsService.createAiJob', () => {
  it('rejects invalid input before writing or reserving', async () => {
    const { jobs, reserve } = service();
    const { rows, tx } = jobTx();
    const bad = { ...VALID_INPUT, refs: [...VALID_INPUT.refs].reverse() }; // garment before person
    await expect(
      jobs.createAiJob(tx, 's1', { type: 'STUDIO_DRESS', input: bad }),
    ).rejects.toSatisfy((e: unknown) => e instanceof DomainError && e.code === 'JOB_INPUT_INVALID');
    await expect(
      jobs.createAiJob(tx, 's1', { type: 'MEDIA_PROCESS' as never, input: VALID_INPUT }),
    ).rejects.toSatisfy((e: unknown) => e instanceof DomainError && e.code === 'JOB_INPUT_INVALID');
    expect(rows).toHaveLength(0);
    expect(reserve).not.toHaveBeenCalled();
  });

  it('takes the cost from credits.costs and maxAttempts from jobs.maxAttempts', async () => {
    const { jobs, reserve } = service({
      'credits.costs': { STUDIO_DRESS: 9 },
      'jobs.maxAttempts': 2,
    });
    const { rows, tx } = jobTx();
    const { id, created } = await jobs.createAiJob(tx, 's1', {
      type: 'STUDIO_DRESS',
      input: VALID_INPUT,
      userId: 'u1',
    });
    expect(created).toBe(true);
    expect(rows[0]).toMatchObject({
      id,
      shopId: 's1',
      type: 'STUDIO_DRESS',
      costCredits: 9,
      maxAttempts: 2,
      createdByUserId: 'u1',
      traceparent: null,
    });
    expect(reserve).toHaveBeenCalledExactlyOnceWith(tx, 'acc-shop', 9, id);
  });

  it('falls back to the documented costs when the setting is missing or invalid', async () => {
    const { jobs } = service({ 'credits.costs': 'oops' });
    const { rows, tx } = jobTx();
    // Each AI type is validated by its own input schema (M1.7 الف): an identity pack input.
    const input = {
      packId: 'p1',
      description: {
        gender: 'FEMALE',
        ageBand: '26_35',
        heightCm: 170,
        bodyShape: 'AVERAGE',
        skinTone: 'MEDIUM',
        hair: 'LONG_WAVY',
      },
      text: null,
      count: 6,
    };
    await jobs.createAiJob(tx, 's1', { type: 'IDENTITY_PACK_CREATE', input });
    expect(rows[0]).toMatchObject({ costCredits: 20, maxAttempts: 3 });
  });

  it('rejects a photoshoot shot whose input is not the photoshoot schema', async () => {
    const { jobs } = service();
    const { tx } = jobTx();
    await expect(
      jobs.createAiJob(tx, 's1', { type: 'PHOTOSHOOT_SHOT', input: VALID_INPUT }),
    ).rejects.toMatchObject({ code: 'JOB_INPUT_INVALID' });
  });

  it('returns the first job for a repeated idempotency key and reserves once', async () => {
    const { jobs, reserve } = service();
    const { rows, tx } = jobTx();
    const req = { type: 'STUDIO_DRESS' as const, input: VALID_INPUT, idempotencyKey: 'k-1' };
    const first = await jobs.createAiJob(tx, 's1', req);
    const second = await jobs.createAiJob(tx, 's1', req);
    expect(second).toEqual({ id: first.id, created: false });
    expect(rows).toHaveLength(1);
    expect(reserve).toHaveBeenCalledOnce();
    // The same key in another shop is a different job.
    const other = await jobs.createAiJob(tx, 's2', req);
    expect(other.created).toBe(true);
  });

  it('during an outage a replayed key still returns its job; a new one is refused', async () => {
    const { jobs, reserve } = service();
    const { tx } = jobTx();
    const req = { type: 'STUDIO_DRESS' as const, input: VALID_INPUT, idempotencyKey: 'k-9' };
    const first = await jobs.createAiJob(tx, 's1', req);
    vi.spyOn(jobs, 'assertAiAvailable').mockRejectedValue(new DomainError('AI_UNAVAILABLE'));
    await expect(jobs.createAiJob(tx, 's1', req)).resolves.toEqual({
      id: first.id,
      created: false,
    });
    await expect(
      jobs.createAiJob(tx, 's1', { ...req, idempotencyKey: 'k-10' }),
    ).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(reserve).toHaveBeenCalledOnce();
  });
});

describe('JobsService trace context', () => {
  it('stores the W3C traceparent of the creating span when tracing is on (Q83)', async () => {
    const provider = new NodeTracerProvider();
    provider.register();
    try {
      const { jobs } = service();
      const { rows, tx } = jobTx();
      await jobs.createAiJob(tx, 's1', { type: 'STUDIO_DRESS', input: VALID_INPUT });
      expect(rows[0]?.traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    } finally {
      await provider.shutdown();
      trace.disable();
      propagation.disable();
      context.disable();
    }
  });
});

describe('job view helpers', () => {
  it('gives the Persian message of job error codes', () => {
    expect(jobErrorMessage(null)).toBeNull();
    expect(jobErrorMessage('WORKER_LOST')).toContain('اعتباری کم نشد');
    expect(jobErrorMessage('NO_SUCH_CODE')).toBeTruthy();
  });

  it('reads only well-formed outputs from job.qc', () => {
    const sha = 'a'.repeat(64);
    const good = {
      key: 'shops/s/jobs/j/a1-0.webp',
      width: 1024,
      height: 1536,
      bytes: 9,
      sha256: sha,
      contentType: 'image/webp',
    };
    expect(parseOutputs({ outputs: [good] })).toEqual([good]);
    expect(parseOutputs({ outputs: [{ ...good, sha256: 'x' }] })).toEqual([]);
    expect(parseOutputs(null)).toEqual([]);
  });
});

describe('JobsService hooks', () => {
  it('charges delivered jobs and releases failed or canceled ones (rule 5, Q4)', async () => {
    const { jobs, capture, release } = service();
    const finished = (
      id: string,
      status: FinishedJob['status'],
      type = 'STUDIO_DRESS',
    ): FinishedJob => ({ id, shopId: 's1', type, status, outputs: [] });
    await jobs.dispatchFinished(finished('ok', 'SUCCEEDED'));
    await jobs.dispatchFinished(finished('review', 'NEEDS_REVIEW'));
    await jobs.dispatchFinished(finished('bad', 'FAILED'));
    await jobs.dispatchFinished(finished('gone', 'CANCELED'));
    // A try-on in review is never shown to the shopper, so it is not charged.
    await jobs.dispatchFinished(finished('tryon-review', 'NEEDS_REVIEW', 'CONSUMER_TRYON'));
    await jobs.dispatchFinished(finished('tryon-blocked', 'FAILED', 'CONSUMER_TRYON'));
    await jobs.dispatchFinished(finished('tryon-canceled', 'CANCELED', 'CONSUMER_TRYON'));
    await jobs.dispatchFinished(finished('tryon-ok', 'SUCCEEDED', 'CONSUMER_TRYON'));
    // M1.9 (Q5): a finished try-on is charged only when the shopper first receives it.
    expect(capture.mock.calls.map((c) => c[0])).toEqual(['ok', 'review']);
    expect(release.mock.calls.map((c) => c[0])).toEqual([
      'bad',
      'gone',
      'tryon-review',
      'tryon-blocked',
      'tryon-canceled',
    ]);
  });

  it('runs every handler even when one fails', async () => {
    const { jobs } = service();
    const seen: string[] = [];
    jobs.onJobFinished(() => Promise.reject(new Error('boom')));
    jobs.onJobFinished((job) => {
      seen.push(job.id);
      return Promise.resolve();
    });
    const job: FinishedJob = {
      id: 'j1',
      shopId: 's1',
      type: 'STUDIO_DRESS',
      status: 'SUCCEEDED',
      outputs: [],
    };
    const errors = await jobs.dispatchFinished(job);
    expect(seen).toEqual(['j1']);
    expect(errors).toHaveLength(1);
  });

  it('looks a job up only among the caller’s shops (Q87)', async () => {
    const findFirst = vi.fn(({ where }: { where: { id: string; shopId: { in: string[] } } }) =>
      Promise.resolve(
        where.shopId.in.includes('s1') && where.id === 'j1' ? { shopId: 's1' } : null,
      ),
    );
    const prisma = { unscoped: () => ({ job: { findFirst } }) };
    const { jobs } = service({}, prisma);
    expect(await jobs.access('u1', 'j1')).toBeNull(); // no shops module: nobody is a member
    expect(findFirst).not.toHaveBeenCalled();
    jobs.provideMembership(() => Promise.resolve(new Map([['s1', 'EDITOR' as const]])));
    expect(await jobs.access('u1', 'j1')).toEqual({ shopId: 's1', role: 'EDITOR' });
    expect(await jobs.access('u1', 'j-other')).toBeNull();
    expect(findFirst.mock.calls.every(([a]) => a.where.shopId.in.length > 0)).toBe(true);
  });
});

// ---------- listener ----------

class FakeConn extends EventEmitter implements ListenConnection {
  queries: string[] = [];
  ended = false;
  constructor(private readonly fail = false) {
    super();
  }
  connect(): Promise<unknown> {
    return this.fail ? Promise.reject(new Error('refused')) : Promise.resolve();
  }
  query(sql: string): Promise<unknown> {
    this.queries.push(sql);
    return Promise.resolve();
  }
  end(): Promise<void> {
    this.ended = true;
    return Promise.resolve();
  }
}

function listenerWith(conns: FakeConn[], finishedSince: string[][] = []) {
  const handled: string[] = [];
  const since: Date[] = [];
  const jobs = {
    finishedJob: (id: string) =>
      Promise.resolve<FinishedJob>({
        id,
        shopId: 's1',
        type: 'STUDIO_DRESS',
        status: 'SUCCEEDED',
        outputs: [],
      }),
    dispatchFinished: (job: FinishedJob) => {
      handled.push(job.id);
      return Promise.resolve([]);
    },
    finishedSince: (d: Date) => {
      since.push(d);
      return Promise.resolve(finishedSince.shift() ?? []);
    },
  } as unknown as JobsService;
  const queue = [...conns];
  const listener = new JobsDoneListener(testEnv({ JOBS_LISTENER: 'true' }), jobs, () => {
    const next = queue.shift();
    if (!next) throw new Error('no more connections');
    return next;
  });
  return { listener, handled, since };
}

const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

describe('JobsDoneListener', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('listens, handles notifications and notifies subscribers', async () => {
    const conn = new FakeConn();
    const { listener, handled } = listenerWith([conn]);
    await listener.onApplicationBootstrap();
    expect(conn.queries).toEqual(['LISTEN jobs_done']);
    const ping = vi.fn();
    const off = listener.subscribe('j1', ping);
    conn.emit('notification', { channel: 'jobs_done', payload: 'j1' });
    conn.emit('notification', { channel: 'other', payload: 'j2' });
    await listener.handle('j3');
    expect(handled).toEqual(['j1', 'j3']);
    expect(ping).toHaveBeenCalledOnce();
    off();
    await listener.onApplicationShutdown();
    expect(conn.ended).toBe(true);
  });

  it('reconnects after a lost connection and re-reads jobs finished in the gap', async () => {
    vi.useFakeTimers();
    const first = new FakeConn();
    const refused = new FakeConn(true);
    const second = new FakeConn();
    const { listener, handled, since } = listenerWith([first, refused, second], [[], ['j-missed']]);
    await listener.onApplicationBootstrap();
    expect(listener.listening).toBe(true);
    const lostAt = Date.now();
    first.emit('end');
    expect(listener.listening).toBe(false);
    await vi.advanceTimersByTimeAsync(500); // refused
    expect(listener.listening).toBe(false);
    await vi.advanceTimersByTimeAsync(1000); // backoff doubled, then connected
    await flush();
    expect(listener.listening).toBe(true);
    expect(second.queries).toEqual(['LISTEN jobs_done']);
    expect(handled).toEqual(['j-missed']);
    // Catch-up starts before the moment the connection was lost.
    expect(since[1]?.getTime()).toBeLessThan(lostAt);
    await listener.onApplicationShutdown();
  });

  it('does nothing when JOBS_LISTENER is off', async () => {
    const factory = vi.fn();
    const listener = new JobsDoneListener(
      testEnv({ JOBS_LISTENER: 'false' }),
      null as unknown as JobsService,
      factory,
    );
    await listener.onApplicationBootstrap();
    expect(factory).not.toHaveBeenCalled();
  });
});

// ---------- controller access ----------

describe('JobsController access', () => {
  function controller(role: 'VIEWER' | 'EDITOR' | null, shop: string | null = 's1') {
    const jobs = {
      access: () => Promise.resolve(shop && role ? { shopId: shop, role } : null),
      view: vi.fn(() => Promise.resolve({ id: 'j1' })),
      cancel: vi.fn(() => Promise.resolve({ id: 'j1' })),
    };
    const idempotency = {
      run: (_s: string, _k: string | undefined, _b: unknown, fn: () => Promise<unknown>) => fn(),
    } as unknown as IdempotencyService;
    const ctl = new JobsController(
      jobs as unknown as JobsService,
      null as unknown as JobsDoneListener,
      idempotency,
      testEnv(),
    );
    return { ctl, jobs };
  }
  const auth = { sub: 'u1', role: 'USER' } as never;
  const code = (c: string) => (e: unknown) => e instanceof DomainError && e.code === c;

  it('answers 404 to a non-member and for an unknown job', async () => {
    await expect(controller(null).ctl.get(auth, 'j1')).rejects.toSatisfy(code('JOB_NOT_FOUND'));
    await expect(controller('EDITOR', null).ctl.get(auth, 'j1')).rejects.toSatisfy(
      code('JOB_NOT_FOUND'),
    );
  });

  it('lets a viewer read but not cancel', async () => {
    const { ctl, jobs } = controller('VIEWER');
    await ctl.get(auth, 'j1');
    expect(jobs.view).toHaveBeenCalledWith('s1', 'j1');
    await expect(ctl.cancel(auth, 'j1', undefined)).rejects.toSatisfy(code('SHOP_FORBIDDEN'));
    expect(jobs.cancel).not.toHaveBeenCalled();
  });

  it('lets an editor cancel', async () => {
    const { ctl, jobs } = controller('EDITOR');
    await ctl.cancel(auth, 'j1', 'key-1');
    expect(jobs.cancel).toHaveBeenCalledWith('s1', 'j1');
  });
});

describe('JobsService.aiStatus (M1.12 «AI در دسترس نیست»)', () => {
  const down = { status: 'FAILED', errorCode: 'PROVIDER_TIMEOUT', shopId: 'shop-a' };
  const downB = { ...down, shopId: 'shop-b' };
  const ok = { status: 'SUCCEEDED', errorCode: null, shopId: 'shop-a' };
  let findMany: { where: { finishedAt: { gte: Date } }; take: number } | null = null;
  function withLatest(latest: object[], disabled = false, env: Record<string, string> = {}) {
    const prisma = {
      side: () => ({
        job: {
          findMany: (args: typeof findMany) => {
            findMany = args;
            return Promise.resolve(latest);
          },
        },
        setting: {
          findUnique: ({ where }: { where: { key: string } }) =>
            Promise.resolve(where.key === 'ai.disabled' ? { value: disabled } : null),
        },
      }),
    };
    const settingsMock = {
      get: (_key: string, _s: unknown, fallback: unknown) => Promise.resolve(fallback),
      raw: (key: string) => Promise.resolve(key === 'ai.disabled' ? disabled : undefined),
    } as unknown as SettingsService;
    return new JobsService(
      prisma as unknown as PrismaService,
      settingsMock,
      new CreditsService(null as unknown as PrismaService, null as never),
      testEnv({ AI_UNAVAILABLE_MIN_FAILURES: '3', ...env }),
    );
  }

  it('is down when the latest 3 jobs all failed at the provider, and refuses new jobs', async () => {
    const err = { status: 'FAILED', errorCode: 'PROVIDER_ERROR', shopId: 'shop-c' };
    const jobs = withLatest([down, downB, err]);
    const now = new Date('2026-12-07T10:00:00Z');
    await expect(jobs.aiStatus(now)).resolves.toEqual({
      available: false,
      reason: 'PROVIDERS_DOWN',
    });
    // Only the last 10 minutes, the latest 3 finished jobs.
    expect(findMany?.where.finishedAt.gte).toEqual(new Date('2026-12-07T09:50:00Z'));
    expect(findMany?.take).toBe(3);
    await expect(jobs.assertAiAvailable()).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
  });

  it("one shop's failures never turn AI off for the platform", async () => {
    await expect(withLatest([down, down, down]).aiStatus()).resolves.toEqual({
      available: true,
      reason: null,
    });
  });

  it('stays up with fewer jobs, a recent delivery, or a failure that is not the provider', async () => {
    const up = { available: true, reason: null };
    await expect(withLatest([down, downB]).aiStatus()).resolves.toEqual(up);
    await expect(withLatest([down, ok, downB]).aiStatus()).resolves.toEqual(up);
    const qc = { status: 'FAILED', errorCode: 'QC_FAILED', shopId: 'shop-c' };
    await expect(withLatest([down, downB, qc]).aiStatus()).resolves.toEqual(up);
  });

  it('a media_stylist worker answers only for the studio types its switches turn on (ADR 0082)', async () => {
    const off = { available: false, reason: 'DISABLED' };
    const up = { available: true, reason: null };
    const restyleOnly = withLatest([], false, {
      WORKER_SCOPE: 'media_stylist',
      WORKER_STUDIO_RESTYLE: 'true',
    });
    await expect(restyleOnly.aiStatus(new Date(), 'STUDIO_RESTYLE')).resolves.toEqual(up);
    await expect(restyleOnly.aiStatus(new Date(), 'STUDIO_DRESS')).resolves.toEqual(off);
    await expect(restyleOnly.aiStatus(new Date(), 'STUDIO_RACK')).resolves.toEqual(off);
    await expect(restyleOnly.aiStatus(new Date())).resolves.toEqual(off);
    const dressOnly = withLatest([], false, {
      WORKER_SCOPE: 'media_stylist',
      WORKER_STUDIO_DRESS: 'true',
    });
    await expect(dressOnly.aiStatus(new Date(), 'STUDIO_DRESS')).resolves.toEqual(up);
    await expect(dressOnly.aiStatus(new Date(), 'STUDIO_RESTYLE')).resolves.toEqual(off);
  });

  it('the rack and the photoshoot have their own switch; the shopper try-on has none (ADR 0084)', async () => {
    const off = { available: false, reason: 'DISABLED' };
    const up = { available: true, reason: null };
    const scope = { WORKER_SCOPE: 'media_stylist' };
    const rack = withLatest([], false, { ...scope, WORKER_STUDIO_RACK: 'true' });
    await expect(rack.aiStatus(new Date(), 'STUDIO_RACK')).resolves.toEqual(up);
    await expect(rack.aiStatus(new Date(), 'PHOTOSHOOT_SHOT')).resolves.toEqual(off);
    const shoot = withLatest([], false, { ...scope, WORKER_PHOTOSHOOT: 'true' });
    await expect(shoot.aiStatus(new Date(), 'PHOTOSHOOT_SHOT')).resolves.toEqual(up);
    await expect(shoot.aiStatus(new Date(), 'IDENTITY_PACK_CREATE')).resolves.toEqual(up);
    await expect(shoot.aiStatus(new Date(), 'STUDIO_RACK')).resolves.toEqual(off);
    for (const type of ['CONSUMER_TRYON', 'STUDIO_MODEL_CREATE', undefined]) {
      await expect(shoot.aiStatus(new Date(), type)).resolves.toEqual(off);
    }
  });

  it('the platform switch turns AI off', async () => {
    await expect(withLatest([], true).aiStatus()).resolves.toEqual({
      available: false,
      reason: 'DISABLED',
    });
  });
});

it('does not queue image generation on a text-only worker', async () => {
  const credits = new CreditsService(null as unknown as PrismaService, null as never);
  const reserve = vi.spyOn(credits, 'reserve');
  const jobs = new JobsService(
    null as unknown as PrismaService,
    settings(),
    credits,
    testEnv({ WORKER_SCOPE: 'media_stylist' }),
  );
  const { rows, tx } = jobTx();
  await expect(
    jobs.createAiJob(tx, 's1', { type: 'STUDIO_DRESS', input: VALID_INPUT }),
  ).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
  expect(reserve).not.toHaveBeenCalled();
  expect(rows).toHaveLength(0);
});
