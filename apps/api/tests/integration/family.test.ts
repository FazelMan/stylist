// docs/phases/phase-4-long-term.md M4.6 (ADR 0041): family and couple styling with each
// person's consent — an invite shares nothing; only the owner of the invited phone accepts; the
// coordinated looks come from both closets only after that; either side ends it and access ends
// at once. Real Postgres.
import type { FamilyCoordinate, FamilyLink, FamilyList } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98939${String(7_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const code = (res: { body: unknown }) => (res.body as { error: { code: string } }).error.code;

type Person = { userId: string; token: string; phone: string };
async function person(items: [string, string, string, string][]): Promise<Person> {
  const phone = nextPhone();
  const p = await t.login(phone);
  for (const [title, categoryId, slot, colorName] of items) {
    await db.closetItem.create({
      data: { userId: p.userId, source: 'LINK', categoryId, slot, colorName, title },
    });
  }
  return { ...p, phone };
}

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
}, 240_000);

afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

const coordinate = (p: Person, linkId: string) =>
  http()
    .post(`/v1/me/family/${linkId}/coordinate`)
    .set(bearer(p.token))
    .send({ occasion: 'PARTY' });

describe('M4.6 family and couple styling', () => {
  it('shares nothing until the invited person accepts; either side ends it', async () => {
    const sara = await person([
      ['شومیز حریر سفید', 'top.shirt', 'TOP', 'سفید'],
      ['شلوار پارچه‌ای سرمه‌ای', 'bottom.trousers', 'BOTTOM', 'سرمه‌ای'],
    ]);
    const reza = await person([
      ['پیراهن مردانه سرمه‌ای', 'top.shirt', 'TOP', 'سرمه‌ای'],
      ['شلوار کتان کرم', 'bottom.trousers', 'BOTTOM', 'کرم'],
      ['کفش چرم مشکی', 'acc.shoes', 'SHOES', 'مشکی'],
    ]);
    const stranger = await person([]);

    const sent = await http()
      .post('/v1/me/family')
      .set(bearer(sara.token))
      .send({ phone: reza.phone.replace('+98', '0'), relation: 'PARTNER' })
      .expect(201);
    const link = sent.body as FamilyLink;
    expect(link).toMatchObject({
      status: 'PENDING',
      direction: 'OUTGOING',
      other: `…${reza.phone.slice(-4)}`,
    });

    // Not yet accepted: no looks for either, and nobody but Reza accepts.
    expect(code(await coordinate(sara, link.id).expect(404))).toBe('FAMILY_LINK_NOT_FOUND');
    expect(code(await coordinate(reza, link.id).expect(404))).toBe('FAMILY_LINK_NOT_FOUND');
    await http().post(`/v1/me/family/${link.id}/accept`).set(bearer(sara.token)).expect(404);
    await http().post(`/v1/me/family/${link.id}/accept`).set(bearer(stranger.token)).expect(404);
    const strangerList = (await http().get('/v1/me/family').set(bearer(stranger.token)).expect(200))
      .body as FamilyList;
    expect(strangerList.links).toEqual([]);

    const incoming = (await http().get('/v1/me/family').set(bearer(reza.token)).expect(200))
      .body as FamilyList;
    expect(incoming.links).toEqual([
      expect.objectContaining({ id: link.id, status: 'PENDING', direction: 'INCOMING' }),
    ]);
    await http().post(`/v1/me/family/${link.id}/accept`).set(bearer(reza.token)).expect(200);
    // Accepting twice does nothing more.
    await http().post(`/v1/me/family/${link.id}/accept`).set(bearer(reza.token)).expect(404);

    const plan = (await coordinate(sara, link.id).expect(200)).body as FamilyCoordinate;
    const me = plan.looks.find((l) => l.who === 'ME');
    const them = plan.looks.find((l) => l.who === 'THEM');
    expect(me?.items.map((i) => i.title)).toEqual(['شومیز حریر سفید', 'شلوار پارچه‌ای سرمه‌ای']);
    expect(them?.items.map((i) => i.title)).toContain('پیراهن مردانه سرمه‌ای');
    expect(plan.base).toBe('سرمه‌ای');
    expect(me?.missing).toEqual(['SHOES']);
    // Only closet item fields: no size, measurement, phone or order.
    expect(JSON.stringify(plan)).not.toMatch(/phone|heightCm|orderId|\+98/i);
    // Reza sees it from his side too.
    const his = (await coordinate(reza, link.id).expect(200)).body as FamilyCoordinate;
    expect(his.looks.find((l) => l.who === 'ME')?.items.map((i) => i.title)).toContain(
      'پیراهن مردانه سرمه‌ای',
    );
    await coordinate(stranger, link.id).expect(404);

    // Reza ends it: access ends at once for both.
    await http().delete(`/v1/me/family/${link.id}`).set(bearer(reza.token)).expect(204);
    await coordinate(sara, link.id).expect(404);
    expect(
      ((await http().get('/v1/me/family').set(bearer(sara.token)).expect(200)).body as FamilyList)
        .links,
    ).toEqual([]);
    const audit = await db.auditLog.findMany({
      where: { targetType: 'FamilyLink', targetId: link.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit.map((a) => a.action)).toEqual(['FAMILY_LINK_ACCEPTED', 'FAMILY_LINK_ENDED']);
  });

  it('refuses oneself, a second link with the same person, and more than the limit', async () => {
    const a = await person([]);
    const b = await person([]);
    expect(
      code(
        await http()
          .post('/v1/me/family')
          .set(bearer(a.token))
          .send({ phone: a.phone, relation: 'FAMILY' })
          .expect(422),
      ),
    ).toBe('FAMILY_SELF');
    await http()
      .post('/v1/me/family')
      .set(bearer(a.token))
      .send({ phone: b.phone, relation: 'FAMILY' })
      .expect(201);
    // Either direction counts as the same pair.
    expect(
      code(
        await http()
          .post('/v1/me/family')
          .set(bearer(b.token))
          .send({ phone: a.phone, relation: 'FAMILY' })
          .expect(409),
      ),
    ).toBe('FAMILY_ALREADY_LINKED');
    for (let i = 0; i < 5; i++) {
      await http()
        .post('/v1/me/family')
        .set(bearer(a.token))
        .send({ phone: nextPhone(), relation: 'FAMILY' })
        .expect(201);
    }
    expect(
      code(
        await http()
          .post('/v1/me/family')
          .set(bearer(a.token))
          .send({ phone: nextPhone(), relation: 'FAMILY' })
          .expect(409),
      ),
    ).toBe('FAMILY_LIMIT');
    await http()
      .post('/v1/me/family')
      .set(bearer(a.token))
      .send({ phone: '12345', relation: 'FAMILY' })
      .expect(400);
  });
});
