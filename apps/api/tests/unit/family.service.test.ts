// M4.6 (ADR 0041): FamilyService rules with fakes — no self-invite, at most FAMILY_MAX_LINKS,
// one pair once in either direction, only the invited phone accepts, and looks only on an
// accepted link.
import { FAMILY_MAX_LINKS } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../../src/infra/prisma.service';
import type { AuditService } from '../../src/modules/audit';
import type { UsersService } from '../../src/modules/auth';
import type { ClosetService } from '../../src/modules/closet';
import { FamilyService } from '../../src/modules/closet/family.service';

const ME = { id: 'u1', phone: '+989121110001', name: 'سارا', platformRole: 'USER' };

function make(links: Record<string, unknown>[] = [], others: Record<string, typeof ME> = {}) {
  const created: unknown[] = [];
  const db = {
    familyLink: {
      findMany: () => Promise.resolve(links),
      findFirst: () => Promise.resolve(null),
      create: ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return Promise.resolve({
          id: 'l-new',
          inviteeId: null,
          acceptedAt: null,
          createdAt: new Date('2026-12-13T10:00:00Z'),
          ...data,
        });
      },
      updateMany: () => Promise.resolve({ count: 0 }),
    },
  };
  const users = {
    getById: (id: string) => Promise.resolve(id === ME.id ? ME : (others[id] ?? ME)),
    findByPhone: (phone: string) =>
      Promise.resolve(Object.values(others).find((o) => o.phone === phone) ?? null),
  };
  const service = new FamilyService(
    { client: db } as unknown as PrismaService,
    users as unknown as UsersService,
    { assertOn: () => Promise.resolve() } as unknown as ClosetService,
    { record: () => Promise.resolve() } as unknown as AuditService,
  );
  return { service, created };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (err) {
    return (err as { code?: string }).code;
  }
  return 'NO_ERROR';
};

describe('FamilyService (M4.6)', () => {
  it('invites by phone and shows only the last 4 digits until accepted', async () => {
    const { service, created } = make();
    const link = await service.invite(ME.id, '+989121110002', 'PARTNER');
    expect(created).toEqual([
      { inviterId: ME.id, inviteePhone: '+989121110002', relation: 'PARTNER' },
    ]);
    expect(link).toMatchObject({ status: 'PENDING', direction: 'OUTGOING', other: '…0002' });
  });

  it('refuses oneself, a pair that is already linked either way, and more than the limit', async () => {
    expect(await code(make().service.invite(ME.id, ME.phone, 'FAMILY'))).toBe('FAMILY_SELF');
    const them = { id: 'u2', phone: '+989121110002', name: 'رضا', platformRole: 'USER' };
    const theyInvitedMe = make(
      [{ id: 'l1', inviterId: 'u2', inviteePhone: ME.phone, inviteeId: null, relation: 'FAMILY' }],
      { u2: them },
    );
    expect(await code(theyInvitedMe.service.invite(ME.id, them.phone, 'FAMILY'))).toBe(
      'FAMILY_ALREADY_LINKED',
    );
    const full = make(
      Array.from({ length: FAMILY_MAX_LINKS }, (_, i) => ({
        id: `l${String(i)}`,
        inviterId: ME.id,
        inviteePhone: `+98912000000${String(i)}`,
      })),
    );
    expect(await code(full.service.invite(ME.id, '+989121119999', 'FAMILY'))).toBe('FAMILY_LIMIT');
  });

  it('accepts only an invite to my own phone, and coordinates only an accepted link', async () => {
    const { service } = make();
    expect(await code(service.accept(ME.id, 'l1'))).toBe('FAMILY_LINK_NOT_FOUND');
    expect(await code(service.coordinate(ME.id, 'l1', 'CASUAL'))).toBe('FAMILY_LINK_NOT_FOUND');
  });
});
