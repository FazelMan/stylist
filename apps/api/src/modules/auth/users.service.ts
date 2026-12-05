import { Inject, Injectable } from '@nestjs/common';
import type { Me } from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';

/** Platform users (owned by the auth module). Users are created on first OTP login. */
@Injectable()
export class UsersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findOrCreateByPhone(phone: string): Promise<Me> {
    return this.prisma.client.user.upsert({
      where: { phone },
      create: { phone },
      update: {},
      select: { id: true, phone: true, name: true, platformRole: true },
    });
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
