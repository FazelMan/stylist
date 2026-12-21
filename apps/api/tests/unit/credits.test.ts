import { describe, expect, it, vi } from 'vitest';
import type { PrismaService, TenantTx } from '../../src/infra/prisma.service';
import { AdminAuthService } from '../../src/modules/admin/admin-auth.service';
import {
  base32,
  decryptSecret,
  encryptSecret,
  hotp,
  totp,
  verifyTotp,
} from '../../src/modules/admin/totp';
import type { AuditService } from '../../src/modules/audit/audit.service';
import type { UsersService } from '../../src/modules/auth/users.service';
import { FakeGateway } from '../../src/modules/billing/payment-gateway';
import { CreditsService } from '../../src/modules/credits/credits.service';
import { tehranDayStart } from '../../src/modules/jobs/jobs.service';
import { testEnv } from '../helpers/env';
import { MemoryRedis } from '../helpers/memory-redis';

// RFC 6238 appendix B (SHA1 key "12345678901234567890"); authenticators use the last 6 digits.
const RFC_KEY = Buffer.from('12345678901234567890');
const RFC_VECTORS: [number, string][] = [
  [59, '94287082'],
  [1_111_111_109, '07081804'],
  [1_111_111_111, '14050471'],
  [1_234_567_890, '89005924'],
  [2_000_000_000, '69279037'],
  [20_000_000_000, '65353130'],
];

describe('TOTP (RFC 6238, decision Q113)', () => {
  it.each(RFC_VECTORS)('at %i s the code is the last 6 digits of %s', (seconds, eight) => {
    expect(totp(RFC_KEY, seconds * 1000)).toBe(eight.slice(2));
  });

  it('accepts one step of clock drift either side, nothing further', () => {
    const at = 1_234_567_890_000;
    const step = BigInt(Math.floor(at / 30_000));
    expect(verifyTotp(RFC_KEY, hotp(RFC_KEY, step - 1n), at)).toBe(step - 1n);
    expect(verifyTotp(RFC_KEY, hotp(RFC_KEY, step + 1n), at)).toBe(step + 1n);
    expect(verifyTotp(RFC_KEY, hotp(RFC_KEY, step + 2n), at)).toBeNull();
    expect(verifyTotp(RFC_KEY, 'abcdef', at)).toBeNull();
  });

  it('base32 follows RFC 4648 (no padding)', () => {
    expect(base32(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32(RFC_KEY)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it('the stored secret is encrypted and only the right key opens it', () => {
    const stored = encryptSecret(RFC_KEY, 'k'.repeat(40));
    expect(stored).not.toContain(RFC_KEY.toString('base64'));
    expect(decryptSecret(stored, 'k'.repeat(40))).toEqual(RFC_KEY);
    expect(() => decryptSecret(stored, 'x'.repeat(40))).toThrow();
  });

  it('step-up: a code works once; a wrong code or no enrollment is refused', async () => {
    const env = testEnv({ TOTP_ENC_KEY: 'e'.repeat(40) });
    let stored: string | null = null;
    const users = {
      totpSecretEnc: () => Promise.resolve(stored),
      setTotpSecretEnc: (_: string, enc: string) => {
        stored = enc;
        return Promise.resolve();
      },
    } as unknown as UsersService;
    const audit = { record: vi.fn(() => Promise.resolve()) } as unknown as AuditService;
    const redis = new MemoryRedis();
    const admin = new AdminAuthService(users, redis, audit, env);
    await expect(admin.stepUp('u1', '123456')).rejects.toMatchObject({ code: 'TOTP_NOT_ENROLLED' });
    const { secret, uri } = await admin.enroll('u1', 'u1');
    expect(uri).toMatch(/^otpauth:\/\/totp\/.*secret=[A-Z2-7]+&issuer=Stylist/);
    expect(await admin.hasStepUp('u1')).toBe(false);
    await expect(admin.stepUp('u1', '000000')).rejects.toMatchObject({ code: 'TOTP_INVALID' });
    const code = totp(secret);
    await admin.stepUp('u1', code);
    expect(await admin.hasStepUp('u1')).toBe(true);
    await expect(admin.stepUp('u1', code)).rejects.toMatchObject({ code: 'TOTP_INVALID' });
  });
});

describe('FakeGateway (decision Q117)', () => {
  const gateway = () => new FakeGateway(new MemoryRedis(), testEnv());
  const open = (g: FakeGateway) =>
    g.create({
      paymentId: 'p1',
      amountRial: 4_900_000n,
      callbackUrl: 'http://site/v1/payments/callback/fake',
    });

  it('verifies only a completed payment of the stored amount', async () => {
    const g = gateway();
    const { authority, redirectUrl } = await open(g);
    expect(redirectUrl).toMatch(new RegExp(`/pay/fake/${authority}$`));
    expect(await g.verify({ authority, amountRial: 4_900_000n })).toEqual({
      ok: false,
      reason: 'NOT_PAID',
    });
    const { callbackUrl } = await g.complete(authority, 'OK');
    expect(new URL(callbackUrl).searchParams.get('Status')).toBe('OK');
    expect(await g.verify({ authority, amountRial: 4_900_000n })).toMatchObject({ ok: true });
    expect(await g.verify({ authority, amountRial: 1n })).toEqual({
      ok: false,
      reason: 'AMOUNT_MISMATCH',
    });
  });

  it('a canceled payment stays canceled; unknown authorities are refused', async () => {
    const g = gateway();
    const { authority } = await open(g);
    await g.complete(authority, 'NOK');
    await g.complete(authority, 'OK');
    expect(await g.verify({ authority, amountRial: 4_900_000n })).toMatchObject({ ok: false });
    expect(await g.verify({ authority: 'Fdeadbeef', amountRial: 1n })).toEqual({
      ok: false,
      reason: 'UNKNOWN_AUTHORITY',
    });
    await expect(g.view('nope')).rejects.toMatchObject({ code: 'PAYMENT_NOT_FOUND' });
  });
});

describe('CreditsService.get inside a transaction', () => {
  it("reads the wallet on the caller's transaction, never a second pool connection", async () => {
    const row = { id: 'acc', ownerType: 'SHOP', balance: 394, reserved: 0, frozen: false };
    const unscoped = vi.fn(() => {
      throw new Error('main pool used inside a transaction');
    });
    const credits = new CreditsService({ unscoped } as unknown as PrismaService, null as never);
    const tx = { $queryRaw: vi.fn(() => Promise.resolve([row])) } as unknown as TenantTx;
    expect(await credits.get('acc', tx)).toBe(row);
    expect(unscoped).not.toHaveBeenCalled();
  });
});

describe('CreditsService.costFor (decision Q27)', () => {
  const service = (pct: number) => {
    const credits = new CreditsService(null as unknown as PrismaService, null as never);
    credits.provideDiscount(() => Promise.resolve(pct));
    return credits;
  };
  const tx = null as unknown as TenantTx;

  it('rounds the discounted cost up', async () => {
    expect(await service(10).costFor(tx, 'a', 7)).toBe(7);
    expect(await service(10).costFor(tx, 'a', 10)).toBe(9);
    expect(await service(5).costFor(tx, 'a', 4)).toBe(4);
    expect(await service(0).costFor(tx, 'a', 20)).toBe(20);
  });

  it('a free job stays free and a bad discount is clamped', async () => {
    expect(await service(10).costFor(tx, 'a', 0)).toBe(0);
    expect(await service(150).costFor(tx, 'a', 10)).toBe(0);
    expect(await service(-5).costFor(tx, 'a', 10)).toBe(10);
  });
});

describe('tehranDayStart (decision Q124)', () => {
  it('starts the day at 00:00 Tehran (UTC+3:30)', () => {
    expect(tehranDayStart(new Date('2026-12-05T10:00:00Z')).toISOString()).toBe(
      '2026-12-04T20:30:00.000Z',
    );
    // 21:00 UTC is already the next day in Tehran (00:30).
    expect(tehranDayStart(new Date('2026-12-05T21:00:00Z')).toISOString()).toBe(
      '2026-12-05T20:30:00.000Z',
    );
  });
});
