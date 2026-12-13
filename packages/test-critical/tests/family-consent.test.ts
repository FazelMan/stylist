// Critical test — M4.6 (ADR 0041), «استایل خانوادگی و زوج (با رضایت هر فرد)»: nothing of a
// person's closet is shown to anyone else until that person has accepted in their own account;
// an invite cannot be accepted by anyone but the owner of the invited phone; ending the link
// (by either side) ends access at once; and a link never exposes the other's phone, sizes or
// orders.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let n = 0;

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

async function person(title: string) {
  const phone = `+98936${String(7_000_000 + ++n).slice(-7)}`;
  const { userId, token } = await api.login(phone);
  await db.closetItem.createMany({
    data: [
      { userId, source: 'LINK', categoryId: 'top.shirt', slot: 'TOP', colorName: 'مشکی', title },
      {
        userId,
        source: 'LINK',
        categoryId: 'bottom.trousers',
        slot: 'BOTTOM',
        colorName: 'سفید',
        title: `شلوار ${title}`,
      },
    ],
  });
  return { userId, token, phone };
}

const call = (token: string, method: string, path: string, body?: unknown) =>
  fetch(`${api.baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe('family styling only with each person’s consent (M4.6)', () => {
  it('an invite shares nothing; only the invited phone accepts; ending stops access', async () => {
    const a = await person('بلوز آیدا');
    const b = await person('پیراهن بهرام');
    const c = await person('مانتو کیمیا');

    const sent = await call(a.token, 'POST', '/v1/me/family', {
      phone: b.phone,
      relation: 'FAMILY',
    });
    expect(sent.status).toBe(201);
    const { id } = (await sent.json()) as { id: string };
    const looks = (t: string) =>
      call(t, 'POST', `/v1/me/family/${id}/coordinate`, { occasion: 'CASUAL' });

    // Pending: no one sees the other's closet, and only B can accept.
    for (const t of [a.token, b.token, c.token]) expect((await looks(t)).status).toBe(404);
    expect((await call(a.token, 'POST', `/v1/me/family/${id}/accept`)).status).toBe(404);
    expect((await call(c.token, 'POST', `/v1/me/family/${id}/accept`)).status).toBe(404);
    expect((await call(c.token, 'DELETE', `/v1/me/family/${id}`)).status).toBe(404);

    expect((await call(b.token, 'POST', `/v1/me/family/${id}/accept`)).status).toBe(200);
    const shared = await looks(a.token);
    expect(shared.status).toBe(200);
    const text = await shared.text();
    expect(text).toContain('پیراهن بهرام');
    // Only the shared fields of each item: no shop, product, source, date, size or order.
    const body = JSON.parse(text) as { looks: { items: Record<string, unknown>[] }[] };
    for (const item of body.looks.flatMap((l) => l.items)) {
      expect(Object.keys(item).sort()).toEqual(
        ['categoryId', 'colorName', 'id', 'image', 'slot', 'title'].sort(),
      );
    }
    expect(text).not.toContain(b.phone);
    expect(text).not.toContain(b.phone.slice(3));
    expect((await looks(c.token)).status).toBe(404);
    const listed = await (await call(a.token, 'GET', '/v1/me/family')).text();
    expect(listed).not.toContain(b.phone.slice(3));

    // The inviter ends it: both lose access at once, and the consent record stays in the audit.
    expect((await call(a.token, 'DELETE', `/v1/me/family/${id}`)).status).toBe(204);
    for (const t of [a.token, b.token]) expect((await looks(t)).status).toBe(404);
    const actions = await db.auditLog.findMany({
      where: { targetType: 'FamilyLink', targetId: id },
      select: { action: true, actorUserId: true },
      orderBy: { createdAt: 'asc' },
    });
    expect(actions).toEqual([
      { action: 'FAMILY_LINK_ACCEPTED', actorUserId: b.userId },
      { action: 'FAMILY_LINK_ENDED', actorUserId: a.userId },
    ]);
  });

  it('a phone number given to someone else later does not inherit an accepted link', async () => {
    const a = await person('مانتو');
    const b = await person('کت');
    const sent = await call(a.token, 'POST', '/v1/me/family', {
      phone: b.phone,
      relation: 'PARTNER',
    });
    const { id } = (await sent.json()) as { id: string };
    expect((await call(b.token, 'POST', `/v1/me/family/${id}/accept`)).status).toBe(200);
    // B moves to a new number; the operator gives B's old number to C.
    await db.user.update({
      where: { id: b.userId },
      data: { phone: `+98936${String(8_000_000 + ++n).slice(-7)}` },
    });
    const c = await api.login(b.phone);
    const listed = (await (await call(c.token, 'GET', '/v1/me/family')).json()) as {
      links: unknown[];
    };
    expect(listed.links).toEqual([]);
    expect((await call(c.token, 'DELETE', `/v1/me/family/${id}`)).status).toBe(404);
    expect(
      (await call(c.token, 'POST', `/v1/me/family/${id}/coordinate`, { occasion: 'CASUAL' }))
        .status,
    ).toBe(404);
    // The link still works for the two who agreed.
    expect(
      (await call(b.token, 'POST', `/v1/me/family/${id}/coordinate`, { occasion: 'CASUAL' }))
        .status,
    ).toBe(200);
  });

  it('the database itself refuses an accepted link without the accepting person', async () => {
    const a = await person('دامن');
    await expect(
      db.$executeRaw`INSERT INTO family_links (id, "inviterId", "inviteePhone", relation, "acceptedAt")
                     VALUES ('crit-fam-x', ${a.userId}, '+989360000000', 'FAMILY', now())`,
    ).rejects.toThrow(/family_links_accept_check/);
  });
});
