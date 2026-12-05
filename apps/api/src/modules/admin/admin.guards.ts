import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
  UseGuards,
  applyDecorators,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { DomainError } from '../../common/domain-error';
import { type AccessClaims, AuthGuard } from '../auth';
import { AdminAuthService, type PlatformRoleName } from './admin-auth.service';

const ROLE_KEY = 'stylist:platformRole';
const STEP_UP_KEY = 'stylist:stepUp';
const RANK: Record<PlatformRoleName, number> = { USER: 0, SUPPORT: 1, SUPER_ADMIN: 2 };

type AdminRequest = Request & { auth?: AccessClaims };

/** Reads need SUPPORT; changes need SUPER_ADMIN plus a fresh TOTP step-up (docs/07 §6). */
export const AdminRead = () =>
  applyDecorators(SetMetadata(ROLE_KEY, 'SUPPORT'), UseGuards(AuthGuard, PlatformRoleGuard));
export const AdminChange = () =>
  applyDecorators(
    SetMetadata(ROLE_KEY, 'SUPER_ADMIN'),
    SetMetadata(STEP_UP_KEY, true),
    UseGuards(AuthGuard, PlatformRoleGuard),
  );
/** SUPER_ADMIN without step-up (the step-up route itself). */
export const SuperAdminOnly = () =>
  applyDecorators(SetMetadata(ROLE_KEY, 'SUPER_ADMIN'), UseGuards(AuthGuard, PlatformRoleGuard));

/**
 * The role is read from the database on each request, never from the token, so a removed role
 * takes effect at once. Then, for changes: step-up and the per-minute limit.
 */
@Injectable()
export class PlatformRoleGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AdminAuthService) private readonly admin: AdminAuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const minimum = this.reflector.get<PlatformRoleName | undefined>(
      ROLE_KEY,
      context.getHandler(),
    );
    if (!minimum) throw new Error('PlatformRoleGuard used without a role');
    const req = context.switchToHttp().getRequest<AdminRequest>();
    if (!req.auth) throw new DomainError('AUTH_REQUIRED');
    const role = await this.admin.role(req.auth.sub);
    if (!role || RANK[role] < RANK[minimum]) throw new DomainError('PLATFORM_FORBIDDEN');
    if (this.reflector.get<boolean | undefined>(STEP_UP_KEY, context.getHandler())) {
      if (!(await this.admin.hasStepUp(req.auth.sub))) throw new DomainError('STEP_UP_REQUIRED');
      await this.admin.countMutation(req.auth.sub);
    }
    return true;
  }
}
