import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { Prisma } from '@stylist/db';
import { describe, expect, it, vi } from 'vitest';
import { IdempotencyService } from '../../src/infra/idempotency.service';
import type { PrismaService } from '../../src/infra/prisma.service';
import { CreditsService } from '../../src/modules/credits/credits.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import type { UsersService } from '../../src/modules/auth/users.service';
import { MediaService, sniffImageType } from '../../src/modules/media/media.service';
import { MemoryPublicStorage } from '../../src/modules/media/storage';
import { ChannelsService } from '../../src/modules/shops/channels.service';
import { MembersService } from '../../src/modules/shops/members.service';
import { ShopRoleGuard, type ShopAccess } from '../../src/modules/shops/shop-role';
import { ShopsService } from '../../src/modules/shops/shops.service';
import { testEnv } from '../helpers/env';
import { MemoryRedis } from '../helpers/memory-redis';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
const owner: ShopAccess = { shopId: 's1', userId: 'owner', role: 'OWNER' };

describe('MediaService', () => {
  const env = testEnv({ LOGO_MAX_BYTES: '16' });

  it('sniffs PNG, JPEG and WebP from content, not from the name', () => {
    expect(sniffImageType(PNG)).toBe('image/png');
    expect(sniffImageType(JPEG)).toBe('image/jpeg');
    expect(sniffImageType(WEBP)).toBe('image/webp');
    expect(sniffImageType(Buffer.from('<svg xmlns="..."/>'))).toBeNull();
    expect(sniffImageType(Buffer.alloc(0))).toBeNull();
  });

  it('stores a logo under a content-addressed key and builds its public URL', async () => {
    const storage = new MemoryPublicStorage();
    const media = new MediaService(env, storage);
    const key = await media.putShopLogo('s1', PNG);
    expect(key).toMatch(/^shops\/s1\/logo\/[0-9a-f]{64}\.png$/);
    expect(storage.objects.get(key)?.contentType).toBe('image/png');
    expect(media.publicUrl(key)).toBe(`http://localhost:9000/public-media/${key}`);
    expect(media.publicUrl(null)).toBeNull();
  });

  it('rejects non-images and files over LOGO_MAX_BYTES before storing', async () => {
    const storage = new MemoryPublicStorage();
    const media = new MediaService(env, storage);
    await expect(media.putShopLogo('s1', Buffer.from('GIF89a'))).rejects.toMatchObject({
      code: 'LOGO_INVALID',
    });
    await expect(
      media.putShopLogo('s1', Buffer.concat([PNG, Buffer.alloc(16)])),
    ).rejects.toMatchObject({ code: 'LOGO_TOO_LARGE' });
    expect(storage.objects.size).toBe(0);
  });
});

describe('IdempotencyService', () => {
  const make = () => new IdempotencyService(new MemoryRedis(), testEnv());

  it('runs once per key and replays the stored result for the same body', async () => {
    const svc = make();
    const fn = vi.fn(() => Promise.resolve({ id: 'shop1' }));
    await expect(svc.run('scope', 'k1', { a: 1 }, fn)).resolves.toEqual({ id: 'shop1' });
    await expect(svc.run('scope', 'k1', { a: 1 }, fn)).resolves.toEqual({ id: 'shop1' });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('rejects the same key with another body, or while the first call still runs', async () => {
    const svc = make();
    await svc.run('scope', 'k1', { a: 1 }, () => Promise.resolve(1));
    await expect(svc.run('scope', 'k1', { a: 2 }, () => Promise.resolve(2))).rejects.toMatchObject({
      code: 'IDEMPOTENCY_CONFLICT',
    });
    let release: () => void = () => undefined;
    const slow = svc.run(
      'scope',
      'k2',
      {},
      () =>
        new Promise<number>((r) => {
          release = () => {
            r(1);
          };
        }),
    );
    await expect(svc.run('scope', 'k2', {}, () => Promise.resolve(2))).rejects.toMatchObject({
      code: 'IDEMPOTENCY_CONFLICT',
    });
    release();
    await expect(slow).resolves.toBe(1);
  });

  it('frees the key when the call fails, runs without a key, and scopes keys', async () => {
    const svc = make();
    await expect(
      svc.run('scope', 'k1', {}, () => Promise.reject(new Error('boom'))),
    ).rejects.toThrow('boom');
    await expect(svc.run('scope', 'k1', {}, () => Promise.resolve('ok'))).resolves.toBe('ok');
    const fn = vi.fn(() => Promise.resolve(1));
    await svc.run('scope', undefined, {}, fn);
    await svc.run('scope', undefined, {}, fn);
    expect(fn).toHaveBeenCalledTimes(2);
    await expect(svc.run('other-user', 'k1', {}, () => Promise.resolve('x'))).resolves.toBe('x');
  });

  it('rejects malformed keys', async () => {
    await expect(make().run('s', 'bad key!', {}, () => Promise.resolve(1))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });
});

describe('ShopRoleGuard', () => {
  function context(params: Record<string, string>, auth: { sub: string } | undefined) {
    const req: Record<string, unknown> = { params, auth };
    const ctx = {
      getHandler: () => () => undefined,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    return { ctx, req };
  }
  const guard = (minimum: string | undefined, role: string | null) =>
    new ShopRoleGuard(
      { get: () => minimum } as unknown as Reflector,
      { roleOf: () => Promise.resolve(role) } as unknown as MembersService,
    );

  it('lets a member with at least the required role through and records the access', async () => {
    const { ctx, req } = context({ shopId: 's1' }, { sub: 'u1' });
    await expect(guard('EDITOR', 'OWNER').canActivate(ctx)).resolves.toBe(true);
    expect(req.shopAccess).toEqual({ shopId: 's1', userId: 'u1', role: 'OWNER' });
  });

  it('hides shops from non-members (404) and forbids lower roles (403)', async () => {
    await expect(
      guard('VIEWER', null).canActivate(context({ shopId: 's1' }, { sub: 'u1' }).ctx),
    ).rejects.toMatchObject({ code: 'SHOP_NOT_FOUND' });
    await expect(
      guard('OWNER', 'EDITOR').canActivate(context({ shopId: 's1' }, { sub: 'u1' }).ctx),
    ).rejects.toMatchObject({ code: 'SHOP_FORBIDDEN' });
    await expect(
      guard('EDITOR', 'VIEWER').canActivate(context({ shopId: 's1' }, { sub: 'u1' }).ctx),
    ).rejects.toMatchObject({ code: 'SHOP_FORBIDDEN' });
  });

  it('requires authentication, a shopId and the @ShopRole metadata', async () => {
    await expect(
      guard('VIEWER', 'OWNER').canActivate(context({ shopId: 's1' }, undefined).ctx),
    ).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    await expect(
      guard('VIEWER', 'OWNER').canActivate(context({}, { sub: 'u1' }).ctx),
    ).rejects.toMatchObject({ code: 'SHOP_NOT_FOUND' });
    await expect(
      guard(undefined, 'OWNER').canActivate(context({ shopId: 's1' }, { sub: 'u1' }).ctx),
    ).rejects.toThrow(/without @ShopRole/);
  });
});

/** In-memory tx with the few tables the shop services touch; forShop records the shop. */
function fakeDb() {
  const members = new Map<string, { role: string }>();
  const channels: {
    shopId: string;
    id: string;
    type: string;
    value: string;
    enabled: boolean;
    position: number;
  }[] = [];
  const audit: Record<string, unknown>[] = [];
  const scoped: string[] = [];
  const key = (w: { shopId_userId: { shopId: string; userId: string } }) =>
    `${w.shopId_userId.shopId}/${w.shopId_userId.userId}`;
  const tx = {
    shopMember: {
      findUnique: ({ where }: { where: { shopId_userId: { shopId: string; userId: string } } }) =>
        Promise.resolve(members.get(key(where)) ?? null),
      upsert: ({ where, update }: { where: never; update: { role: string } }) => {
        members.set(key(where), { role: update.role });
        return Promise.resolve();
      },
      delete: ({ where }: { where: never }) => {
        members.delete(key(where));
        return Promise.resolve();
      },
    },
    messengerChannel: {
      deleteMany: ({ where }: { where: { shopId: string } }) => {
        for (let i = channels.length - 1; i >= 0; i--) {
          if (channels[i]?.shopId === where.shopId) channels.splice(i, 1);
        }
        return Promise.resolve();
      },
      createMany: ({ data }: { data: (typeof channels)[number][] }) => {
        data.forEach((d, i) => channels.push({ ...d, id: `c${i}` }));
        return Promise.resolve();
      },
      findMany: ({ where }: { where: { shopId: string } }) =>
        Promise.resolve(
          channels
            .filter((c) => c.shopId === where.shopId)
            .sort((a, b) => a.position - b.position)
            .map(({ id, type, value, enabled, position }) => ({
              id,
              type,
              value,
              enabled,
              position,
            })),
        ),
    },
    auditLog: {
      create: ({ data }: { data: Record<string, unknown> }) => {
        audit.push(data);
        return Promise.resolve();
      },
    },
  };
  const prisma = {
    client: tx,
    forShop: <T>(shopId: string, fn: (t: typeof tx) => Promise<T>) => {
      scoped.push(shopId);
      return fn(tx);
    },
  } as unknown as PrismaService;
  return { members, channels, audit, scoped, prisma };
}

describe('MembersService', () => {
  const ids = new Map<string, string>();
  const users = {
    findOrCreateByPhone: (phone: string) => {
      if (!ids.has(phone)) ids.set(phone, `user${ids.size + 1}`);
      return Promise.resolve({ id: ids.get(phone), phone, name: null, platformRole: 'USER' });
    },
  } as unknown as UsersService;

  it('adds, re-roles and removes members inside the shop scope, auditing each change', async () => {
    const db = fakeDb();
    const svc = new MembersService(db.prisma, users, new AuditService(db.prisma));
    const added = await svc.invite(owner, '+989121112233', 'EDITOR');
    expect(added).toEqual({
      userId: 'user1',
      phone: '+989121112233',
      name: null,
      role: 'EDITOR',
    });
    await svc.invite(owner, '+989121112233', 'EDITOR'); // no change → no audit
    await svc.invite(owner, '+989121112233', 'VIEWER');
    await svc.remove(owner, 'user1');
    expect(db.audit.map((a) => a.action)).toEqual([
      'MEMBER_ADDED',
      'MEMBER_ROLE_CHANGED',
      'MEMBER_REMOVED',
    ]);
    expect(JSON.stringify(db.audit)).not.toContain('9121112233"');
    expect(new Set(db.scoped)).toEqual(new Set(['s1']));
  });

  it('protects the owner and reports unknown members', async () => {
    const db = fakeDb();
    db.members.set('s1/user2', { role: 'OWNER' });
    const svc = new MembersService(db.prisma, users, new AuditService(db.prisma));
    await expect(svc.invite(owner, '+989120000000', 'VIEWER')).rejects.toMatchObject({
      code: 'MEMBER_OWNER_IMMUTABLE',
    });
    await expect(svc.remove(owner, 'user2')).rejects.toMatchObject({
      code: 'MEMBER_OWNER_IMMUTABLE',
    });
    await expect(svc.remove(owner, 'ghost')).rejects.toMatchObject({ code: 'MEMBER_NOT_FOUND' });
  });
});

describe('ChannelsService', () => {
  it('replaces the list in order and adds chat links', async () => {
    const db = fakeDb();
    const svc = new ChannelsService(db.prisma);
    await svc.replace('s1', [{ type: 'PHONE', value: '982188776655', enabled: true }]);
    const out = await svc.replace('s1', [
      { type: 'WHATSAPP', value: '989121234567', enabled: true },
      { type: 'INSTAGRAM', value: 'my.shop', enabled: false },
    ]);
    expect(out.map((c) => [c.type, c.position, c.link])).toEqual([
      ['WHATSAPP', 0, 'https://wa.me/989121234567'],
      ['INSTAGRAM', 1, 'https://instagram.com/my.shop'],
    ]);
    expect(await svc.replace('s1', [])).toEqual([]);
    expect(db.scoped.every((s) => s === 's1')).toBe(true);
  });
});

describe('ShopsService', () => {
  const media = new MediaService(testEnv(), new MemoryPublicStorage());

  it('maps a duplicate slug from the database to SHOP_SLUG_TAKEN', async () => {
    const conflict = new Prisma.PrismaClientKnownRequestError('dup', {
      code: 'P2002',
      clientVersion: 'x',
      meta: { target: ['slug'] },
    });
    const prisma = {
      client: { $transaction: () => Promise.reject(conflict) },
    } as unknown as PrismaService;
    const svc = new ShopsService(
      prisma,
      new AuditService(prisma),
      media,
      new CreditsService(prisma, new AuditService(prisma)),
      { track: () => Promise.resolve(), trackClient: () => Promise.resolve(0) } as never,
    );
    await expect(svc.create('u1', { name: 'x', slug: 'abc' })).rejects.toMatchObject({
      code: 'SHOP_SLUG_TAKEN',
    });
  });

  it('slugAvailability: free, taken with free suggestions, reserved, invalid', async () => {
    const used = new Set(['taken', 'taken-shop']);
    const prisma = {
      client: {
        shop: {
          count: ({ where }: { where: { slug: string } }) =>
            Promise.resolve(used.has(where.slug) ? 1 : 0),
          findMany: ({ where }: { where: { slug: { in: string[] } } }) =>
            Promise.resolve(where.slug.in.filter((s) => used.has(s)).map((slug) => ({ slug }))),
        },
      },
    } as unknown as PrismaService;
    const svc = new ShopsService(
      prisma,
      new AuditService(prisma),
      media,
      new CreditsService(prisma, new AuditService(prisma)),
      { track: () => Promise.resolve(), trackClient: () => Promise.resolve(0) } as never,
    );
    expect(await svc.slugAvailability(' Free-One ')).toEqual({
      slug: 'free-one',
      available: true,
      suggestions: [],
    });
    const taken = await svc.slugAvailability('taken');
    expect(taken).toMatchObject({ available: false, reason: 'SHOP_SLUG_TAKEN' });
    expect(taken.suggestions).not.toContain('taken-shop');
    expect(taken.suggestions.length).toBeGreaterThan(0);
    expect(await svc.slugAvailability('admin')).toMatchObject({ reason: 'SHOP_SLUG_RESERVED' });
    expect(await svc.slugAvailability('a_b')).toEqual({
      slug: 'a_b',
      available: false,
      reason: 'SHOP_SLUG_INVALID',
      suggestions: [],
    });
  });
});
