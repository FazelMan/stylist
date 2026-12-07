import { Inject, Injectable } from '@nestjs/common';
import type { MemberView, ShopRoleName } from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { AuditService } from '../audit';
import { UsersService } from '../auth';
import type { ShopAccess } from './shop-role';

const ROLE_ORDER: Record<ShopRoleName, number> = { OWNER: 0, EDITOR: 1, VIEWER: 2 };

/** Shop members (docs phase-1 M1.2 task 2; Decision Q53). */
@Injectable()
export class MembersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** The user's role in the shop, or null when not a member. */
  async roleOf(shopId: string, userId: string): Promise<ShopRoleName | null> {
    const member = await this.prisma.client.shopMember.findUnique({
      where: { shopId_userId: { shopId, userId } },
      select: { role: true },
    });
    return member?.role ?? null;
  }

  /** Owners of a shop (shop notifications go to each of them). */
  async ownerIds(shopId: string): Promise<string[]> {
    const rows = await this.prisma.client.shopMember.findMany({
      where: { shopId, role: 'OWNER' },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  /** Every shop the user belongs to, with the role (jobs routes, Decision Q87). */
  async rolesOf(userId: string): Promise<Map<string, ShopRoleName>> {
    const rows = await this.prisma
      .unscoped('the caller’s own memberships across shops (jobs routes, Q87)')
      .shopMember.findMany({ where: { userId }, select: { shopId: true, role: true } });
    return new Map(rows.map((r) => [r.shopId, r.role]));
  }

  /** Memberships of a user across shops (central console user page). */
  async shopsOf(userId: string): Promise<{ shopId: string; role: ShopRoleName }[]> {
    return [...(await this.rolesOf(userId))].map(([shopId, role]) => ({ shopId, role }));
  }

  async list(shopId: string): Promise<MemberView[]> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.shopMember.findMany({
        where: { shopId },
        select: { role: true, user: { select: { id: true, phone: true, name: true } } },
      }),
    );
    return rows
      .map((r) => ({ userId: r.user.id, phone: r.user.phone, name: r.user.name, role: r.role }))
      .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.phone.localeCompare(b.phone));
  }

  /**
   * Adds the user with this phone (created if they never logged in) or changes their role.
   * The owner can be neither re-invited nor demoted.
   */
  async invite(
    access: ShopAccess,
    phone: string,
    role: Exclude<ShopRoleName, 'OWNER'>,
  ): Promise<MemberView> {
    const user = await this.users.findOrCreateByPhone(phone);
    const { shopId } = access;
    await this.prisma.forShop(shopId, async (tx) => {
      const existing = await tx.shopMember.findUnique({
        where: { shopId_userId: { shopId, userId: user.id } },
        select: { role: true },
      });
      if (existing?.role === 'OWNER') throw new DomainError('MEMBER_OWNER_IMMUTABLE');
      if (existing?.role === role) return;
      await tx.shopMember.upsert({
        where: { shopId_userId: { shopId, userId: user.id } },
        create: { shopId, userId: user.id, role },
        update: { role },
      });
      await this.audit.record(
        {
          actorUserId: access.userId,
          shopId,
          action: existing ? 'MEMBER_ROLE_CHANGED' : 'MEMBER_ADDED',
          targetType: 'User',
          targetId: user.id,
          meta: existing ? { role, previousRole: existing.role } : { role },
        },
        tx,
      );
    });
    return { userId: user.id, phone: user.phone, name: user.name, role };
  }

  async remove(access: ShopAccess, userId: string): Promise<void> {
    const { shopId } = access;
    await this.prisma.forShop(shopId, async (tx) => {
      const existing = await tx.shopMember.findUnique({
        where: { shopId_userId: { shopId, userId } },
        select: { role: true },
      });
      if (!existing) throw new DomainError('MEMBER_NOT_FOUND');
      if (existing.role === 'OWNER') throw new DomainError('MEMBER_OWNER_IMMUTABLE');
      await tx.shopMember.delete({ where: { shopId_userId: { shopId, userId } } });
      await this.audit.record(
        {
          actorUserId: access.userId,
          shopId,
          action: 'MEMBER_REMOVED',
          targetType: 'User',
          targetId: userId,
          meta: { previousRole: existing.role },
        },
        tx,
      );
    });
  }

  /**
   * Dev panel only (ADR 0023; the dev module exists only outside production): sets the caller's
   * own role in the dev test shop to any role, OWNER included, or removes it (null). Audited.
   */
  async devSetOwnRole(shopId: string, userId: string, role: ShopRoleName | null): Promise<void> {
    await this.prisma.forShop(shopId, async (tx) => {
      const existing = await tx.shopMember.findUnique({
        where: { shopId_userId: { shopId, userId } },
        select: { role: true },
      });
      if ((existing?.role ?? null) === role) return;
      if (role === null) {
        await tx.shopMember.delete({ where: { shopId_userId: { shopId, userId } } });
      } else {
        await tx.shopMember.upsert({
          where: { shopId_userId: { shopId, userId } },
          create: { shopId, userId, role },
          update: { role },
        });
      }
      await this.audit.record(
        {
          actorUserId: userId,
          shopId,
          action: 'DEV_PANEL_SHOP_ROLE',
          targetType: 'User',
          targetId: userId,
          meta: { role, previousRole: existing?.role ?? null },
        },
        tx,
      );
    });
  }
}
