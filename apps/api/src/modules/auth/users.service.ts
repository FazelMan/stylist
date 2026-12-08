import { Inject, Injectable } from '@nestjs/common';
import type { Me } from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { Prisma } from '@stylist/db';
import { PrismaService } from '../../infra/prisma.service';
import { CreditsService } from '../credits';

const ME_SELECT = { id: true, phone: true, name: true, platformRole: true } as const;
const ADMIN_USER_SELECT = {
  id: true,
  phone: true,
  name: true,
  platformRole: true,
  totpSecretEnc: true,
  createdAt: true,
} as const;

export interface AdminUserRow {
  id: string;
  phone: string;
  name: string | null;
  platformRole: 'USER' | 'SUPPORT' | 'SUPER_ADMIN';
  totpEnrolled: boolean;
  createdAt: string;
}

function adminUserRow(u: {
  id: string;
  phone: string;
  name: string | null;
  platformRole: 'USER' | 'SUPPORT' | 'SUPER_ADMIN';
  totpSecretEnc: string | null;
  createdAt: Date;
}): AdminUserRow {
  const { totpSecretEnc, createdAt, ...rest } = u;
  return { ...rest, totpEnrolled: totpSecretEnc !== null, createdAt: createdAt.toISOString() };
}

const toLatinDigits = (s: string) =>
  s
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

/** Platform users (owned by the auth module). Users are created on first OTP login. */
@Injectable()
export class UsersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CreditsService) private readonly credits: CreditsService,
  ) {}

  /**
   * M4.2: users who came back in [from, to): every visit refreshes the session, and each refresh
   * is a new `auth_sessions` row. Ids only.
   */
  async activeUserIds(from: Date, to: Date): Promise<Set<string>> {
    const rows = await this.prisma.client.authSession.findMany({
      where: { createdAt: { gte: from, lt: to } },
      select: { userId: true },
      distinct: ['userId'],
    });
    return new Set(rows.map((r) => r.userId));
  }

  /** The user with this phone; a new user gets the USER_CREATED welcome grant if enabled (Q142). */
  async findOrCreateByPhone(phone: string): Promise<Me> {
    const found = await this.prisma.client.user.findUnique({ where: { phone }, select: ME_SELECT });
    if (found) return found;
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { phone }, select: ME_SELECT });
        await this.credits.applyAutoGrant(tx, 'USER_CREATED', { userId: user.id });
        return user;
      });
    } catch (err) {
      // Two first logins at once: the other one created the user.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return this.prisma.client.user.findUniqueOrThrow({ where: { phone }, select: ME_SELECT });
      }
      throw err;
    }
  }

  /** Phones of these users (SMS notices). */
  async phonesOf(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.client.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, phone: true },
    });
    return new Map(rows.map((r) => [r.id, r.phone]));
  }

  // ---------- central console (M1.11; guarded by the admin module) ----------

  /** Users by phone (any part of it, Persian digits ok), name or id; newest first. */
  async adminSearch(q: {
    q?: string | undefined;
    role?: 'USER' | 'SUPPORT' | 'SUPER_ADMIN' | undefined;
    cursor?: string | undefined;
    limit?: number | undefined;
  }): Promise<{ items: AdminUserRow[]; nextCursor: string | null }> {
    const limit = Math.min(Math.max(q.limit ?? 50, 1), 100);
    const text = q.q?.trim();
    const digits = text ? toLatinDigits(text).replace(/\D/g, '') : '';
    // 0912… and +98912… both match: search on the part after the leading 0 / 98.
    const phonePart = digits.replace(/^(98|0)/, '');
    const rows = await this.prisma.client.user.findMany({
      where: {
        ...(q.role ? { platformRole: q.role } : {}),
        ...(text
          ? {
              OR: [
                { id: text },
                { name: { contains: text, mode: 'insensitive' } },
                ...(phonePart.length >= 3 ? [{ phone: { contains: phonePart } }] : []),
              ],
            }
          : {}),
      },
      select: ADMIN_USER_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    return {
      items: page.map(adminUserRow),
      nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
    };
  }

  async adminGet(id: string): Promise<AdminUserRow> {
    const user = await this.prisma.client.user.findUnique({
      where: { id },
      select: ADMIN_USER_SELECT,
    });
    if (!user) throw new DomainError('NOT_FOUND');
    return adminUserRow(user);
  }

  /** User id of each E.164 phone that exists (CSV batch rows). */
  async idsByPhones(phones: string[]): Promise<Map<string, string>> {
    if (phones.length === 0) return new Map();
    const rows = await this.prisma.client.user.findMany({
      where: { phone: { in: phones } },
      select: { id: true, phone: true },
    });
    return new Map(rows.map((r) => [r.phone, r.id]));
  }

  /** Users for a batch grant filter; active = signed in (a session issued) since `activeSince`. */
  async idsForBatch(f: {
    createdFrom?: Date;
    createdTo?: Date;
    activeSince?: Date;
  }): Promise<string[]> {
    const rows = await this.prisma.client.user.findMany({
      where: {
        ...(f.createdFrom || f.createdTo
          ? {
              createdAt: {
                ...(f.createdFrom ? { gte: f.createdFrom } : {}),
                ...(f.createdTo ? { lt: f.createdTo } : {}),
              },
            }
          : {}),
        ...(f.activeSince ? { sessions: { some: { createdAt: { gte: f.activeSince } } } } : {}),
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => r.id);
  }

  /** Ids of every user with this platform role (admin alerts). */
  async idsWithRole(role: 'SUPPORT' | 'SUPER_ADMIN'): Promise<string[]> {
    const rows = await this.prisma.client.user.findMany({
      where: { platformRole: role },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async getById(id: string): Promise<Me> {
    const user = await this.prisma.client.user.findUnique({
      where: { id },
      select: { id: true, phone: true, name: true, platformRole: true },
    });
    if (!user) throw new DomainError('AUTH_REQUIRED');
    return user;
  }

  /** Platform role, read from the database on every admin request (docs/07 §6). */
  async platformRole(id: string): Promise<'USER' | 'SUPPORT' | 'SUPER_ADMIN' | null> {
    const user = await this.prisma.client.user.findUnique({
      where: { id },
      select: { platformRole: true },
    });
    return user?.platformRole ?? null;
  }

  /** Which of these user ids exist (admin credits checks recipients, docs/07 §5). */
  async existingIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await this.prisma.client.user.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    return new Set(rows.map((r) => r.id));
  }

  async findByPhone(phone: string): Promise<Me | null> {
    return this.prisma.client.user.findUnique({
      where: { phone },
      select: { id: true, phone: true, name: true, platformRole: true },
    });
  }

  /** Admin CLI only (Q113). */
  async setPlatformRole(id: string, role: 'USER' | 'SUPPORT' | 'SUPER_ADMIN'): Promise<void> {
    await this.prisma.client.user.update({ where: { id }, data: { platformRole: role } });
  }

  /** Encrypted TOTP secret (admin step-up; Q113), or null when not enrolled. */
  async totpSecretEnc(id: string): Promise<string | null> {
    const user = await this.prisma.client.user.findUnique({
      where: { id },
      select: { totpSecretEnc: true },
    });
    return user?.totpSecretEnc ?? null;
  }

  async setTotpSecretEnc(id: string, enc: string): Promise<void> {
    await this.prisma.client.user.update({ where: { id }, data: { totpSecretEnc: enc } });
  }
}
