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
import { ADMIN_SESSION_COOKIE } from '@stylist/contracts';
import type { Request } from 'express';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { type AccessClaims, AuthGuard } from '../auth';
import { AdminAuthService, type PlatformRoleName } from './admin-auth.service';

export const PLATFORM_ROLE_KEY = 'stylist:platformRole';
const BETA_DEVICE_KEY = 'stylist:ownerBetaDevice';
export const BetaDeviceAllowed = () => SetMetadata(BETA_DEVICE_KEY, true);
const ROLE_KEY = PLATFORM_ROLE_KEY;
/** Marks a change route: SUPER_ADMIN and the per-minute limit (no step-up since ADR 0083). */
const STEP_UP_KEY = 'stylist:stepUp';
export const ADMIN_PRE_SESSION_KEY = 'stylist:adminPreSession';
const PRE_SESSION_KEY = ADMIN_PRE_SESSION_KEY;
const RANK: Record<PlatformRoleName, number> = { USER: 0, SUPPORT: 1, SUPER_ADMIN: 2 };

type AdminRequest = Request & { auth?: AccessClaims };

/** The console session token from its HttpOnly cookie (path /v1/admin). */
export function adminSessionToken(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[ADMIN_SESSION_COOKIE];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Reads need SUPPORT and a console session; changes need SUPER_ADMIN and count against the
 * per-minute limit. No step-up since ADR 0083 (owner request): two-factor is asked only at the
 * owner's console login.
 */
export const AdminRead = () =>
  applyDecorators(SetMetadata(ROLE_KEY, 'SUPPORT'), UseGuards(AuthGuard, PlatformRoleGuard));
export const AdminChange = () =>
  applyDecorators(
    SetMetadata(ROLE_KEY, 'SUPER_ADMIN'),
    SetMetadata(STEP_UP_KEY, true),
    UseGuards(AuthGuard, PlatformRoleGuard),
  );
/** SUPER_ADMIN with a console session, outside the per-minute change limit. */
export const SuperAdminOnly = () =>
  applyDecorators(SetMetadata(ROLE_KEY, 'SUPER_ADMIN'), UseGuards(AuthGuard, PlatformRoleGuard));
/** SUPPORT or above, before the console session exists (status, enroll, login). */
export const AdminPreSession = () =>
  applyDecorators(
    SetMetadata(ROLE_KEY, 'SUPPORT'),
    SetMetadata(PRE_SESSION_KEY, true),
    UseGuards(AuthGuard, PlatformRoleGuard),
  );

/**
 * Every /v1/admin route (docs/07 §6): optional IP allowlist, platform role read from the database
 * on each request (never from the token, so a removed role takes effect at once), a live console
 * session of the same user (one-month idle timeout, ADR 0083), then for changes the per-minute
 * limit.
 */
@Injectable()
export class PlatformRoleGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AdminAuthService) private readonly admin: AdminAuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    const minimum = this.reflector.get<PlatformRoleName | undefined>(ROLE_KEY, handler);
    if (!minimum) throw new Error('PlatformRoleGuard used without a role');
    const req = context.switchToHttp().getRequest<AdminRequest>();
    const allow = this.env.ADMIN_IP_ALLOWLIST;
    if (allow.length > 0 && !allow.includes(normalizeIp(req.ip))) {
      throw new DomainError('ADMIN_IP_FORBIDDEN');
    }
    if (!req.auth) throw new DomainError('AUTH_REQUIRED');
    const userId = req.auth.sub;
    const role = await this.admin.role(userId);
    if (!role || RANK[role] < RANK[minimum]) throw new DomainError('PLATFORM_FORBIDDEN');
    if (!this.reflector.get<boolean | undefined>(PRE_SESSION_KEY, handler)) {
      const token = adminSessionToken(req);
      const beta =
        role === 'SUPER_ADMIN' &&
        this.reflector.get<boolean | undefined>(BETA_DEVICE_KEY, handler) === true &&
        !!(await this.admin.betaUntil(token, userId));
      if (!beta && !(await this.admin.touchSession(token, userId))) {
        throw new DomainError('ADMIN_SESSION_REQUIRED');
      }
    }
    if (this.reflector.get<boolean | undefined>(STEP_UP_KEY, handler)) {
      await this.admin.countMutation(userId);
    }
    return true;
  }
}

/** `::ffff:10.0.0.1` (IPv4 seen through an IPv6 socket) compares as `10.0.0.1`. */
function normalizeIp(ip: string | undefined): string {
  if (!ip) return '';
  return ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip;
}
