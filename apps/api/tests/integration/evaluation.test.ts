// M1.13: seller NPS, client analytics events, the quality console (failures, evaluation cases,
// job detail with feedback) and the quality alerts of docs/06 §9.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { AdminJobDetail, QualityFailures } from '@stylist/contracts';
import { createPrismaClient, incompleteTraces, type PrismaClient } from '@stylist/db';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { OpsScheduler } from '../../src/modules/admin/ops.scheduler';
import { FeedbackService } from '../../src/modules/feedback';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let sup: { userId: string; token: string; cookie: string };
let support: { userId: string; token: string; cookie: string };
let phone = 9_730_000;
const http = () => request(t.app.getHttpServer());
const nextPhone = () => `+98912${(phone += 1)}`;
const as = (who: { token: string; cookie: string }) => ({
  authorization: `Bearer ${who.token}`,
  cookie: who.cookie,
});
const sessionId = 'sess_0123456789abcdef';

/** Console sessions live in Redis: open new ones after a flush. */
async function consoleUsers() {
  sup = await t.admin(nextPhone(), 'SUPER_ADMIN');
  support = await t.admin(nextPhone(), 'SUPPORT');
}

beforeAll(async () => {
  t = await startApp({ EVENTS_LIMIT_PER_IP: '4', EVENTS_WINDOW_SECONDS: '60' });
  db = createPrismaClient(inject('databaseUrl'));
});
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

async function shopWithOwner(slug: string) {
  const owner = await t.login(nextPhone());
  const shop = await db.shop.create({ data: { slug, name: slug, status: 'ACTIVE' } });
  await db.shopMember.create({ data: { shopId: shop.id, userId: owner.userId, role: 'OWNER' } });
  return { shop, owner };
}

async function jobWithTrace(
  shopId: string,
  o: {
    type?: 'STUDIO_DRESS' | 'CONSUMER_TRYON';
    status?: 'FAILED' | 'SUCCEEDED' | 'NEEDS_REVIEW';
    adapter?: string;
    verdict?: string;
    fallbackReason?: string | null;
    category?: string;
    promptVersion?: string;
    createdAt?: Date;
  } = {},
) {
  const job = await db.job.create({
    data: {
      shopId,
      type: o.type ?? 'STUDIO_DRESS',
      status: o.status ?? 'FAILED',
      input: { refs: [] },
      costCredits: 0,
      finishedAt: new Date(),
    },
  });
  await db.generationTrace.create({
    data: {
      shopId,
      jobId: job.id,
      attempt: 1,
      adapter: o.adapter ?? 'openrouter_images',
      providerModel: 'm',
      routerConfigVersion: 'r1',
      promptVersion: o.promptVersion ?? 'garment_on_model@v1',
      qcConfigVersion: 'q1',
      workerVersion: 'w1',
      inputHashes: [],
      structuredInput: { structured: { category: o.category ?? 'bottom.trousers' } },
      qcResults: [],
      finalVerdict: o.verdict ?? 'FAIL',
      fallbackReason: o.fallbackReason === undefined ? 'QC_HARD_FAIL' : o.fallbackReason,
      queueMs: 1,
      runMs: 1,
      ...(o.createdAt ? { createdAt: o.createdAt } : {}),
    },
  });
  return job;
}

describe('monthly seller NPS (task 5, Q157)', () => {
  it('asks once per Jalali month per member; the comment is stored without contact data', async () => {
    const { shop, owner } = await shopWithOwner('eval-nps-shop');
    const auth = { authorization: `Bearer ${owner.token}` };
    const path = `/v1/shops/${shop.id}/feedback/nps`;
    expect((await http().get(path).set(auth).expect(200)).body).toEqual({ due: true });
    await http()
      .post(path)
      .set(auth)
      .send({ score: 9, comment: 'عالی بود، با ۰۹۱۲۳۴۵۶۷۸۹ یا me@shop.ir تماس بگیرید' })
      .expect(200);
    const row = await db.feedback.findFirstOrThrow({ where: { shopId: shop.id, target: 'NPS' } });
    expect(row).toMatchObject({ actor: 'MERCHANT', rating: 9, meta: { userId: owner.userId } });
    expect(row.comment).not.toMatch(/[0-9۰-۹]{7,}|@/);
    expect((await http().get(path).set(auth).expect(200)).body).toEqual({ due: false });
    await http().post(path).set(auth).send({ score: 3 }).expect(409);
    await http().post(path).set(auth).send({ score: 11 }).expect(400);
  });

  it('"later" hides the card for another member without answering', async () => {
    const { shop } = await shopWithOwner('eval-nps-later');
    const viewer = await t.login(nextPhone());
    await db.shopMember.create({
      data: { shopId: shop.id, userId: viewer.userId, role: 'VIEWER' },
    });
    const auth = { authorization: `Bearer ${viewer.token}` };
    const path = `/v1/shops/${shop.id}/feedback/nps`;
    await http().post(`${path}/later`).set(auth).expect(200);
    expect((await http().get(path).set(auth).expect(200)).body).toEqual({ due: false });
    expect(await db.feedback.count({ where: { shopId: shop.id } })).toBe(0);
  });
});

describe('client analytics events (task 2)', () => {
  beforeEach(() => t.flushRedis());

  it('records allow-listed events of a visible shop, drops the rest', async () => {
    const { shop } = await shopWithOwner('eval-events-shop');
    await http()
      .post('/v1/public/events')
      .send({
        sessionId,
        events: [
          { name: 'storefront.product_view', shopSlug: shop.slug, props: { productId: 'p1' } },
          // Invalid props: dropped alone.
          { name: 'storefront.size_table_opened', shopSlug: shop.slug, props: { phone: '0912' } },
          // Unknown shop: ignored without an error.
          { name: 'storefront.shop_view', shopSlug: 'no-such-shop', props: {} },
        ],
      })
      .expect(204);
    const rows = await db.analyticsEvent.findMany({ where: { shopId: shop.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: 'storefront.product_view',
      sessionId,
      userId: null,
      props: { productId: 'p1' },
    });
    // A server-only name is refused by the schema.
    await http()
      .post('/v1/public/events')
      .send({ sessionId, events: [{ name: 'payment.succeeded', shopSlug: shop.slug, props: {} }] })
      .expect(400);
  });

  it('rate limits batches per IP', async () => {
    const send = () =>
      http()
        .post('/v1/public/events')
        .send({
          sessionId,
          events: [{ name: 'storefront.shop_view', shopSlug: 'eval-events-shop', props: {} }],
        });
    for (let i = 0; i < 4; i += 1) await send().expect(204);
    await send().expect(429);
  });
});

describe('quality console (task 7)', () => {
  it('lists failures with filters; studio jobs become eval cases, try-ons never', async () => {
    await consoleUsers();
    const { shop } = await shopWithOwner('eval-quality-shop');
    const studio = await jobWithTrace(shop.id, {
      adapter: 'quality-adapter',
      category: 'top.shirt',
    });
    const tryon = await jobWithTrace(shop.id, {
      type: 'CONSUMER_TRYON',
      adapter: 'quality-adapter',
    });
    await t.app.get(FeedbackService).record({
      actor: 'MERCHANT',
      target: 'STUDIO_RESULT',
      shopId: shop.id,
      jobId: studio.id,
      reasons: ['SHAPE_CHANGED'],
      comment: 'پاچه تنگ شد',
    });
    // A passing attempt without feedback is not a failure.
    await jobWithTrace(shop.id, {
      adapter: 'quality-adapter',
      verdict: 'PASS',
      fallbackReason: null,
      status: 'SUCCEEDED',
    });

    const page = (
      await http()
        .get('/v1/admin/quality/failures')
        .query({ adapter: 'quality-adapter' })
        .set(as(support))
        .expect(200)
    ).body as QualityFailures;
    expect(page.items.map((i) => i.jobId).sort()).toEqual([studio.id, tryon.id].sort());
    const studioRow = page.items.find((i) => i.jobId === studio.id);
    expect(studioRow).toMatchObject({
      category: 'top.shirt',
      feedbackReasons: ['SHAPE_CHANGED'],
      canAddToEval: true,
    });
    expect(page.items.find((i) => i.jobId === tryon.id)?.canAddToEval).toBe(false);
    expect(page.facets.adapters).toContain('quality-adapter');

    const byReason = (
      await http()
        .get('/v1/admin/quality/failures')
        .query({ adapter: 'quality-adapter', reason: 'SHAPE_CHANGED' })
        .set(as(support))
        .expect(200)
    ).body as QualityFailures;
    expect(byReason.items.map((i) => i.jobId)).toEqual([studio.id]);

    // SUPPORT reads only.
    await http()
      .post('/v1/admin/quality/eval-cases')
      .set(as(support))
      .send({ jobId: studio.id, tags: ['HARD_CASE'] })
      .expect(403);
    const added = (
      await http()
        .post('/v1/admin/quality/eval-cases')
        .set(as(sup))
        .send({ jobId: studio.id, tags: ['HARD_CASE', 'WIDE_LEG'] })
        .expect(200)
    ).body as { id: string; source: string };
    expect(added.source).toBe('FROM_FEEDBACK');
    const again = (
      await http()
        .post('/v1/admin/quality/eval-cases')
        .set(as(sup))
        .send({ jobId: studio.id, tags: [] })
        .expect(200)
    ).body as { id: string };
    expect(again.id).toBe(added.id);
    await http()
      .post('/v1/admin/quality/eval-cases')
      .set(as(sup))
      .send({ jobId: tryon.id, tags: [] })
      .expect(409);
    expect(
      await db.auditLog.count({ where: { action: 'EVAL_CASE_ADDED', targetId: studio.id } }),
    ).toBe(1);

    // From the list to everything about the job in one more click (acceptance: < 3 clicks).
    const detail = (await http().get(`/v1/admin/jobs/${studio.id}`).set(as(support)).expect(200))
      .body as AdminJobDetail;
    expect(detail.evalCaseId).toBe(added.id);
    expect(detail.feedback[0]).toMatchObject({
      reasons: ['SHAPE_CHANGED'],
      comment: 'پاچه تنگ شد',
    });
    expect(detail.traces[0]).toMatchObject({
      finalVerdict: 'FAIL',
      fallbackReason: 'QC_HARD_FAIL',
    });
    const tryonDetail = (
      await http().get(`/v1/admin/jobs/${tryon.id}`).set(as(support)).expect(200)
    ).body as AdminJobDetail;
    expect(tryonDetail).toMatchObject({ input: null, outputs: [], canAddToEval: false });
  });
});

describe('quality alerts (task 10, acceptance)', () => {
  it('an acceptance drop on synthetic data alerts the console once a day', async () => {
    await t.flushRedis();
    await consoleUsers();
    const { shop } = await shopWithOwner('eval-alert-shop');
    const now = new Date();
    const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
    // Seven days of 100% acceptance, then a day at 20%.
    for (let i = 0; i < 30; i += 1) {
      await jobWithTrace(shop.id, {
        adapter: 'alert-adapter',
        verdict: 'PASS',
        fallbackReason: null,
        createdAt: daysAgo(2 + (i % 6)),
      });
    }
    for (let i = 0; i < 25; i += 1) {
      await jobWithTrace(shop.id, {
        adapter: 'alert-adapter',
        verdict: i < 5 ? 'PASS' : 'FAIL',
        fallbackReason: null,
        createdAt: new Date(now.getTime() - (i + 1) * 60_000),
      });
    }
    const ops = t.app.get(OpsScheduler);
    const fired = await ops.alerts(now);
    expect(fired).toContainEqual(
      expect.objectContaining({ rule: 'ACCEPTANCE_DROP', key: 'alert-adapter' }),
    );
    const notes = await db.notification.findMany({
      where: { kind: 'ALERT_ACCEPTANCE_DROP', userId: { in: [sup.userId, support.userId] } },
    });
    expect(notes.map((n) => n.userId).sort()).toEqual([sup.userId, support.userId].sort());
    expect(notes[0]?.bodyFa).toContain('alert-adapter');
    const second = await ops.alerts(now);
    expect(second.find((a) => a.key === 'alert-adapter')).toBeUndefined();
  });
});

describe('trace completeness control query (acceptance)', () => {
  it('finds a delivered AI job without a trace and a trace without versions', async () => {
    const { shop } = await shopWithOwner('eval-trace-check');
    const complete = await jobWithTrace(shop.id, { status: 'SUCCEEDED', verdict: 'PASS' });
    const noTrace = await db.job.create({
      data: {
        shopId: shop.id,
        type: 'STUDIO_DRESS',
        status: 'SUCCEEDED',
        input: {},
        costCredits: 0,
        finishedAt: new Date(),
      },
    });
    const broken = await jobWithTrace(shop.id, { status: 'FAILED' });
    await db.generationTrace.updateMany({
      where: { jobId: broken.id },
      data: { qcConfigVersion: '' },
    });
    // A failed job without any attempt (input rejected) is not a gap.
    const rejected = await db.job.create({
      data: {
        shopId: shop.id,
        type: 'STUDIO_DRESS',
        status: 'FAILED',
        errorCode: 'INPUT_QUALITY_LOW',
        input: {},
        costCredits: 0,
        finishedAt: new Date(),
      },
    });
    const ids = new Set([complete.id, noTrace.id, broken.id, rejected.id]);
    const found = (await incompleteTraces(db, new Date(Date.now() - 7 * 86_400_000))).filter((r) =>
      ids.has(r.jobId),
    );
    expect(found.map((r) => [r.jobId, r.problem]).sort()).toEqual(
      [
        [noTrace.id, 'NO_TRACE'],
        [broken.id, 'TRACE_FIELDS_MISSING'],
      ].sort(),
    );
  });
});

describe('Grafana dashboards (task 8, Q162)', () => {
  it('every SQL panel runs as the read-only reporting role, which cannot read raw tables', async () => {
    const dir = path.resolve(__dirname, '../../../../infra/grafana/dashboards');
    const queries = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .flatMap((f) => {
        const d = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as {
          panels: { title: string; targets: { rawSql?: string }[] }[];
        };
        return d.panels.flatMap((p) =>
          p.targets.flatMap((tg) => (tg.rawSql ? [{ f, title: p.title, sql: tg.rawSql }] : [])),
        );
      });
    expect(queries.length).toBeGreaterThan(15);

    await db.$executeRawUnsafe(
      `DO $$ BEGIN
         IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grafana_it') THEN
           CREATE ROLE grafana_it LOGIN PASSWORD 'grafana-it-pass' IN ROLE stylist_grafana;
         END IF;
       END $$`,
    );
    const url = new URL(inject('databaseUrl'));
    url.username = 'grafana_it';
    url.password = 'grafana-it-pass';
    const client = new pg.Client({ connectionString: url.toString() });
    await client.connect();
    try {
      for (const q of queries) {
        const sql = q.sql
          .replace(/\$__timeGroupAlias\((\w+), 1d\)/g, "date_trunc('day', $1) AS time")
          .replace(/\$__timeGroupAlias\((\w+), 30d\)/g, "date_trunc('month', $1) AS time")
          .replace(/\$__timeFilter\((\w+)\)/g, "$1 >= now() - interval '30 days'");
        await expect(client.query(sql), `${q.f}: ${q.title}`).resolves.toBeDefined();
      }
      await expect(client.query('SELECT count(*) FROM public.users')).rejects.toThrow(
        /permission denied/,
      );
      await expect(client.query('SELECT count(*) FROM public.feedback')).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await client.end();
    }
  });
});
