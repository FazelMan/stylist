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
}
