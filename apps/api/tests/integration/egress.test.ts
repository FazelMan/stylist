// ADR 0075: the proxy console. Links go to the secret store only (never back out), bad links
// are refused with a reason code, and the manual choice is kept safe when its proxy goes away.
// No proxy is reached: the API only parses links; the egress service (apps/egress) runs them.
import type { EgressOverview, EgressProxy } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { type MemorySecretStore, SECRET_STORE } from '../../src/infra/secret-store';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let secrets: MemorySecretStore;
let sup: { userId: string; token: string; cookie: string };
let support: { userId: string; token: string; cookie: string };
let phone = 9_730_000;
const nextPhone = () => `+98912${(phone += 1)}`;
const http = () => request(t.app.getHttpServer());
const as = (who: { token: string; cookie: string }) => ({
  authorization: `Bearer ${who.token}`,
  cookie: who.cookie,
});

// Made-up members on reserved example hosts.
const TROJAN = 'trojan://made-up-pass@proxy.example.net:443?sni=proxy.example.net#t';
const SOCKS = 'socks5://user:made-up@socks.example.org:1080';

async function add(name: string, link: string): Promise<EgressProxy> {
  const res = await http()
    .post('/v1/admin/egress/proxies')
    .set(as(sup))
    .send({ name, link, autoEnabled: true })
    .expect(201);
  return res.body as EgressProxy;
}
async function overview(): Promise<EgressOverview> {
  const res = await http().get('/v1/admin/egress').set(as(sup)).expect(200);
  return res.body as EgressOverview;
}

beforeAll(async () => {
  t = await startApp({ ADMIN_MUTATION_LIMIT_PER_MINUTE: '1000' });
  db = createPrismaClient(inject('databaseUrl'));
  secrets = t.app.get<MemorySecretStore>(SECRET_STORE);
  sup = await t.admin(nextPhone(), 'SUPER_ADMIN');
  support = await t.admin(nextPhone(), 'SUPPORT');
});
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});
beforeEach(async () => {
  await db.egressHealth.deleteMany({});
  await db.egressProxy.deleteMany({});
  await db.egressRuntime.deleteMany({});
  secrets.values.clear();
});

describe('egress console', () => {
  it('keeps the link in the secret store only', async () => {
    const proxy = await add('اول', TROJAN);
    expect(proxy).toMatchObject({ type: 'trojan', host: 'proxy.example.net', port: 443 });
    const stored = secrets.values.get(`egress/${proxy.id}`);
    expect(stored?.kind).toBe('outbound');
    expect(stored?.config).toContain('made-up-pass');
    const view = await overview();
    expect(view.proxies.map((p) => p.id)).toEqual([proxy.id]);
    expect(JSON.stringify(view)).not.toContain('made-up-pass');
  });

  it('refuses bad links with a reason and duplicate names', async () => {
    const bad = await http()
      .post('/v1/admin/egress/proxies')
      .set(as(sup))
      .send({ name: 'خراب', link: 'vless://not-a-uuid@proxy.example.net:443' })
      .expect(400);
    expect(bad.body).toMatchObject({
      error: { code: 'EGRESS_LINK_INVALID', details: { reason: 'UUID' } },
    });
    const local = await http()
      .post('/v1/admin/egress/proxies')
      .set(as(sup))
      .send({ name: 'لوکال', link: 'socks5://127.0.0.1:1080' })
      .expect(400);
    expect(local.body).toMatchObject({ error: { details: { reason: 'HOST' } } });
    await add('یکی', SOCKS);
    const dup = await http()
      .post('/v1/admin/egress/proxies')
      .set(as(sup))
      .send({ name: 'یکی', link: TROJAN })
      .expect(409);
    expect(dup.body).toMatchObject({ error: { code: 'EGRESS_NAME_TAKEN' } });
    expect(secrets.values.size).toBe(1);
  });

  it('is SUPER_ADMIN only, reads included (proxy hosts are not for support staff)', async () => {
    await http().get('/v1/admin/egress').set(as(support)).expect(403);
    await http()
      .post('/v1/admin/egress/proxies')
      .set(as(support))
      .send({ name: 'x', link: SOCKS })
      .expect(403);
  });

  it('marks the manual choice and returns to AUTO when that proxy is removed', async () => {
    const a = await add('الف', TROJAN);
    const b = await add('ب', SOCKS);
    await http()
      .put('/v1/admin/egress/mode')
      .set(as(sup))
      .send({ mode: 'MANUAL', proxyId: a.id })
      .expect(200);
    expect((await overview()).mode).toBe('MANUAL');
    expect((await db.egressProxy.findUniqueOrThrow({ where: { id: a.id } })).active).toBe(true);

    // Removing another member keeps the manual choice.
    await http().delete(`/v1/admin/egress/proxies/${b.id}`).set(as(sup)).expect(200);
    expect((await overview()).mode).toBe('MANUAL');

    // Removing the chosen one must not leave MANUAL pointing at nothing (= direct).
    await http().delete(`/v1/admin/egress/proxies/${a.id}`).set(as(sup)).expect(200);
    const view = await overview();
    expect(view.mode).toBe('AUTO');
    expect(view.checkRequestedAt).not.toBeNull();
    expect(view.proxies).toEqual([]);
    expect(secrets.values.size).toBe(0);
  });

  it('names a removed proxy in the switch history', async () => {
    const a = await add('رفته', TROJAN);
    await http().delete(`/v1/admin/egress/proxies/${a.id}`).set(as(sup)).expect(200);
    await db.egressRuntime.update({
      where: { id: 1 },
      data: {
        switches: [{ at: new Date().toISOString(), fromId: a.id, toId: null, reason: 'MANUAL' }],
      },
    });
    const [sw] = (await overview()).switches;
    expect(sw).toMatchObject({ fromId: a.id, fromName: 'رفته', toId: null, toName: null });
  });
});
