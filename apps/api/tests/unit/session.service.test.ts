import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../src/infra/prisma.service';
import { SessionService } from '../../src/modules/auth/session.service';
import { testEnv } from '../helpers/env';

interface Row {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedBy: string | null;
}

/** Minimal in-memory authSession table for unit tests (integration tests use Postgres). */
function fakePrisma() {
  const rows: Row[] = [];
  let seq = 0;
  const authSession = {
    create: vi.fn(({ data }: { data: Omit<Row, 'id' | 'revokedAt' | 'replacedBy'> }) => {
      const row: Row = { id: `s${++seq}`, revokedAt: null, replacedBy: null, ...data };
      rows.push(row);
      return Promise.resolve(row);
    }),
    findUnique: vi.fn(({ where }: { where: { tokenHash: string } }) =>
      Promise.resolve(rows.find((r) => r.tokenHash === where.tokenHash) ?? null),
    ),
    update: vi.fn(({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
      const row = rows.find((r) => r.id === where.id);
      if (row) Object.assign(row, data);
      return Promise.resolve(row);
    }),
    updateMany: vi.fn(
      ({
        where,
        data,
      }: {
        where: { id?: string; familyId?: string; revokedAt: null };
        data: Partial<Row>;
      }) => {
        const hit = rows.filter(
          (r) =>
            r.revokedAt === null &&
            (where.id === undefined || r.id === where.id) &&
            (where.familyId === undefined || r.familyId === where.familyId),
        );
        for (const r of hit) Object.assign(r, data);
        return Promise.resolve({ count: hit.length });
      },
    ),
  };
  const client = {
    authSession,
    $transaction: <T>(fn: (tx: { authSession: typeof authSession }) => Promise<T>) =>
      fn({ authSession }),
  };
  return { rows, prisma: { client } as unknown as PrismaService };
}

describe('SessionService', () => {
  it('stores only a hash of the refresh token, valid for 30 days', async () => {
    const { rows, prisma } = fakePrisma();
    const sessions = new SessionService(testEnv(), prisma);
    const now = new Date('2026-12-04T00:00:00Z');
    const issued = await sessions.issue('u1', undefined, now);
    expect(rows[0]?.tokenHash).not.toBe(issued.token);
    expect(rows[0]?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(issued.expiresAt.toISOString()).toBe('2027-01-03T00:00:00.000Z');
  });

  it('rotates the token and keeps the family', async () => {
    const { rows, prisma } = fakePrisma();
    const sessions = new SessionService(testEnv(), prisma);
    const first = await sessions.issue('u1');
    const second = await sessions.rotate(first.token);
    expect(second.token).not.toBe(first.token);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.revokedAt).not.toBeNull();
    expect(rows[0]?.replacedBy).toBe(rows[1]?.id);
    expect(rows[1]?.familyId).toBe(rows[0]?.familyId);
  });

  it('tolerates reuse of a just-rotated token within the grace window (two tabs)', async () => {
    const { rows, prisma } = fakePrisma();
    const sessions = new SessionService(testEnv(), prisma);
    const t0 = new Date('2026-12-04T00:00:00Z');
    const first = await sessions.issue('u1', undefined, t0);
    const second = await sessions.rotate(first.token, t0);
    const third = await sessions.rotate(first.token, new Date(t0.getTime() + 10_000));
    expect(third.token).not.toBe(second.token);
    expect(new Set(rows.map((r) => r.familyId)).size).toBe(1);
    // Both clients keep working.
    const later = new Date(t0.getTime() + 11_000);
    await expect(sessions.rotate(second.token, later)).resolves.toBeDefined();
    await expect(sessions.rotate(third.token, later)).resolves.toBeDefined();
  });

  it('revokes the whole family when a rotated token is reused after the grace window', async () => {
    const { rows, prisma } = fakePrisma();
    const sessions = new SessionService(testEnv(), prisma);
    const t0 = new Date('2026-12-04T00:00:00Z');
    const first = await sessions.issue('u1', undefined, t0);
    const second = await sessions.rotate(first.token, t0);
    await expect(
      sessions.rotate(first.token, new Date(t0.getTime() + 10_001)),
    ).rejects.toMatchObject({ code: 'AUTH_SESSION_INVALID' });
    expect(rows.every((r) => r.revokedAt !== null)).toBe(true);
    await expect(
      sessions.rotate(second.token, new Date(t0.getTime() + 10_002)),
    ).rejects.toMatchObject({ code: 'AUTH_SESSION_INVALID' });
  });

  it('never accepts a logged-out token, even within the grace window', async () => {
    const { prisma } = fakePrisma();
    const sessions = new SessionService(testEnv(), prisma);
    const issued = await sessions.issue('u1');
    await sessions.revoke(issued.token);
    await expect(sessions.rotate(issued.token)).rejects.toMatchObject({
      code: 'AUTH_SESSION_INVALID',
    });
  });

  it('rejects unknown and expired tokens', async () => {
    const { prisma } = fakePrisma();
    const sessions = new SessionService(testEnv(), prisma);
    await expect(sessions.rotate('nope')).rejects.toMatchObject({ code: 'AUTH_SESSION_INVALID' });
    const t0 = new Date('2026-12-04T00:00:00Z');
    const issued = await sessions.issue('u1', undefined, t0);
    await expect(
      sessions.rotate(issued.token, new Date('2027-01-03T00:00:01Z')),
    ).rejects.toMatchObject({
      code: 'AUTH_SESSION_INVALID',
    });
  });

  it('logout revokes the family', async () => {
    const { rows, prisma } = fakePrisma();
    const sessions = new SessionService(testEnv(), prisma);
    const issued = await sessions.issue('u1');
    await sessions.revoke(issued.token);
    expect(rows[0]?.revokedAt).not.toBeNull();
    await expect(sessions.rotate(issued.token)).rejects.toMatchObject({
      code: 'AUTH_SESSION_INVALID',
    });
  });
});
