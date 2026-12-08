// Critical test — M4.2 (ADR 0037): the digital closet (CLAUDE.md rules 3 and 7).
// - a buyer reads, plans from and deletes only their own closet items;
// - a closet item never holds a photo key or a URL, and the table has no column for one;
// - deleting the user deletes their closet.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

const call = async (token: string, method: string, path: string, body?: unknown) => {
  const res = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: res.status === 204 ? null : await res.json() };
};

describe('closet privacy', () => {
  it('a buyer never reads, plans from or deletes another buyer closet', async () => {
    const a = await api.login('+989350005511');
    const b = await api.login('+989350005522');
    const item = await db.closetItem.create({
      data: {
        userId: a.userId,
        source: 'LINK',
        categoryId: 'top.shirt',
        slot: 'TOP',
        colorName: 'سفید',
        title: 'پیراهن کتان',
      },
    });
    const seen = await call(b.token, 'GET', '/v1/me/closet');
    expect(seen.status).toBe(200);
    expect(JSON.stringify(seen.json)).not.toContain(item.id);
    const plan = await call(b.token, 'POST', '/v1/me/closet/capsule', {
      days: 2,
      climate: 'MILD',
    });
    expect(JSON.stringify(plan.json)).not.toContain(item.id);
    expect((await call(b.token, 'DELETE', `/v1/me/closet/${item.id}`)).status).toBe(404);
    expect(await db.closetItem.count({ where: { id: item.id } })).toBe(1);
    const own = await call(a.token, 'GET', '/v1/me/closet');
    expect(JSON.stringify(own.json)).toContain(item.id);
  });

  it('the closet table has no place for a photo, and goes with its user', async () => {
    const cols = await db.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'closet_items'`;
    const names = cols.map((c) => c.column_name.toLowerCase());
    expect(names.some((n) => /image|photo|key|url|vector/.test(n))).toBe(false);
    const user = await db.user.create({ data: { phone: '+989350005533' } });
    await db.closetItem.create({
      data: {
        userId: user.id,
        source: 'PHOTO',
        categoryId: 'outer.manteau',
        slot: 'OUTER',
        colorName: 'کرم',
        title: 'مانتو کرم',
      },
    });
    await db.user.delete({ where: { id: user.id } });
    expect(await db.closetItem.count({ where: { userId: user.id } })).toBe(0);
  });
});
