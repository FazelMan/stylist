import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_COOKIE_PATH,
  type AdminAuthStatus,
  type AdminEnroll,
  type AdminMe,
  adminLoginBody,
  stepUpBody,
} from '@stylist/contracts';
import type { CookieOptions, Request, Response } from 'express';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { ENV, type Env } from '../../config/env';
import { type AccessClaims, CurrentAuth, UsersService } from '../auth';
import { AdminAuthService, BETA_DEVICE_SECONDS } from './admin-auth.service';
import { requestMeta } from './admin-http';
import {
  BetaDeviceAllowed,
  AdminPreSession,
  AdminRead,
  SuperAdminOnly,
  adminSessionToken,
} from './admin.guards';

/** Console session (docs/07 §6, Q139) and TOTP step-up for SUPER_ADMIN (Q113). */
@Controller('v1/admin/auth')
export class AdminAuthController {
  constructor(
    @Inject(AdminAuthService) private readonly admin: AdminAuthService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get('status')
  @AdminPreSession()
  status(@CurrentAuth() auth: AccessClaims, @Req() req: Request): Promise<AdminAuthStatus> {
    return this.admin.status(auth.sub, adminSessionToken(req));
  }

  /** First login only: a new TOTP secret, confirmed by the first login code (Q139). */
  @Post('enroll')
  @HttpCode(200)
  @AdminPreSession()
  async enroll(@CurrentAuth() auth: AccessClaims): Promise<AdminEnroll> {
    const user = await this.users.getById(auth.sub);
    return this.admin.beginEnroll(auth.sub, user.name ?? user.id);
  }

  @Post('login')
  @HttpCode(200)
  @AdminPreSession()
  async login(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(adminLoginBody)) body: z.output<typeof adminLoginBody>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AdminMe> {
    const { token, me } = await this.admin.login(
      auth.sub,
      body.code,
      requestMeta(req),
      body.rememberBeta,
    );
    // ADR 0083: the cookie lives as long as the session (one month), not just the browser.
    res.cookie(ADMIN_SESSION_COOKIE, token, {
      ...this.cookieOptions(),
      maxAge:
        (body.rememberBeta ? BETA_DEVICE_SECONDS : this.env.ADMIN_SESSION_IDLE_SECONDS) * 1000,
    });
    return me;
  }

  @Post('logout')
  @HttpCode(200)
  @AdminRead()
  @BetaDeviceAllowed()
  async logout(
    @CurrentAuth() auth: AccessClaims,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ ok: true }> {
    await this.admin.logout(adminSessionToken(req), auth.sub, requestMeta(req));
    res.clearCookie(ADMIN_SESSION_COOKIE, this.cookieOptions());
    return { ok: true };
  }

  @Get('me')
  @AdminRead()
  me(@CurrentAuth() auth: AccessClaims): Promise<AdminMe> {
    return this.admin.me(auth.sub);
  }

  @Post('step-up')
  @HttpCode(200)
  @SuperAdminOnly()
  async stepUp(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(stepUpBody)) body: z.output<typeof stepUpBody>,
  ) {
    return this.admin.stepUp(auth.sub, body.code);
  }

  /** Session cookie: HttpOnly, strict same-site, only sent to /v1/admin; Redis holds the timeout. */
  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'strict',
      path: ADMIN_SESSION_COOKIE_PATH,
    };
  }
}
