import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type TestApp, startApp } from './app';

// 1×1 transparent PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

let t: TestApp;
let db: PrismaClient;
let seq = 0;
const nextPhone = () => `+98935${String(1_000_000 + ++seq).slice(-7)}`;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface Shop {
  id: string;
  slug: string;
  role: string;
  status: string;
  logoUrl: string | null;
}

async function newOwner(slug: string): Promise<{ token: string; userId: string; shop: Shop }> {
  const owner = await t.login(nextPhone());
  const res = await http()
    .post('/v1/shops')
    .set(bearer(owner.token))
    .send({ name: `فروشگاه ${slug}`, slug })
    .expect(201);
  return { ...owner, shop: res.body as Shop };
}

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
});
afterAll(async () => {
  await db.$disconnect();
  await t.app.close();
});

describe('POST /v1/shops', () => {
  it('creates a DRAFT shop owned by the caller and records SHOP_CREATED', async () => {
    const { userId, shop } = await newOwner('first-shop');
    expect(shop).toMatchObject({ slug: 'first-shop', role: 'OWNER', status: 'DRAFT' });
    const audit = await db.auditLog.findMany({ where: { shopId: shop.id } });
    expect(audit).toEqual([
      expect.objectContaining({
        action: 'SHOP_CREATED',
        actorUserId: userId,
        targetType: 'Shop',
        targetId: shop.id,
      }),
    ]);
    const member = await db.shopMember.findUnique({
      where: { shopId_userId: { shopId: shop.id, userId } },
    });
    expect(member?.role).toBe('OWNER');
  });

  it('lists the caller’s shops in /v1/shops/mine', async () => {
    const { token, shop } = await newOwner('mine-shop');
    const res = await http().get('/v1/shops/mine').set(bearer(token)).expect(200);
    expect((res.body as { shops: Shop[] }).shops.map((s) => s.id)).toEqual([shop.id]);
  });

  it('rejects taken, reserved and invalid slugs with their codes', async () => {
    await newOwner('taken-slug');
    const other = await t.login(nextPhone());
    const taken = await http()
      .post('/v1/shops')
      .set(bearer(other.token))
      .send({ name: 'دیگری', slug: 'Taken-Slug' })
      .expect(409);
    expect(taken.body).toMatchObject({ error: { code: 'SHOP_SLUG_TAKEN' } });
    const reserved = await http()
      .post('/v1/shops')
      .set(bearer(other.token))
      .send({ name: 'دیگری', slug: 'admin' })
      .expect(400);
    expect(reserved.body).toMatchObject({ error: { code: 'SHOP_SLUG_RESERVED' } });
    const invalid = await http()
      .post('/v1/shops')
      .set(bearer(other.token))
      .send({ name: 'دیگری', slug: 'a_b' })
      .expect(400);
    expect(invalid.body).toMatchObject({ error: { code: 'SHOP_SLUG_INVALID' } });
  });

  it('reports slug availability with free suggestions', async () => {
    await newOwner('popular');
    await newOwner('popular-shop');
    const { token } = await t.login(nextPhone());
    const res = await http()
      .get('/v1/shops/slug-availability')
      .query({ slug: 'popular' })
      .set(bearer(token))
      .expect(200);
    expect(res.body).toMatchObject({
      slug: 'popular',
      available: false,
      reason: 'SHOP_SLUG_TAKEN',
    });
    const suggestions = (res.body as { suggestions: string[] }).suggestions;
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions).not.toContain('popular-shop');
    const free = await http()
      .get('/v1/shops/slug-availability')
      .query({ slug: 'surely-free-slug' })
      .set(bearer(token))
      .expect(200);
    expect(free.body).toEqual({ slug: 'surely-free-slug', available: true, suggestions: [] });
  });

  it('honours Idempotency-Key: same body → same shop, other body → 409', async () => {
    const { token } = await t.login(nextPhone());
    const send = (slug: string) =>
      http()
        .post('/v1/shops')
        .set({ ...bearer(token), 'Idempotency-Key': 'create-shop-1' })
        .send({ name: 'یکبار', slug });
    const a = await send('once-only').expect(201);
    const b = await send('once-only').expect(201);
    expect((b.body as Shop).id).toBe((a.body as Shop).id);
    expect(await db.shop.count({ where: { slug: 'once-only' } })).toBe(1);
    const c = await send('once-other').expect(409);
    expect(c.body).toMatchObject({ error: { code: 'IDEMPOTENCY_CONFLICT' } });
  });

  it('requires authentication', async () => {
    await http().post('/v1/shops').send({ name: 'x', slug: 'no-auth' }).expect(401);
  });
});

describe('GET/PATCH /v1/shops/:shopId', () => {
  it('owner updates the shop; brand color is normalized', async () => {
    const { token, shop } = await newOwner('patch-me');
    const res = await http()
      .patch(`/v1/shops/${shop.id}`)
      .set(bearer(token))
      .send({ name: 'نام تازه', brandColor: '#aabbcc', bio: 'بیو', city: 'تهران' })
      .expect(200);
    expect(res.body).toMatchObject({ name: 'نام تازه', brandColor: '#AABBCC', city: 'تهران' });
    const got = await http().get(`/v1/shops/${shop.id}`).set(bearer(token)).expect(200);
    expect(got.body).toMatchObject({ name: 'نام تازه', role: 'OWNER' });
  });

  it('changing to a taken slug fails with SHOP_SLUG_TAKEN', async () => {
    await newOwner('slug-x');
    const { token, shop } = await newOwner('slug-y');
    const res = await http()
      .patch(`/v1/shops/${shop.id}`)
      .set(bearer(token))
      .send({ slug: 'slug-x' })
      .expect(409);
    expect(res.body).toMatchObject({ error: { code: 'SHOP_SLUG_TAKEN' } });
  });

  it('a non-member gets 404 SHOP_NOT_FOUND, not 403', async () => {
    const { shop } = await newOwner('private-shop');
    const stranger = await t.login(nextPhone());
    const res = await http().get(`/v1/shops/${shop.id}`).set(bearer(stranger.token)).expect(404);
    expect(res.body).toMatchObject({ error: { code: 'SHOP_NOT_FOUND' } });
    await http().get('/v1/shops/does-not-exist').set(bearer(stranger.token)).expect(404);
  });
});

describe('members', () => {
  it('owner invites by phone (creating the user), changes the role and removes', async () => {
    const { token, userId: ownerId, shop } = await newOwner('team-shop');
    const phone = nextPhone();
    const invited = await http()
      .post(`/v1/shops/${shop.id}/members`)
      .set(bearer(token))
      .send({ phone: `0${phone.slice(3)}`, role: 'EDITOR' })
      .expect(201);
    expect(invited.body).toMatchObject({ phone, role: 'EDITOR' });
    const memberId = (invited.body as { userId: string }).userId;

    await http()
      .post(`/v1/shops/${shop.id}/members`)
      .set(bearer(token))
      .send({ phone, role: 'VIEWER' })
      .expect(201);
    const list = await http().get(`/v1/shops/${shop.id}/members`).set(bearer(token)).expect(200);
    expect((list.body as { members: { userId: string; role: string }[] }).members).toEqual([
      expect.objectContaining({ userId: ownerId, role: 'OWNER' }),
      expect.objectContaining({ userId: memberId, role: 'VIEWER' }),
    ]);

    await http().delete(`/v1/shops/${shop.id}/members/${memberId}`).set(bearer(token)).expect(204);
    const actions = (
      await db.auditLog.findMany({ where: { shopId: shop.id }, orderBy: { createdAt: 'asc' } })
    ).map((a) => a.action);
    expect(actions).toEqual([
      'SHOP_CREATED',
      'MEMBER_ADDED',
      'MEMBER_ROLE_CHANGED',
      'MEMBER_REMOVED',
    ]);
    // Audit meta never carries the phone number.
    const metas = JSON.stringify(
      (await db.auditLog.findMany({ where: { shopId: shop.id } })).map((a) => a.meta),
    );
    expect(metas).not.toContain(phone.slice(3));
  });

  it('the owner cannot be removed or demoted', async () => {
    const { token, userId, shop } = await newOwner('owner-stays');
    const del = await http()
      .delete(`/v1/shops/${shop.id}/members/${userId}`)
      .set(bearer(token))
      .expect(409);
    expect(del.body).toMatchObject({ error: { code: 'MEMBER_OWNER_IMMUTABLE' } });
    const me = await db.user.findUniqueOrThrow({ where: { id: userId } });
    await http()
      .post(`/v1/shops/${shop.id}/members`)
      .set(bearer(token))
      .send({ phone: me.phone, role: 'VIEWER' })
      .expect(409);
  });

  it('removing a non-member gives MEMBER_NOT_FOUND', async () => {
    const { token, shop } = await newOwner('nobody-here');
    const res = await http()
      .delete(`/v1/shops/${shop.id}/members/nope`)
      .set(bearer(token))
      .expect(404);
    expect(res.body).toMatchObject({ error: { code: 'MEMBER_NOT_FOUND' } });
  });
});

describe('role matrix (Decision Q57)', () => {
  it('OWNER > EDITOR > VIEWER on every shop endpoint', async () => {
    const { token: ownerToken, shop } = await newOwner('role-matrix');
    const editor = await t.login(nextPhone());
    const viewer = await t.login(nextPhone());
    const editorPhone = (await db.user.findUniqueOrThrow({ where: { id: editor.userId } })).phone;
    const viewerPhone = (await db.user.findUniqueOrThrow({ where: { id: viewer.userId } })).phone;
    for (const [phone, role] of [
      [editorPhone, 'EDITOR'],
      [viewerPhone, 'VIEWER'],
    ] as const) {
      await http()
        .post(`/v1/shops/${shop.id}/members`)
        .set(bearer(ownerToken))
        .send({ phone, role })
        .expect(201);
    }
    const base = `/v1/shops/${shop.id}`;
    const channels = { channels: [{ type: 'INSTAGRAM', value: '@role.matrix' }] };
    const as = (token: string) => ({
      get: () => http().get(base).set(bearer(token)),
      patch: () => http().patch(base).set(bearer(token)).send({ city: 'شیراز' }),
      members: () => http().get(`${base}/members`).set(bearer(token)),
      invite: () =>
        http()
          .post(`${base}/members`)
          .set(bearer(token))
          .send({ phone: nextPhone(), role: 'VIEWER' }),
      channels: () => http().get(`${base}/channels`).set(bearer(token)),
      putChannels: () => http().put(`${base}/channels`).set(bearer(token)).send(channels),
      logo: () => http().post(`${base}/logo`).set(bearer(token)).attach('file', PNG, 'l.png'),
      deleteLogo: () => http().delete(`${base}/logo`).set(bearer(token)),
    });
    // [status for EDITOR, status for VIEWER]
    const expected: Record<keyof ReturnType<typeof as>, [number, number]> = {
      get: [200, 200],
      patch: [403, 403],
      members: [200, 200],
      invite: [403, 403],
      channels: [200, 200],
      putChannels: [200, 403],
      logo: [403, 403],
      deleteLogo: [403, 403],
    };
    for (const [name, [forEditor, forViewer]] of Object.entries(expected)) {
      const key = name as keyof typeof expected;
      const e = await as(editor.token)[key]();
      expect({ name, status: e.status }).toEqual({ name, status: forEditor });
      const v = await as(viewer.token)[key]();
      expect({ name, status: v.status }).toEqual({ name, status: forViewer });
      if (forViewer === 403) {
        expect(v.body).toMatchObject({ error: { code: 'SHOP_FORBIDDEN' } });
      }
    }
  });
});

describe('channels', () => {
  it('replaces the list, normalizes values and returns links in order', async () => {
    const { token, shop } = await newOwner('channel-shop');
    const res = await http()
      .put(`/v1/shops/${shop.id}/channels`)
      .set(bearer(token))
      .send({
        channels: [
          { type: 'WHATSAPP', value: '۰۹۱۲ ۱۲۳ ۴۵۶۷' },
          { type: 'TELEGRAM', value: 'https://t.me/my_shop', enabled: false },
          { type: 'PHONE', value: '021-88776655' },
        ],
      })
      .expect(200);
    expect((res.body as { channels: unknown[] }).channels).toEqual([
      expect.objectContaining({
        type: 'WHATSAPP',
        value: '989121234567',
        position: 0,
        enabled: true,
        link: 'https://wa.me/989121234567',
      }),
      expect.objectContaining({ type: 'TELEGRAM', value: 'my_shop', position: 1, enabled: false }),
      expect.objectContaining({ type: 'PHONE', link: 'tel:+982188776655', position: 2 }),
    ]);
    // Full replacement: the second PUT leaves only its own list.
    await http()
      .put(`/v1/shops/${shop.id}/channels`)
      .set(bearer(token))
      .send({ channels: [{ type: 'BALE', value: '@myshop' }] })
      .expect(200);
    const list = await http().get(`/v1/shops/${shop.id}/channels`).set(bearer(token)).expect(200);
    expect((list.body as { channels: { type: string }[] }).channels.map((c) => c.type)).toEqual([
      'BALE',
    ]);
  });

  it('rejects an invalid value with CHANNEL_VALUE_INVALID and changes nothing', async () => {
    const { token, shop } = await newOwner('bad-channel');
    await http()
      .put(`/v1/shops/${shop.id}/channels`)
      .set(bearer(token))
      .send({ channels: [{ type: 'EITAA', value: 'good_id' }] })
      .expect(200);
    const res = await http()
      .put(`/v1/shops/${shop.id}/channels`)
      .set(bearer(token))
      .send({ channels: [{ type: 'WHATSAPP', value: '12345' }] })
      .expect(400);
    expect(res.body).toMatchObject({
      error: { code: 'CHANNEL_VALUE_INVALID', details: { fields: ['channels.0.value'] } },
    });
    expect(await db.messengerChannel.count({ where: { shopId: shop.id } })).toBe(1);
  });
});

describe('logo', () => {
  it('stores a PNG in public-media and exposes its URL; delete clears it', async () => {
    const { token, shop } = await newOwner('logo-shop');
    const res = await http()
      .post(`/v1/shops/${shop.id}/logo`)
      .set(bearer(token))
      .attach('file', PNG, 'logo.png')
      .expect(200);
    expect((res.body as Shop).logoUrl).toMatch(
      new RegExp(`/public-media/shops/${shop.id}/logo/[0-9a-f]{64}\\.png$`),
    );
    const cleared = await http().delete(`/v1/shops/${shop.id}/logo`).set(bearer(token)).expect(200);
    expect((cleared.body as Shop).logoUrl).toBeNull();
  });

  it('rejects files that are not PNG, JPEG or WebP (by content) and files over the limit', async () => {
    const { token, shop } = await newOwner('bad-logo');
    const fake = await http()
      .post(`/v1/shops/${shop.id}/logo`)
      .set(bearer(token))
      .attach('file', Buffer.from('<svg/>'), { filename: 'x.png', contentType: 'image/png' })
      .expect(400);
    expect(fake.body).toMatchObject({ error: { code: 'LOGO_INVALID' } });
    const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
    const tooBig = await http()
      .post(`/v1/shops/${shop.id}/logo`)
      .set(bearer(token))
      .attach('file', big, 'big.png')
      .expect(413);
    expect(tooBig.body).toMatchObject({ error: { code: 'LOGO_TOO_LARGE' } });
  });
});
