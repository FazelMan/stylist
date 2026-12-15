// ADR 0061: the stylist expert. The API never calls a provider: it queues a STYLIST_PARSE job in
// the platform's tenant and waits for its answer. A fake worker (this file) answers like the
// Python handler would; no internet. The rules answer alone when the expert is off, late or
// failed; a request for a child is not dressed; «درست فهمیدیم؟» is recorded with coded reasons.
import {
  PLATFORM_SHOP_ID,
  type StylistExpertAnswer,
  type StylistResponse,
} from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { SettingsService } from '../../src/infra/settings.service';
import { SearchIndexer } from '../../src/modules/search';
import { StylistExpertService } from '../../src/modules/stylist';
import { type TestApp, startApp } from './app';

let oldPrices: Record<string, number> = {};
let t: TestApp;
let db: PrismaClient;
const http = () => request(t.app.getHttpServer());
let worker: { stop: boolean; answers: Map<string, StylistExpertAnswer | 'FAIL'>; seen: string[] };

const answer = (over: Partial<StylistExpertAnswer> = {}): StylistExpertAnswer => ({
  gender: 'MALE',
  forChild: false,
  occasion: 'PARTY',
  pieces: [{ category: 'top.shirt', word: 'شومیز', also: ['پیراهن'], color: 'مشکی' }],
  colors: [],
  avoidColors: [],
  modest: false,
  owned: [],
  vibe: 'شیک و مجلسی',
  ...over,
});

async function expert(on: boolean, waitMs = 4_000) {
  const value = { enabled: on, waitMs, cacheHours: 1 };
  await db.setting.upsert({
    where: { key: 'stylist.expert' },
    create: { key: 'stylist.expert', value },
    update: { value },
  });
  t.app.get(SettingsService).invalidate();
}

/** Claims queued STYLIST_PARSE jobs and finishes them as the Python handler would. */
function startWorker(): void {
  worker = { stop: false, answers: new Map(), seen: [] };
  const loop = async () => {
    while (!worker.stop) {
      const job = await db.job.findFirst({
        where: { shopId: PLATFORM_SHOP_ID, type: 'STYLIST_PARSE', status: 'QUEUED' },
        orderBy: { createdAt: 'asc' },
      });
      if (job) {
        const text = (job.input as { text: string }).text;
        worker.seen.push(text);
        const a = worker.answers.get(text);
        await db.job.update({
          where: { id: job.id },
          data:
            a === undefined
              ? { status: 'RUNNING' } // no answer scripted: claimed and never finished (slow)
              : a === 'FAIL'
                ? { status: 'FAILED', errorCode: 'PROVIDER_ERROR', finishedAt: new Date() }
                : { status: 'SUCCEEDED', qc: { stylist: a }, finishedAt: new Date() },
        });
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  void loop();
}

const ask = async (text: string): Promise<StylistResponse> =>
  (await http().post('/v1/public/stylist').send({ text }).expect(200)).body as StylistResponse;

beforeAll(async () => {
  t = await startApp({
    STYLIST_AI_CREDITS: '0',
    OPENSEARCH_URL: inject('opensearchUrl'),
    OPENSEARCH_INDEX_PREFIX: 'itest-stylist-expert',
  });
  db = createPrismaClient(inject('databaseUrl'));
  const settings = t.app.get(SettingsService);
  oldPrices = ((await settings.raw('credits.costs')) as Record<string, number> | undefined) ?? {};
  await settings.set('credits.costs', { ...oldPrices, STYLIST_PARSE: 0 });
  await t.app.get(SearchIndexer).ensureIndex();
  const config = { shippingRial: '600000', lambda: 0.15, retrieve: 30, perMinutePerIp: 120 };
  await db.setting.upsert({
    where: { key: 'stylist.config' },
    create: { key: 'stylist.config', value: config },
    update: { value: config },
  });
}, 120_000);

afterEach(() => {
  if (typeof worker !== 'undefined') worker.stop = true;
});

afterAll(async () => {
  await expert(false);
  await t.app.get(SettingsService).set('credits.costs', oldPrices);
  await db.$disconnect();
  await t.app.close();
});

describe('ADR 0061 stylist expert', () => {
  it('the platform tenant exists, is never public and holds the expert jobs', async () => {
    const shop = await db.shop.findUnique({ where: { id: PLATFORM_SHOP_ID } });
    expect(shop?.status).toBe('DRAFT');
    await http()
      .get(`/v1/public/shops/${shop?.slug ?? ''}`)
      .expect(404);
  });

  it('the owner’s switch keeps the other values and is audited', async () => {
    await expert(false, 5_000);
    const admin = await t.login('+989385999001');
    await t.app.get(StylistExpertService).setEnabled(true, admin.userId, 'روشن کردن متخصص');
    const row = await db.setting.findUnique({ where: { key: 'stylist.expert' } });
    expect(row?.value).toEqual({ enabled: true, waitMs: 5_000, cacheHours: 1 });
    const audit = await db.auditLog.findFirst({
      where: { targetId: 'stylist.expert', actorUserId: admin.userId },
    });
    expect(audit?.action).toBe('SETTINGS_CHANGED');
    await expert(false);
  });

  it('off (the default): the rules answer and no job is queued', async () => {
    await expert(false);
    startWorker();
    const before = await db.job.count({ where: { type: 'STYLIST_PARSE' } });
    const res = await ask('یه چیز باحال برای دورهمی میخوام');
    expect(res.expert).toBeNull();
    expect(await db.job.count({ where: { type: 'STYLIST_PARSE' } })).toBe(before);
  });

  it('on: any wording is read by the expert and merged; numbers stay the rules’', async () => {
    await expert(true);
    startWorker();
    const text = 'یه تیپ خفن برای دورهمی دوستانه، شومیز مشکی، تا ۳ میلیون';
    worker.answers.set(text, answer());
    const res = await ask(text);
    expect(res.expert?.vibe).toBe('شیک و مجلسی');
    expect(res.need.items).toContain('top.shirt');
    expect(res.need.styles['top.shirt']).toBe('شومیز');
    expect(res.need.also['top.shirt']).toEqual(['پیراهن']);
    expect(res.need.pieceColors['top.shirt']).toBe('مشکی');
    expect(res.need.gender).toBe('MALE');
    expect(res.need.budgetRial).toBe('30000000'); // the rules read the number
    const job = await db.job.findUnique({ where: { id: res.expert?.jobId ?? '' } });
    expect(job).toMatchObject({ shopId: PLATFORM_SHOP_ID, costCredits: 0, priority: 10 });
    // The same words again: from the cache, no new job.
    const n = await db.job.count({ where: { type: 'STYLIST_PARSE' } });
    const again = await ask(text);
    expect(again.expert?.jobId).toBe(res.expert?.jobId);
    expect(await db.job.count({ where: { type: 'STYLIST_PARSE' } })).toBe(n);
  });

  it('phone numbers never leave the API', async () => {
    await expert(true);
    startWorker();
    await ask('یه هودی مردونه میخوام شمارم ۰۹۱۲۳۴۵۶۷۸۹ هست');
    expect(worker.seen.at(-1)).not.toMatch(/[0-9۰-۹]{7,}/);
  });

  it('a request for a child is not dressed (adults only)', async () => {
    await expert(true);
    startWorker();
    // A wording the rules do not read as a child; the expert does.
    const text = 'یه ست برای دختر کوچولوم میخوام';
    worker.answers.set(text, answer({ forChild: true, pieces: [] }));
    const res = await ask(text);
    expect(res.empty).toBe('FOR_CHILD');
    expect(res.outfits).toHaveLength(0);
  });

  // Owner, 1405/09/24: the expert out of its daily free requests, a child's clothes got women's
  // outfits. The rules say FOR_CHILD alone, and no expert request is spent on it.
  it('a request for a child is not dressed even without the expert', async () => {
    await expert(false);
    expect((await ask('برای پسر ۵ ساله‌ام لباس میخوام')).empty).toBe('FOR_CHILD');
    await expert(true);
    startWorker();
    const jobs = await db.job.count({ where: { type: 'STYLIST_PARSE' } });
    const res = await ask('یه تیشرت بچگونه میخوام');
    expect(res.empty).toBe('FOR_CHILD');
    expect(res.outfits).toHaveLength(0);
    expect(await db.job.count({ where: { type: 'STYLIST_PARSE' } })).toBe(jobs);
  });

  it('a failed or late expert never breaks the page; a late job is dropped from the queue', async () => {
    await expert(true, 800);
    startWorker();
    worker.answers.set('یه کت شیک میخوام', 'FAIL');
    expect((await ask('یه کت شیک میخوام')).expert).toBeNull();
    worker.stop = true; // nobody takes the job
    const started = Date.now();
    const res = await ask('یه دامن پلیسه میخوام');
    expect(res.expert).toBeNull();
    expect(Date.now() - started).toBeLessThan(5_000);
    const late = await db.job.findFirst({
      where: { type: 'STYLIST_PARSE' },
      orderBy: { createdAt: 'desc' },
    });
    expect(late).toMatchObject({ status: 'FAILED', errorCode: 'STYLIST_EXPERT_LATE' });
  });

  it('«درست فهمیدیم؟»: coded reasons tied to the expert job; an unknown job is refused', async () => {
    await expert(true);
    startWorker();
    const text = 'یه شومیز برای مهمونی';
    worker.answers.set(text, answer());
    const res = await ask(text);
    const jobId = res.expert?.jobId ?? '';
    await http()
      .post('/v1/public/stylist/feedback')
      .send({ expertJobId: jobId, helpful: false, reasons: ['PIECE_WRONG', 'COLOR_WRONG'] })
      .expect(200);
    const fb = await db.feedback.findFirst({ where: { jobId }, orderBy: { createdAt: 'desc' } });
    expect(fb).toMatchObject({
      target: 'STYLIST',
      shopId: PLATFORM_SHOP_ID,
      reasons: ['PIECE_WRONG', 'COLOR_WRONG'],
    });
    await http()
      .post('/v1/public/stylist/feedback')
      .send({ expertJobId: 'no-such-job', helpful: true })
      .expect(400);
    await http()
      .post('/v1/public/stylist/feedback')
      .send({ expertJobId: null, helpful: true, reasons: ['OTHER'] })
      .expect(200);
  });
});
