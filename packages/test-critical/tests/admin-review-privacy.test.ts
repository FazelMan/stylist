// Critical test — rule 7, Q145 (M1.11): the console's human review never shows a shopper try-on
// or a shopper photo, cannot label one, and a re-run never repeats a try-on (Q144).
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let admin: { token: string; userId: string };
let cookie: string;
let shopId: string;
let tryonId: string;
let studioId: string;

async function call(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = {
    authorization: `Bearer ${admin.token}`,
    cookie,
    'idempotency-key': `k-${Math.random()}`,
  };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : {}) as Record<string, unknown> };
}

const answers = {
  colorOk: true,
  shapeOk: true,
  lengthOk: true,
  detailsOk: true,
  faceOk: true,
  publishable: true,
};

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  admin = await api.login('+989120009801');
  await api.setPlatformRole(admin.userId, 'SUPER_ADMIN');
  cookie = await api.adminLogin(admin.userId);
  shopId = (await db.shop.create({ data: { slug: `review-priv-${Date.now()}`, name: 'review' } }))
    .id;
  const output = (jobId: string) => ({
    outputs: [
      {
        key: `shops/${shopId}/jobs/${jobId}/out.webp`,
        width: 10,
        height: 10,
        bytes: 10,
        sha256: 'a'.repeat(64),
        contentType: 'image/webp',
      },
    ],
  });
  const tryon = await db.job.create({
    data: {
      shopId,
      type: 'CONSUMER_TRYON',
      status: 'SUCCEEDED',
      input: { shopperPhotoKey: 'shopper/secret.jpg' },
      costCredits: 4,
      finishedAt: new Date(),
    },
  });
  tryonId = tryon.id;
  await db.job.update({ where: { id: tryonId }, data: { qc: output(tryonId) } });
  const studio = await db.job.create({
    data: { shopId, type: 'STUDIO_DRESS', status: 'SUCCEEDED', input: {}, costCredits: 7 },
  });
  studioId = studio.id;
  await db.job.update({ where: { id: studioId }, data: { qc: output(studioId) } });
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('console review privacy (rule 7, Q145)', () => {
  it('the review queue never contains a shopper try-on', async () => {
    const seen = new Set<string>();
    // Label everything the queue offers until it is empty: the try-on must never come up.
    for (let round = 0; round < 50; round += 1) {
      const res = await call('GET', '/v1/admin/review/queue');
      expect(res.status).toBe(200);
      const items = res.body.items as { jobId: string; type: string; outputs: string[] }[];
      if (items.length === 0) break;
      for (const item of items) {
        expect(item.type).not.toBe('CONSUMER_TRYON');
        expect(item.jobId).not.toBe(tryonId);
        expect(item.outputs.join(' ')).not.toContain('shopper');
        seen.add(item.jobId);
        await call('POST', `/v1/admin/review/${item.jobId}`, { answers });
      }
    }
    expect(seen.has(studioId)).toBe(true);
    expect(seen.has(tryonId)).toBe(false);
    // Each private output shown to the admin is audited (Q145); never for the try-on.
    const views = await db.auditLog.findMany({
      where: { action: 'ADMIN_PRIVATE_MEDIA_VIEWED', actorUserId: admin.userId },
      select: { targetId: true, shopId: true },
    });
    expect(views).toContainEqual({ targetId: studioId, shopId });
    expect(views.map((v) => v.targetId)).not.toContain(tryonId);
  });

  it('a shopper try-on cannot be labeled', async () => {
    const res = await call('POST', `/v1/admin/review/${tryonId}`, { answers });
    expect(res.status).toBe(404);
    expect(await db.evalLabel.count({ where: { jobId: tryonId } })).toBe(0);
  });

  it('a try-on never becomes an evaluation case (Q158)', async () => {
    const res = await call('POST', '/v1/admin/quality/eval-cases', { jobId: tryonId, tags: [] });
    expect(res.status).toBe(409);
    expect(await db.evalCase.count({ where: { jobId: tryonId } })).toBe(0);
    const failures = await call('GET', '/v1/admin/quality/failures');
    const rows = (failures.body.items ?? []) as { jobId: string; canAddToEval: boolean }[];
    for (const r of rows.filter((x) => x.jobId === tryonId)) expect(r.canAddToEval).toBe(false);
  });

  it('a try-on detail hides its input and cannot be re-run', async () => {
    const detail = await call('GET', `/v1/admin/jobs/${tryonId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.input).toBeNull();
    expect(detail.body.canRerun).toBe(false);
    // No signed output of a try-on in the console either (M1.13 job detail).
    expect(detail.body.outputs).toEqual([]);
    expect(JSON.stringify(detail.body)).not.toContain('shopper/secret.jpg');
    expect(JSON.stringify(detail.body)).not.toContain(`jobs/${tryonId}/out.webp`);
    const rerun = await call('POST', `/v1/admin/jobs/${tryonId}/rerun`);
    expect(rerun.status).toBe(409);
  });

  it('a studio re-run is a new job at no cost to the shop (Q144)', async () => {
    const before = await db.creditLedger.count({ where: { account: { shopId } } });
    const res = await call('POST', `/v1/admin/jobs/${studioId}/rerun`);
    expect(res.status).toBe(200);
    const job = await db.job.findUniqueOrThrow({ where: { id: res.body.jobId as string } });
    expect(job).toMatchObject({ shopId, type: 'STUDIO_DRESS', costCredits: 0, status: 'QUEUED' });
    expect(job.createdByUserId).toBe(admin.userId);
    expect(job.idempotencyKey).toBe(`rerun:${studioId}:1`);
    expect(await db.creditLedger.count({ where: { account: { shopId } } })).toBe(before);
    const detail = await call('GET', `/v1/admin/jobs/${job.id}`);
    expect(detail.body.rerunOf).toBe(studioId);
  });

  it('a repeated Idempotency-Key re-runs once', async () => {
    const send = () =>
      fetch(`${api.baseUrl}/v1/admin/jobs/${studioId}/rerun`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${admin.token}`,
          cookie,
          'idempotency-key': 'rerun-once-1',
        },
      }).then(async (r) => ({ status: r.status, body: (await r.json()) as { jobId: string } }));
    const first = await send();
    const second = await send();
    expect(first.status).toBe(200);
    expect(second.body.jobId).toBe(first.body.jobId);
  });
});
