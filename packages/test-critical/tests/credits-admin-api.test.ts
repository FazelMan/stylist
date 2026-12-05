// Critical test — docs/07 §6 and §7 item 1, decision Q113: only SUPER_ADMIN changes credits,
// and only with a fresh TOTP step-up; SUPPORT reads; everyone else gets 403 on every admin route.
import { createHmac } from 'node:crypto';
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let user: { token: string; userId: string };
let support: { token: string; userId: string };
let superAdmin: { token: string; userId: string };
let secret: Buffer;
let shopId: string;

function totp(key: Buffer, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const offset = (h[h.length - 1] ?? 0) & 0xf;
  const code = (h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

/** Console session cookie per bearer token (M1.11: every admin route needs one). */
const sessions = new Map<string, string>();

async function call(method: string, path: string, token: string, body?: unknown, key?: string) {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  const cookie = sessions.get(token);
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (key) headers['idempotency-key'] = key;
  const res = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Record<string, unknown> };
}

const grantBody = () => ({
  shopId,
  direction: 'GRANT',
  amount: 25,
  reasonCode: 'PROMO',
  reasonText: 'admin api test',
});

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  user = await api.login('+989120000930');
  support = await api.login('+989120000931');
  superAdmin = await api.login('+989120000932');
  await api.setPlatformRole(support.userId, 'SUPPORT');
  await api.setPlatformRole(superAdmin.userId, 'SUPER_ADMIN');
  secret = await api.enrollTotp(superAdmin.userId);
  sessions.set(support.token, await api.adminLogin(support.userId));
  sessions.set(superAdmin.token, await api.adminLogin(superAdmin.userId));
  shopId = (await db.shop.create({ data: { slug: 'admin-api', name: 'admin api' } })).id;
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('admin credits API', () => {
  it('every changing admin route is 403 for USER and SUPPORT', async () => {
    const posts = api
      .routes()
      .filter((r) => r.method === 'POST' && r.path.startsWith('/v1/admin/credits'));
    expect(posts.length).toBeGreaterThanOrEqual(6);
    for (const route of posts) {
      const path = route.path.replace(/:[A-Za-z]+/g, 'x');
      for (const who of [user, support]) {
        const res = await call('POST', path, who.token, {}, 'k-forbidden');
        expect(res.status, `${who === user ? 'USER' : 'SUPPORT'} ${route.path}`).toBe(403);
      }
    }
  });

  it('USER cannot read; SUPPORT can read', async () => {
    const account = await api.credits.accountFor({ shopId });
    expect((await call('GET', `/v1/admin/credits/accounts/${account}`, user.token)).status).toBe(
      403,
    );
    expect((await call('GET', `/v1/admin/credits/accounts/${account}`, support.token)).status).toBe(
      200,
    );
  });

  it('SUPER_ADMIN without a fresh step-up gets 403 STEP_UP_REQUIRED', async () => {
    // The console login opened a step-up window; it has run out here.
    await api.dropStepUp(superAdmin.userId);
    const res = await call(
      'POST',
      '/v1/admin/credits/grants',
      superAdmin.token,
      grantBody(),
      'g-1',
    );
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: { code: 'STEP_UP_REQUIRED' } });
  });

  it('a wrong TOTP code is refused; a right one allows the grant, recorded in AuditLog', async () => {
    const wrong = await call('POST', '/v1/admin/auth/step-up', superAdmin.token, {
      code: '000000',
    });
    expect(wrong.status).toBe(400);
    const ok = await call('POST', '/v1/admin/auth/step-up', superAdmin.token, {
      code: totp(secret),
    });
    expect(ok.status).toBe(200);
    const res = await call(
      'POST',
      '/v1/admin/credits/grants',
      superAdmin.token,
      grantBody(),
      'g-2',
    );
    expect(res.status).toBe(201);
    const again = await call(
      'POST',
      '/v1/admin/credits/grants',
      superAdmin.token,
      grantBody(),
      'g-2',
    );
    expect(again.body).toEqual(res.body);
    expect((await db.creditAccount.findFirstOrThrow({ where: { shopId } })).balance).toBe(25);
    expect(
      await db.auditLog.count({
        where: { action: 'CREDITS_ADMIN_GRANT', actorUserId: superAdmin.userId },
      }),
    ).toBe(1);
    const ledger = await db.creditLedger.findFirstOrThrow({
      where: { account: { shopId }, kind: 'ADMIN_GRANT' },
    });
    expect(ledger.actorUserId).toBe(superAdmin.userId);
  });

  it('a grant needs an Idempotency-Key', async () => {
    const res = await call('POST', '/v1/admin/credits/grants', superAdmin.token, grantBody());
    expect(res.status).toBe(400);
  });

  it('the owner sees the recipient note, never the admin-only reason; audit keeps before/after', async () => {
    const body = {
      ...grantBody(),
      amount: 5,
      reasonText: 'internal: churn risk',
      recipientNote: 'هدیه جشنواره',
    };
    const res = await call('POST', '/v1/admin/credits/grants', superAdmin.token, body, 'g-note');
    expect(res.status).toBe(201);
    const row = await db.creditLedger.findFirstOrThrow({
      where: { grantId: res.body.grantId as string, kind: 'ADMIN_GRANT' },
    });
    expect(row.noteFa).toBe('هدیه جشنواره');
    const all = await db.creditLedger.findMany({ where: { account: { shopId } } });
    expect(all.some((r) => r.noteFa?.includes('churn'))).toBe(false);
    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: 'CREDITS_ADMIN_GRANT', targetId: res.body.grantId as string },
    });
    expect(audit.meta).toMatchObject({
      before: { balance: 25, reserved: 0 },
      after: { balance: 30, reserved: 0 },
    });
    const request = (audit.meta as { request?: { ip?: unknown; userAgent?: unknown } }).request;
    expect(typeof request?.ip).toBe('string');
    expect(typeof request?.userAgent).toBe('string');
  });

  it('a grant to a shop or user that does not exist is 404, not a database error', async () => {
    const res = await call(
      'POST',
      '/v1/admin/credits/grants',
      superAdmin.token,
      { ...grantBody(), shopId: 'no-such-shop' },
      'g-missing',
    );
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: { code: 'CREDITS_OWNER_NOT_FOUND' } });
  });

  it('a batch with an unknown recipient is refused and names the row', async () => {
    const res = await call('POST', '/v1/admin/credits/batches', superAdmin.token, {
      name: 'mixed',
      recipients: [
        { owner: { shopId }, amount: 1 },
        { owner: { userId: 'no-such-user' }, amount: 1 },
      ],
      reasonCode: 'PROMO',
      reasonText: 'batch validation',
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: { details: { invalid: [1] } } });
  });

  it('a token minted before a role was removed no longer works (role read from the database)', async () => {
    const demoted = await api.login('+989120000933');
    await api.setPlatformRole(demoted.userId, 'SUPPORT');
    const token = (await api.login('+989120000933')).token;
    await api.setPlatformRole(demoted.userId, 'USER');
    const account = await api.credits.accountFor({ shopId });
    expect((await call('GET', `/v1/admin/credits/accounts/${account}`, token)).status).toBe(403);
  });
});

describe('M1.11 console rules', () => {
  const waitBatch = async (id: string) => {
    for (let i = 0; i < 100; i += 1) {
      const b = await call('GET', `/v1/admin/credits/batches/${id}`, superAdmin.token);
      if (b.body.status !== 'RUNNING') return b.body;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('batch did not finish');
  };

  it('a grant to a user who has no wallet creates the wallet with the right balance (acceptance 4)', async () => {
    const fresh = await api.login('+989120000940');
    expect(await db.creditAccount.findUnique({ where: { userId: fresh.userId } })).toBeNull();
    const res = await call(
      'POST',
      '/v1/admin/credits/grants',
      superAdmin.token,
      {
        userId: fresh.userId,
        direction: 'GRANT',
        amount: 40,
        reasonCode: 'PROMO',
        reasonText: 'new wallet',
      },
      'g-new-wallet',
    );
    expect(res.status).toBe(201);
    const wallet = await db.creditAccount.findUniqueOrThrow({ where: { userId: fresh.userId } });
    expect({
      balance: wallet.balance,
      reserved: wallet.reserved,
      ownerType: wallet.ownerType,
    }).toEqual({
      balance: 40,
      reserved: 0,
      ownerType: 'USER',
    });
  });

  it('SUPER_ADMIN is never given over HTTP and a SUPER_ADMIN’s role is not changed there', async () => {
    const target = await api.login('+989120000941');
    const give = await call('PUT', `/v1/admin/users/${target.userId}/role`, superAdmin.token, {
      role: 'SUPER_ADMIN',
    });
    expect(give.status).toBe(400);
    const other = await api.login('+989120000942');
    await api.setPlatformRole(other.userId, 'SUPER_ADMIN');
    const demote = await call('PUT', `/v1/admin/users/${other.userId}/role`, superAdmin.token, {
      role: 'USER',
    });
    expect(demote.status).toBe(403);
    expect(demote.body).toMatchObject({ error: { code: 'PLATFORM_ROLE_LOCKED' } });
    expect((await db.user.findUniqueOrThrow({ where: { id: other.userId } })).platformRole).toBe(
      'SUPER_ADMIN',
    );
    const self = await call('PUT', `/v1/admin/users/${superAdmin.userId}/role`, superAdmin.token, {
      role: 'SUPPORT',
    });
    expect(self.status).toBe(403);
    const ok = await call('PUT', `/v1/admin/users/${target.userId}/role`, superAdmin.token, {
      role: 'SUPPORT',
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ platformRole: 'SUPPORT' });
  });

  it('an interrupted batch resumes in the background runner without a double grant', async () => {
    const shops = await Promise.all(
      [1, 2, 3, 4, 5].map(
        async (i) => (await db.shop.create({ data: { slug: `resume-${i}`, name: `r${i}` } })).id,
      ),
    );
    const created = await call('POST', '/v1/admin/credits/batches', superAdmin.token, {
      name: 'resume',
      recipients: shops.map((shopId) => ({ owner: { shopId }, amount: 3 })),
      reasonCode: 'PROMO',
      reasonText: 'resume test',
    });
    const id = created.body.id as string;
    await call('POST', `/v1/admin/credits/batches/${id}/preview`, superAdmin.token);
    await expect(api.credits.executeBatch(id, { failAfter: 2 })).rejects.toThrow();
    expect((await db.grantBatch.findUniqueOrThrow({ where: { id } })).status).toBe('FAILED');
    const run = await call('POST', `/v1/admin/credits/batches/${id}/execute`, superAdmin.token);
    expect(run.status).toBe(202);
    expect(await waitBatch(id)).toMatchObject({ status: 'DONE', doneCount: 5 });
    expect(await db.adminGrant.count({ where: { batchId: id } })).toBe(5);
    expect(await db.creditLedger.count({ where: { batchId: id, kind: 'ADMIN_GRANT' } })).toBe(5);
    for (const shopId of shops) {
      expect((await db.creditAccount.findUniqueOrThrow({ where: { shopId } })).balance).toBe(3);
    }
  });

  it('a batch reversal returns only what was not used', async () => {
    const u = await api.login('+989120000943');
    const created = await call('POST', '/v1/admin/credits/batches', superAdmin.token, {
      name: 'reverse',
      recipients: [{ owner: { userId: u.userId }, amount: 10 }],
      reasonCode: 'PROMO',
      reasonText: 'reverse test',
    });
    const id = created.body.id as string;
    await call('POST', `/v1/admin/credits/batches/${id}/preview`, superAdmin.token);
    await call('POST', `/v1/admin/credits/batches/${id}/execute`, superAdmin.token);
    await waitBatch(id);
    const account = await api.credits.accountFor({ userId: u.userId });
    await db.$transaction((tx) => api.credits.reserve(tx as never, account, 6, 'job-reverse-test'));
    await api.credits.capture('job-reverse-test');
    const res = await call('POST', `/v1/admin/credits/batches/${id}/reverse`, superAdmin.token, {
      reasonText: 'mistake',
    });
    expect(res.body).toEqual({ grants: 1, reversed: 4, notReturned: 6 });
    const wallet = await db.creditAccount.findUniqueOrThrow({ where: { id: account } });
    expect(wallet.balance).toBe(0);
  });
});
