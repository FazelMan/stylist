import { PrivateGallery } from '../../src/modules/admin/private-gallery';
import { createHash } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { betaOptions } from '@stylist/contracts';
import type { Env } from '../../src/config/env';
import {
  PrivateBetaController,
  PrivateOwnerGuard,
} from '../../src/modules/admin/private-beta.controller';
import { PlatformRoleGuard } from '../../src/modules/admin/admin.guards';

describe('private beta access', () => {
  const env = {
    PRIVATE_BETA_OWNER_SHA256: createHash('sha256').update('owner').digest('hex'),
  } as Env;
  const ctx = (sub: string) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ auth: { sub }, body: { owner: 'owner' } }) }),
    }) as ExecutionContext;
  it('denies a second admin, a forged body, or an unset owner', () => {
    expect(new PrivateOwnerGuard(env).canActivate(ctx('owner'))).toBe(true);
    expect(() => new PrivateOwnerGuard(env).canActivate(ctx('another-admin'))).toThrow();
    expect(() => new PrivateOwnerGuard({} as Env).canActivate(ctx('owner'))).toThrow();
  });
  it('requires a live admin session before owner verification for every handler', () => {
    for (const name of [
      'gallery',
      'openStyle',
      'keep',
      'forget',
      'access',
      'prepare',
      'state',
      'upload',
      'feedback',
      'clear',
    ] as const) {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        Reflect.get(PrivateBetaController.prototype, name),
      ) as unknown[];
      expect(guards.slice(-2)).toEqual([PlatformRoleGuard, PrivateOwnerGuard]);
    }
  });
  it('does not accept free text, unknown models, duplicates or missing consent', () => {
    const base = {
      mode: 'tryon',
      models: ['nano-banana-3'],
      height: 170,
      category: 'top.shirt',
      consent: true,
    };
    expect(betaOptions.safeParse(base).success).toBe(true);
    for (const extra of [
      { models: ['other'] },
      { models: ['nano-banana-3', 'nano-banana-3'] },
      { prompt: 'x' },
      { consent: false },
      { height: -1 },
    ])
      expect(betaOptions.safeParse({ ...base, ...extra }).success).toBe(false);
  });
});

describe('refused try-on shown for review', () => {
  it('can never be kept in the album', async () => {
    const controller = new PrivateBetaController({
      PRIVATE_BETA_OWNER_SHA256: 'a'.repeat(64),
    } as Env);
    const id = '00000000-0000-4000-8000-000000000002';
    const row = {
      model: 'nano-banana-3' as const,
      status: 'quality',
      cents: 3,
      seconds: 30,
      face: 0.61,
      color: 1.2,
      image: 'data:image/webp;base64,AA==',
      review_only: true as const,
    };
    controller.state = () =>
      Promise.resolve({ remaining: 30, cap: 30, day: 'd', status: 'done', id, results: [row] });
    await expect(controller.keep({ id, index: 0 })).rejects.toThrow();
  });
});

describe('private fitting library', () => {
  it('encrypts photos, isolates users, detects tampering and supports deletion', async () => {
    const { mkdtemp, readFile, writeFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { randomBytes } = await import('node:crypto');
    const root = await mkdtemp(tmpdir() + '/fitting-');
    try {
      const key = root + '/key';
      await writeFile(key, randomBytes(32));
      const a = new PrivateGallery('a'.repeat(64), root, key);
      const b = new PrivateGallery('b'.repeat(64), root, key);
      const image = 'data:image/jpeg;base64,ZmFrZQ==';
      await a.save('portrait', 'original', image);
      expect(await a.list()).toEqual([{ id: 'portrait', label: 'original', image }]);
      expect(await b.list()).toEqual([]);
      await expect(a.save('portrait', 'duplicate', image)).rejects.toThrow();
      await expect(a.remove('../key')).rejects.toThrow();
      const file = root + '/' + 'a'.repeat(64) + '-portrait.bin';
      const bytes = await readFile(file);
      expect(bytes.includes('base64')).toBe(false);
      bytes[12] = (bytes[12] ?? 0) ^ 1;
      await writeFile(file, bytes);
      await expect(a.read('portrait')).rejects.toThrow();
      await a.remove('portrait');
      expect(await a.list()).toEqual([]);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
