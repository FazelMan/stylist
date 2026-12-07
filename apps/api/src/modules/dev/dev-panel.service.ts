import { Inject, Injectable } from '@nestjs/common';
import { type DevShopRole, type DevState, normalizeIranMobile } from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { AdminAuthService } from '../admin';
import { UsersService } from '../auth';
import { MembersService, ShopsService } from '../shops';

/** The dev test shop, and the placeholder owner that keeps it owned when the tester is not. */
export const DEV_SHOP_SLUG = 'dev-panel';
const DEV_SHOP_NAME = 'فروشگاه آزمایشی پنل dev';
const PLACEHOLDER_OWNER_PHONE = '+989990000001';

/**
 * Dev panel (ADR 0023). Development only: DevModule is not loaded when NODE_ENV=production, and
 * every call checks the caller's phone against DEV_PANEL_PHONES. Each change goes through the
 * public service of its module and is audited there.
 */
@Injectable()
export class DevPanelService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(MembersService) private readonly members: MembersService,
    @Inject(AdminAuthService) private readonly admin: AdminAuthService,
  ) {}

  allowedPhones(): string[] {
    return this.env.DEV_PANEL_PHONES.flatMap((p) => {
      const e164 = normalizeIranMobile(p);
      return e164 ? [e164] : [];
    });
  }

  /** The caller, if their phone is on the list; DEV_PANEL_FORBIDDEN otherwise. */
  private async tester(userId: string) {
    const user = await this.users.getById(userId);
    if (!this.allowedPhones().includes(user.phone)) throw new DomainError('DEV_PANEL_FORBIDDEN');
    return user;
  }

  private async devShop() {
    const existing = await this.shops.findBySlug(DEV_SHOP_SLUG);
    if (existing) return existing;
    const owner = await this.users.findOrCreateByPhone(PLACEHOLDER_OWNER_PHONE);
    const created = await this.shops.create(owner.id, { name: DEV_SHOP_NAME, slug: DEV_SHOP_SLUG });
    return created;
  }

  async state(userId: string): Promise<DevState> {
    const user = await this.tester(userId);
    const shop = await this.devShop();
    const myRole = (await this.members.roleOf(shop.id, user.id)) ?? 'NONE';
    const status = await this.admin.status(user.id);
    const mine = await this.shops.mine(user.id);
    return {
      phone: user.phone,
      platformRole: status.role,
      totpEnrolled: status.enrolled,
      shop: { id: shop.id, slug: shop.slug, name: shop.name, status: shop.status, myRole },
      otherShops: mine
        .filter((s) => s.id !== shop.id)
        .map((s) => ({ id: s.id, slug: s.slug, name: s.name, role: s.role })),
    };
  }

  async setPlatformRole(
    userId: string,
    role: 'USER' | 'SUPPORT' | 'SUPER_ADMIN',
  ): Promise<DevState> {
    await this.tester(userId);
    // Same path as the server CLI (audited ADMIN_ROLE_CHANGED); never available in production.
    if ((await this.admin.role(userId)) !== role) await this.admin.setRole(userId, role, userId);
    return this.state(userId);
  }

  async setShopRole(userId: string, role: DevShopRole): Promise<DevState> {
    await this.tester(userId);
    const shop = await this.devShop();
    await this.members.devSetOwnRole(shop.id, userId, role === 'NONE' ? null : role);
    return this.state(userId);
  }

  async totp(userId: string): Promise<{ code: string; secondsLeft: number }> {
    const user = await this.tester(userId);
    return this.admin.devTotpCode(user.id, user.phone);
  }
}
