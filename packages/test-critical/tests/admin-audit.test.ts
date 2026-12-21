// Critical test — M1.11 acceptance 1, docs/07 §6: every changing console route (read from the
// running API) records its action in AuditLog exactly once, with the acting admin as actorUserId.
// A new changing route fails this test until it is listed below with a request that runs it.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let sup: { token: string; userId: string };
let cookie: string;

interface Res {
  status: number;
  body: Record<string, unknown>;
}

async function call(
  method: string,
  path: string,
  body?: unknown,
  withSession = true,
): Promise<Res> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${sup.token}`,
    'idempotency-key': `audit-${Math.random()}`,
  };
  if (withSession) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : {}) as Record<string, unknown> };
}

interface Case {
  /** The audit action this route records. */
  action: string;
  /** Builds the request (may create its own fixtures) and returns the path to call and body. */
  setup: () => Promise<{ path: string; body?: unknown; withSession?: boolean; cookie?: string }>;
  /** For background work: waits until it is done. */
  after?: (res: Res) => Promise<void>;
}

let n = 0;
const phone = () => `+98912000${String(9700 + (n += 1)).padStart(4, '0')}`;

/** A host that never resolves (RFC 2606), unique across runs on a reused database. */
const radarHost = () => `radar-audit-${String((n += 1))}-${Date.now().toString(36)}.invalid`;

/** A radar shop written straight to the table (on an unresolvable .invalid name). */
async function radarSource(): Promise<string> {
  const host = radarHost();
  const s = await db.radarSource.create({
    data: {
      name: `رادار ${n}`,
      domain: host,
      baseUrl: `https://${host}`,
      method: 'SITEMAP_JSONLD',
    },
  });
  return s.id;
}
const uniqueKey = () => `${String((n += 1))}-${Date.now().toString(36)}-0123456789`;
/** An AI account row written straight to the table (ADR 0075). */
async function aiAccount(enabled = true): Promise<string> {
  const key = uniqueKey();
  const row = await db.aiAccount.create({
    data: {
      provider: 'apinex',
      name: `audit ${key}`,
      priority: 1000 + n,
      enabled,
      fingerprint: key.slice(0, 24),
      maskedKey: '****',
    },
  });
  return row.id;
}
/** A live egress proxy row written straight to the table (ADR 0075). */
async function egressProxy(): Promise<string> {
  const row = await db.egressProxy.create({
    data: { name: `audit ${uniqueKey()}`, type: 'socks', host: 'proxy.example.com', port: 1080 },
  });
  return row.id;
}
async function dnsSet(): Promise<string> {
  const row = await db.egressDnsSet.create({
    data: { name: `dns ${String((n += 1))}`, servers: ['9.9.9.9'] },
  });
  return row.id;
}
async function shop(): Promise<string> {
  n += 1;
  return (await db.shop.create({ data: { slug: `audit-shop-${n}`, name: `audit ${n}` } })).id;
}
async function grant(shopId: string): Promise<string> {
  const res = await call('POST', '/v1/admin/credits/grants', {
    shopId,
    direction: 'GRANT',
    amount: 5,
    reasonCode: 'TEST',
    reasonText: 'audit fixture',
  });
  return res.body.grantId as string;
}
async function batch(status: 'DRAFT' | 'PREVIEWED' | 'DONE'): Promise<string> {
  const shopId = await shop();
  const res = await call('POST', '/v1/admin/credits/batches', {
    name: 'audit batch',
    recipients: [{ owner: { shopId }, amount: 2 }],
    reasonCode: 'TEST',
    reasonText: 'audit fixture',
  });
  const id = res.body.id as string;
  if (status === 'DRAFT') return id;
  await call('POST', `/v1/admin/credits/batches/${id}/preview`);
  if (status === 'PREVIEWED') return id;
  await call('POST', `/v1/admin/credits/batches/${id}/execute`);
  await waitBatch(id);
  return id;
}
/** A finished studio job of a new shop (written directly: no worker in this test). */
async function finishedJob(): Promise<string> {
  const shopId = await shop();
  const job = await db.job.create({
    data: {
      shopId,
      type: 'STUDIO_DRESS',
      status: 'SUCCEEDED',
      input: { audit: true },
      costCredits: 7,
      finishedAt: new Date(),
    },
  });
  return job.id;
}
async function waitBatch(id: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    const b = await call('GET', `/v1/admin/credits/batches/${id}`);
    if (b.body.status !== 'RUNNING') return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('batch did not finish');
}

const CASES: Record<string, Case> = {
  // ADR 0075 AI accounts. Probes never reach a provider in tests (the fetcher answers offline),
  // so an added key is saved with health «error»; keys go to the in-memory secret store.
  'POST /v1/admin/ai-accounts': {
    action: 'AI_ACCOUNT_CHANGED',
    setup: () =>
      Promise.resolve({
        path: '/v1/admin/ai-accounts',
        body: { provider: 'apinex', name: 'audit', key: `sk-audit-${uniqueKey()}` },
      }),
  },
  'PATCH /v1/admin/ai-accounts/:id': {
    action: 'AI_ACCOUNT_CHANGED',
    setup: async () => ({
      path: `/v1/admin/ai-accounts/${await aiAccount()}`,
      body: { name: 'audit renamed' },
    }),
  },
  'PUT /v1/admin/ai-accounts/:id/key': {
    action: 'AI_ACCOUNT_CHANGED',
    setup: async () => ({
      path: `/v1/admin/ai-accounts/${await aiAccount()}/key`,
      body: { key: `sk-audit-${uniqueKey()}` },
    }),
  },
  'POST /v1/admin/ai-accounts/:id/check': {
    action: 'AI_ACCOUNT_CHANGED',
    setup: async () => ({ path: `/v1/admin/ai-accounts/${await aiAccount()}/check`, body: {} }),
  },
  'POST /v1/admin/ai-accounts/check-all': {
    action: 'AI_ACCOUNT_CHANGED',
    setup: () => Promise.resolve({ path: '/v1/admin/ai-accounts/check-all', body: {} }),
  },
  'DELETE /v1/admin/ai-accounts/:id': {
    action: 'AI_ACCOUNT_CHANGED',
    // A disabled account: removing it never leaves the provider without an active one.
    setup: async () => ({ path: `/v1/admin/ai-accounts/${await aiAccount(false)}` }),
  },
  'POST /v1/admin/ai-accounts/order': {
    action: 'AI_ACCOUNT_CHANGED',
    setup: async () => {
      await aiAccount();
      const rows = await db.aiAccount.findMany({
        where: { provider: 'apinex' },
        orderBy: { priority: 'desc' },
        select: { id: true },
      });
      return {
        path: '/v1/admin/ai-accounts/order',
        body: { provider: 'apinex', ids: rows.map((r) => r.id) },
      };
    },
  },
  'PUT /v1/admin/ai-providers/:provider/policy': {
    action: 'AI_ACCOUNT_CHANGED',
    setup: () =>
      Promise.resolve({
        path: '/v1/admin/ai-providers/apinex/policy',
        body: { strategy: 'PRIORITY', lowBalanceMicroUsd: 2_000_000 },
      }),
  },
  // ADR 0075 egress proxies. Made-up links on documentation hosts; nothing is dialled here.
  'POST /v1/admin/egress/proxies': {
    action: 'EGRESS_CHANGED',
    setup: () =>
      Promise.resolve({
        path: '/v1/admin/egress/proxies',
        body: { name: `audit ${uniqueKey()}`, link: 'socks5://u:p@proxy.example.com:1080' },
      }),
  },
  'PATCH /v1/admin/egress/proxies/:id': {
    action: 'EGRESS_CHANGED',
    setup: async () => ({
      path: `/v1/admin/egress/proxies/${await egressProxy()}`,
      body: { autoEnabled: false },
    }),
  },
  'DELETE /v1/admin/egress/proxies/:id': {
    action: 'EGRESS_CHANGED',
    setup: async () => ({ path: `/v1/admin/egress/proxies/${await egressProxy()}` }),
  },
  'PUT /v1/admin/egress/mode': {
    action: 'EGRESS_CHANGED',
    setup: () => Promise.resolve({ path: '/v1/admin/egress/mode', body: { mode: 'AUTO' } }),
  },
  'POST /v1/admin/egress/check': {
    action: 'EGRESS_CHANGED',
    setup: () => Promise.resolve({ path: '/v1/admin/egress/check', body: {} }),
  },
  'POST /v1/admin/egress/dns': {
    action: 'EGRESS_CHANGED',
    setup: () =>
      Promise.resolve({
        path: '/v1/admin/egress/dns',
        body: { name: `dns ${String((n += 1))}`, servers: ['1.1.1.1'] },
      }),
  },
  'PUT /v1/admin/egress/dns/:id/active': {
    action: 'EGRESS_CHANGED',
    setup: async () => ({
      path: `/v1/admin/egress/dns/${await dnsSet()}/active`,
      body: { active: false },
    }),
  },
  'DELETE /v1/admin/egress/dns/:id': {
    action: 'EGRESS_CHANGED',
    setup: async () => ({ path: `/v1/admin/egress/dns/${await dnsSet()}` }),
  },
  'POST /v1/admin/auth/login': {
    action: 'ADMIN_LOGIN',
    setup: async () => ({
      path: '/v1/admin/auth/login',
      body: { code: await api.totpCode(sup.userId) },
      withSession: false,
    }),
  },
  'POST /v1/admin/auth/logout': {
    action: 'ADMIN_LOGOUT',
    // Logs out a second session, so the test's own session stays open.
    setup: async () => {
      const other = cookie;
      cookie = await api.adminLogin(sup.userId);
      const second = cookie;
      cookie = other;
      return { path: '/v1/admin/auth/logout', body: {}, cookie: second };
    },
  },
  'POST /v1/admin/auth/step-up': {
    action: 'ADMIN_STEP_UP',
    setup: async () => ({
      path: '/v1/admin/auth/step-up',
      body: { code: await api.totpCode(sup.userId) },
    }),
  },
  'POST /v1/admin/credits/grants': {
    action: 'CREDITS_ADMIN_GRANT',
    setup: async () => ({
      path: '/v1/admin/credits/grants',
      body: {
        shopId: await shop(),
        direction: 'GRANT',
        amount: 3,
        reasonCode: 'TEST',
        reasonText: 'audit',
      },
    }),
  },
  'POST /v1/admin/credits/grants/:grantId/reverse': {
    action: 'CREDITS_GRANT_REVERSED',
    setup: async () => ({
      path: `/v1/admin/credits/grants/${await grant(await shop())}/reverse`,
      body: { reasonText: 'audit' },
    }),
  },
  'POST /v1/admin/credits/accounts/:accountId/freeze': {
    action: 'CREDITS_FROZEN',
    setup: async () => ({
      path: `/v1/admin/credits/accounts/${await api.credits.accountFor({ shopId: await shop() })}/freeze`,
      body: { reason: 'audit freeze' },
    }),
  },
  'POST /v1/admin/credits/accounts/:accountId/unfreeze': {
    action: 'CREDITS_UNFROZEN',
    setup: async () => ({
      path: `/v1/admin/credits/accounts/${await api.credits.accountFor({ shopId: await shop() })}/unfreeze`,
      body: {},
    }),
  },
  'POST /v1/admin/credits/batches': {
    action: 'CREDITS_BATCH_CREATED',
    setup: async () => ({
      path: '/v1/admin/credits/batches',
      body: {
        name: 'audit',
        recipients: [{ owner: { shopId: await shop() }, amount: 1 }],
        reasonCode: 'TEST',
        reasonText: 'audit',
      },
    }),
  },
  'POST /v1/admin/credits/batches/:batchId/preview': {
    action: 'CREDITS_BATCH_PREVIEWED',
    setup: async () => ({
      path: `/v1/admin/credits/batches/${await batch('DRAFT')}/preview`,
      body: {},
    }),
  },
  'POST /v1/admin/credits/batches/:batchId/execute': {
    action: 'CREDITS_BATCH_EXECUTED',
    setup: async () => ({
      path: `/v1/admin/credits/batches/${await batch('PREVIEWED')}/execute`,
      body: {},
    }),
    after: async (res) => waitBatch(res.body.id as string),
  },
  'POST /v1/admin/credits/batches/:batchId/reverse': {
    action: 'CREDITS_BATCH_REVERSED',
    setup: async () => ({
      path: `/v1/admin/credits/batches/${await batch('DONE')}/reverse`,
      body: { reasonText: 'audit' },
    }),
  },
  'PUT /v1/admin/credits/pricing': {
    action: 'CREDITS_PRICING_CHANGED',
    setup: async () => {
      const current = (await call('GET', '/v1/admin/credits/pricing')).body;
      return {
        path: '/v1/admin/credits/pricing',
        body: { ...current, lowBalanceAt: ((current.lowBalanceAt as number) % 50) + 21 },
      };
    },
  },
  // M2.9 (ADR 0028): the referral price model; the model stays OFF here, only the window moves.
  'PUT /v1/admin/referral-pricing': {
    action: 'REFERRAL_PRICING_CHANGED',
    setup: async () => {
      const current = (await call('GET', '/v1/admin/referral-pricing')).body;
      return {
        path: '/v1/admin/referral-pricing',
        body: { ...current, windowHours: ((current.windowHours as number) % 100) + 2 },
      };
    },
  },
  'PUT /v1/admin/credits/auto-grants/:ruleId': {
    action: 'CREDITS_AUTO_GRANT_CHANGED',
    setup: async () => {
      await db.autoGrantRule.upsert({
        where: { id: 'auto-user-created' },
        create: {
          id: 'auto-user-created',
          trigger: 'USER_CREATED',
          ownerType: 'USER',
          amount: 0,
          active: false,
          updatedBy: 'test',
        },
        update: {},
      });
      return {
        path: '/v1/admin/credits/auto-grants/auto-user-created',
        body: { amount: 0, expiresInDays: 7, active: false },
      };
    },
  },
  'POST /v1/admin/shops/:shopId/suspend': {
    action: 'SHOP_SUSPENDED',
    setup: async () => ({
      path: `/v1/admin/shops/${await shop()}/suspend`,
      body: { reason: 'audit' },
    }),
  },
  // ADR 0081: sign in as a user or a shop's owner (read-only); the start is the audited change.
  'POST /v1/admin/shops/:shopId/impersonate': {
    action: 'IMPERSONATION_STARTED',
    setup: async () => {
      const id = await shop();
      const owner = await api.login(phone());
      await db.shopMember.create({ data: { shopId: id, userId: owner.userId, role: 'OWNER' } });
      return { path: `/v1/admin/shops/${id}/impersonate`, body: { reason: 'audit impersonation' } };
    },
  },
  'POST /v1/admin/users/:userId/impersonate': {
    action: 'IMPERSONATION_STARTED',
    setup: async () => {
      const user = await api.login(phone());
      return {
        path: `/v1/admin/users/${user.userId}/impersonate`,
        body: { reason: 'audit impersonation' },
      };
    },
  },
  'POST /v1/admin/shops/:shopId/unsuspend': {
    action: 'SHOP_UNSUSPENDED',
    setup: async () => {
      const id = await shop();
      await call('POST', `/v1/admin/shops/${id}/suspend`, { reason: 'audit' });
      return { path: `/v1/admin/shops/${id}/unsuspend`, body: { reason: 'audit' } };
    },
  },
  'PUT /v1/admin/shops/:shopId/white-label': {
    action: 'SHOP_WHITE_LABEL_CHANGED',
    setup: async () => ({
      path: `/v1/admin/shops/${await shop()}/white-label`,
      body: {
        whiteLabel: true,
        termsUrl: 'https://brand.example.ir/terms',
        privacyUrl: 'https://brand.example.ir/privacy',
        slaTier: 'STANDARD',
        reason: 'audit',
      },
    }),
  },
  'POST /v1/admin/jobs/:jobId/rerun': {
    action: 'JOB_RERUN',
    setup: async () => ({ path: `/v1/admin/jobs/${await finishedJob()}/rerun`, body: {} }),
  },
  'POST /v1/admin/quality/eval-cases': {
    action: 'EVAL_CASE_ADDED',
    setup: async () => ({
      path: '/v1/admin/quality/eval-cases',
      body: { jobId: await finishedJob(), tags: ['AUDIT'] },
    }),
  },
  'POST /v1/admin/review/:jobId': {
    action: 'EVAL_LABELED',
    setup: async () => ({
      path: `/v1/admin/review/${await finishedJob()}`,
      body: {
        answers: {
          colorOk: true,
          shapeOk: true,
          lengthOk: true,
          detailsOk: false,
          faceOk: true,
          publishable: false,
        },
      },
    }),
  },
  'POST /v1/admin/reports/:reportId/resolve': {
    action: 'REPORT_RESOLVED',
    setup: async () => {
      const shopId = await shop();
      const report = await db.abuseReport.create({
        data: { targetType: 'SHOP', targetId: shopId, shopId, reason: 'OTHER' },
      });
      return {
        path: `/v1/admin/reports/${report.id}/resolve`,
        body: { action: 'DISMISS', note: 'audit dismiss' },
      };
    },
  },
  'PUT /v1/admin/settings/plans': {
    action: 'PLAN_CHANGED',
    setup: async () => {
      await db.plan.upsert({
        where: { code: 'AUDIT_PLAN' },
        create: {
          code: 'AUDIT_PLAN',
          nameFa: 'پلن آزمون',
          priceRialMonthly: 0n,
          monthlyCredits: 0,
          features: {},
          active: false,
        },
        update: {},
      });
      const current = (await call('GET', '/v1/admin/settings')).body as { plans: unknown[] };
      return { path: '/v1/admin/settings/plans', body: { plans: current.plans } };
    },
  },
  'PUT /v1/admin/settings/features': {
    action: 'SETTINGS_CHANGED',
    setup: () =>
      Promise.resolve({
        path: '/v1/admin/settings/features',
        // publicSearch stays on: search-public-only runs in parallel on the same database.
        body: {
          tryon: true,
          photoshoot: true,
          woo: true,
          storefrontReports: true,
          publicSearch: true,
        },
      }),
  },
  'PUT /v1/admin/features': {
    action: 'SETTINGS_CHANGED',
    setup: async () => {
      // A shop switch only (ADR 0074): the global values other files rely on stay as they are.
      const shop = await db.shop.create({
        data: { slug: `audit-feature-${String((n += 1))}`, name: 'audit feature' },
      });
      return {
        path: '/v1/admin/features',
        body: { feature: 'studio.dress', target: { kind: 'SHOP', id: shop.id }, enabled: true },
      };
    },
  },
  'PUT /v1/admin/settings/providers': {
    action: 'SETTINGS_CHANGED',
    setup: () => Promise.resolve({ path: '/v1/admin/settings/providers', body: {} }),
  },
  // ADR 0080: the platform's price history (credit value, dollar rate, model prices).
  'POST /v1/admin/pricing/credit': {
    action: 'COST_PRICING_CHANGED',
    setup: () =>
      Promise.resolve({ path: '/v1/admin/pricing/credit', body: { rialPerCredit: '25000' } }),
  },
  'POST /v1/admin/pricing/usd-rate': {
    action: 'COST_PRICING_CHANGED',
    setup: () =>
      Promise.resolve({ path: '/v1/admin/pricing/usd-rate', body: { rialPerUsd: '2908000' } }),
  },
  'POST /v1/admin/pricing/model': {
    action: 'COST_PRICING_CHANGED',
    setup: () =>
      Promise.resolve({
        path: '/v1/admin/pricing/model',
        body: { adapter: 'apinex', providerModel: 'audit-test-model', usdPerImage: '0.03' },
      }),
  },
  'PUT /v1/admin/search/synonyms': {
    action: 'SEARCH_SYNONYMS_CHANGED',
    setup: () =>
      Promise.resolve({ path: '/v1/admin/search/synonyms', body: { extra: ['شومیز, بلوز'] } }),
  },
  'POST /v1/admin/search/clusters/scan': {
    action: 'SEARCH_CLUSTERS_SCANNED',
    setup: () => Promise.resolve({ path: '/v1/admin/search/clusters/scan', body: {} }),
  },
  'POST /v1/admin/search/reindex': {
    action: 'SEARCH_REINDEXED',
    setup: () => Promise.resolve({ path: '/v1/admin/search/reindex', body: {} }),
  },
  'POST /v1/admin/search/clusters/candidates/:id/decision': {
    action: 'SEARCH_CLUSTER_DECIDED',
    setup: async () => {
      n += 1;
      const c = await db.productClusterCandidate.create({
        data: {
          productAId: `audit-a-${n}`,
          productBId: `audit-b-${n}`,
          hamming: 1,
          titleSimilarity: 0.9,
        },
      });
      return {
        path: `/v1/admin/search/clusters/candidates/${c.id}/decision`,
        body: { approve: false },
      };
    },
  },
  // ADR 0047: a shop of the market radar on a name that never resolves (.invalid, RFC 2606), so a
  // refresh never reaches a real site from a test.
  'POST /v1/admin/radar/sources': {
    action: 'RADAR_SOURCE_CHANGED',
    setup: () => {
      const host = radarHost();
      return Promise.resolve({
        path: '/v1/admin/radar/sources',
        body: {
          name: `رادار ${n}`,
          domain: host,
          baseUrl: `https://${host}`,
          method: 'SITEMAP_JSONLD',
        },
      });
    },
  },
  'PATCH /v1/admin/radar/sources/:id': {
    action: 'RADAR_SOURCE_CHANGED',
    setup: async () => ({
      path: `/v1/admin/radar/sources/${await radarSource()}`,
      body: { maxItems: 50, note: 'audit' },
    }),
  },
  'POST /v1/admin/radar/refresh': {
    action: 'RADAR_REFRESH_REQUESTED',
    setup: async () => ({
      path: '/v1/admin/radar/refresh',
      body: { sourceId: await radarSource() },
    }),
    after: () => api.radar.idle(),
  },
  'PUT /v1/admin/users/:userId/role': {
    action: 'ADMIN_ROLE_CHANGED',
    setup: async () => ({
      path: `/v1/admin/users/${(await api.login(phone())).userId}/role`,
      body: { role: 'SUPPORT' },
    }),
  },
};

// These actions concern only the owner's personal photos and private workspace.
// Assert that even an authenticated console admin cannot access another user's data.
const personalActions = [
  'open-style',
  'keep',
  'forget',
  'feedback',
  'prepare',
  'upload/:id',
  'clear',
];

/** Changing routes that write no audit row on purpose. */
const NOT_AUDITED: Record<string, string> = {
  ...Object.fromEntries(
    personalActions.map((action) => ['POST /v1/admin/private-beta/' + action, 'owner workspace']),
  ),
  // Only stores a waiting secret in Redis; the enrollment is audited when the first login
  // confirms it (ADMIN_TOTP_ENROLLED).
  'POST /v1/admin/auth/enroll': 'confirmed and audited at login',
};

beforeAll(async () => {
  api = await startTestApi({
    databaseUrl: inject('databaseUrl'),
    redisUrl: inject('redisUrl'),
    // More changing routes than the per-minute cap of one admin run here back to back; the cap
    // itself is tested in admin-mutation-limit.test.ts with its default.
    env: {
      OPENSEARCH_URL: inject('opensearchUrl'),
      OPENSEARCH_INDEX_PREFIX: 'crit-audit',
      ADMIN_MUTATION_LIMIT_PER_MINUTE: '1000',
    },
  });
  db = createPrismaClient(inject('databaseUrl'));
  sup = await api.login('+989120009700');
  await api.setPlatformRole(sup.userId, 'SUPER_ADMIN');
  cookie = await api.adminLogin(sup.userId);
});

afterAll(async () => {
  vi.restoreAllMocks();
  await db.$disconnect();
  await api.close();
});

describe('console audit (M1.11 acceptance 1)', () => {
  it.each(personalActions)('hides private beta %s from a non-owner admin', async (action) => {
    const path =
      '/v1/admin/private-beta/' + action.replace(':id', '9e31330c-7f6a-4f15-9e83-b2fa8766c91b');
    expect((await call('POST', path, {})).status).toBe(404);
  });

  it('every changing admin route is covered here', () => {
    const changing = api
      .routes()
      .filter((r) => r.path.startsWith('/v1/admin/') && r.method !== 'GET')
      .map((r) => `${r.method} ${r.path}`)
      .filter((k) => !(k in NOT_AUDITED))
      .sort();
    expect(changing).toEqual(Object.keys(CASES).sort());
  });

  for (const [route, c] of Object.entries(CASES)) {
    it(`${route} records ${c.action} once, by the acting admin`, async () => {
      const req = await c.setup();
      const since = new Date();
      await new Promise((r) => setTimeout(r, 5));
      const method = route.split(' ')[0] ?? 'POST';
      let res: Res;
      if (req.cookie) {
        const saved = cookie;
        cookie = req.cookie;
        res = await call(method, req.path, req.body, true);
        cookie = saved;
      } else {
        res = await call(method, req.path, req.body, req.withSession !== false);
      }
      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
      await c.after?.(res);
      const rows = await db.auditLog.findMany({
        where: { action: c.action, createdAt: { gt: since } },
        select: { actorUserId: true },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.actorUserId).toBe(sup.userId);
    });
  }
});
