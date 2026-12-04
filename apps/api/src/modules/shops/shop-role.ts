import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
  UseGuards,
  applyDecorators,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ShopRoleName } from '@stylist/contracts';
import type { Request } from 'express';
import { DomainError } from '../../common/domain-error';
import { type AccessClaims, AuthGuard } from '../auth';
import { MembersService } from './members.service';

export const SHOP_ROLE_KEY = 'stylist:shopRole';

/** OWNER ⊃ EDITOR ⊃ VIEWER (docs/04 roles). */
const RANK: Record<ShopRoleName, number> = { VIEWER: 1, EDITOR: 2, OWNER: 3 };

export interface ShopAccess {
  shopId: string;
  userId: string;
  role: ShopRoleName;
}

type ShopRequest = Request & { auth?: AccessClaims; shopAccess?: ShopAccess };

/**
 * Every seller route (`/v1/shops/:shopId/...`) carries this decorator (docs/04; checked by the
 * critical test tenant-endpoints). `minimum` is the lowest role allowed.
 */
export const ShopRole = (minimum: ShopRoleName) =>
  applyDecorators(SetMetadata(SHOP_ROLE_KEY, minimum), UseGuards(AuthGuard, ShopRoleGuard));

/**
 * Resolves the caller's membership in `:shopId`. A non-member gets SHOP_NOT_FOUND, so a shop's
 * existence is not revealed; a member below the required role gets SHOP_FORBIDDEN.
 */
@Injectable()
export class ShopRoleGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(MembersService) private readonly members: MembersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const minimum = this.reflector.get<ShopRoleName | undefined>(
      SHOP_ROLE_KEY,
      context.getHandler(),
    );
    if (!minimum) throw new Error('ShopRoleGuard used without @ShopRole');
    const req = context.switchToHttp().getRequest<ShopRequest>();
    if (!req.auth) throw new DomainError('AUTH_REQUIRED');
    const shopId = req.params.shopId;
    if (typeof shopId !== 'string' || !shopId) throw new DomainError('SHOP_NOT_FOUND');
    const role = await this.members.roleOf(shopId, req.auth.sub);
    if (!role) throw new DomainError('SHOP_NOT_FOUND');
    if (RANK[role] < RANK[minimum]) throw new DomainError('SHOP_FORBIDDEN');
    req.shopAccess = { shopId, userId: req.auth.sub, role };
    return true;
  }
}

/** The caller's verified access to `:shopId` (use on routes with @ShopRole). */
export const CurrentShop = createParamDecorator((_: unknown, ctx: ExecutionContext): ShopAccess => {
  const access = ctx.switchToHttp().getRequest<ShopRequest>().shopAccess;
  if (!access) throw new DomainError('SHOP_NOT_FOUND');
  return access;
});
