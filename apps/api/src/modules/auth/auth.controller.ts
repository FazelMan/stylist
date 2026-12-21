import { randomBytes } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_COOKIE_PATH,
  REFRESH_COOKIE,
  REFRESH_COOKIE_PATH,
  authEndpoints,
  type Me,
  type ResponseOf,
} from '@stylist/contracts';
import type { CookieOptions, Request, Response } from 'express';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { ENV, type Env } from '../../config/env';
import { AuthGuard, CurrentAuth } from './auth.guard';
import { ImpersonationService } from './impersonation.service';
import { OtpService } from './otp.service';
import { PasswordService } from './password.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import {
  betaDeviceKey,
  fittingDigest,
  BETA_DEVICE_SECONDS,
  type IssuedRefresh,
  SessionService,
} from './session.service';
import { type AccessClaims, TokenService } from './token.service';
import { UsersService } from './users.service';

type AccessTokenResponse = ResponseOf<typeof authEndpoints.otpVerify>;

@Controller('v1')
export class AuthController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(OtpService) private readonly otp: OtpService,
    @Inject(PasswordService) private readonly passwords: PasswordService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(ImpersonationService) private readonly impersonation: ImpersonationService,
  ) {}

  @Post('auth/otp/request')
  @HttpCode(204)
  async requestOtp(
    @Body(new ZodBodyPipe(authEndpoints.otpRequest.request))
    body: z.output<typeof authEndpoints.otpRequest.request>,
    @Req() req: Request,
  ): Promise<void> {
    await this.otp.request(body.phone, req.ip ?? 'unknown');
  }

  @Post('auth/otp/verify')
  @HttpCode(200)
  async verifyOtp(
    @Body(new ZodBodyPipe(authEndpoints.otpVerify.request))
    body: z.output<typeof authEndpoints.otpVerify.request>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessTokenResponse> {
    await this.otp.verify(body.phone, body.code);
    const user = await this.users.findOrCreateByPhone(body.phone);
    const refresh = await this.sessions.issue(user.id);
    this.setRefreshCookie(res, refresh);
    return { accessToken: await this.tokens.sign({ sub: user.id, role: user.platformRole }) };
  }

  /** ADR 0054: every user with a password (ADR 0049 was staff only). */
  @Post('auth/password/login')
  @HttpCode(200)
  async passwordLogin(
    @Body(new ZodBodyPipe(authEndpoints.passwordLogin.request))
    body: z.output<typeof authEndpoints.passwordLogin.request>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessTokenResponse> {
    const user = await this.passwords.login(body.phone, body.password, req.ip ?? 'unknown');
    const refresh = await this.sessions.issue(user.id);
    // This bearer is limited to the owner's fitting room. It never has a console
    // session record, and cannot authorize account management or financial actions.
    if (
      user.platformRole === 'SUPER_ADMIN' &&
      this.env.PRIVATE_BETA_OWNER_SHA256 &&
      betaDeviceKey(user.id) === 'beta-device:' + this.env.PRIVATE_BETA_OWNER_SHA256
    ) {
      const fitting = 'fit.' + randomBytes(32).toString('base64url');
      await this.redis.set(
        betaDeviceKey(user.id),
        fittingDigest(fitting),
        'EX',
        BETA_DEVICE_SECONDS,
      );
      res.cookie(ADMIN_SESSION_COOKIE, fitting, {
        httpOnly: true,
        secure: this.env.COOKIE_SECURE,
        sameSite: 'strict',
        path: ADMIN_SESSION_COOKIE_PATH,
        maxAge: BETA_DEVICE_SECONDS * 1000,
      });
    }
    this.setRefreshCookie(res, refresh);
    return { accessToken: await this.tokens.sign({ sub: user.id, role: user.platformRole }) };
  }

  /**
   * ADR 0054: sets or replaces the password with an OTP code of the phone (also «forgot my
   * password»). A new phone becomes a user, as with OTP login. Every other session ends.
   */
  @Post('auth/password/set')
  @HttpCode(200)
  async passwordSet(
    @Body(new ZodBodyPipe(authEndpoints.passwordSet.request))
    body: z.output<typeof authEndpoints.passwordSet.request>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessTokenResponse> {
    // A staff phone's short password is refused before the code is used up.
    await this.passwords.assertStrongEnough(body.phone, body.password);
    await this.otp.verify(body.phone, body.code);
    const user = await this.users.findOrCreateByPhone(body.phone);
    await this.passwords.set(user.id, body.password);
    await this.sessions.revokeAll(user.id);
    await this.forgetBeta(user.id, res);
    const refresh = await this.sessions.issue(user.id);
    this.setRefreshCookie(res, refresh);
    return { accessToken: await this.tokens.sign({ sub: user.id, role: user.platformRole }) };
  }

  @Post('auth/refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessTokenResponse> {
    const token = this.readRefreshCookie(req);
    if (!token) throw new DomainError('AUTH_SESSION_INVALID');
    try {
      const refresh = await this.sessions.rotate(token);
      const user = await this.users.getById(refresh.userId);
      this.setRefreshCookie(res, refresh);
      return { accessToken: await this.tokens.sign({ sub: user.id, role: user.platformRole }) };
    } catch (err) {
      res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
      throw err;
    }
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const token = this.readRefreshCookie(req);
    const userId = token ? await this.sessions.revoke(token) : undefined;
    await this.forgetBeta(userId, res);
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  private async forgetBeta(userId: string | undefined, res: Response) {
    res.clearCookie(ADMIN_SESSION_COOKIE, {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'strict',
      path: ADMIN_SESSION_COOKIE_PATH,
    });
    if (
      userId &&
      this.env.PRIVATE_BETA_OWNER_SHA256 &&
      betaDeviceKey(userId) === 'beta-device:' + this.env.PRIVATE_BETA_OWNER_SHA256
    )
      await this.redis.del(betaDeviceKey(userId));
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async me(@CurrentAuth() auth: AccessClaims): Promise<Me> {
    const [me, impersonation] = await Promise.all([
      this.users.getById(auth.sub),
      this.impersonation.info(auth),
    ]);
    return impersonation ? { ...me, impersonation } : me;
  }

  /** ADR 0081: the admin leaves the user's account; the token stops working at once. */
  @Post('auth/impersonation/end')
  @HttpCode(204)
  @UseGuards(AuthGuard)
  async endImpersonation(@CurrentAuth() auth: AccessClaims, @Req() req: Request): Promise<void> {
    await this.impersonation.end(auth, { ip: req.ip, userAgent: req.headers['user-agent'] });
  }

  private readRefreshCookie(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const value = cookies?.[REFRESH_COOKIE];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'lax',
      path: REFRESH_COOKIE_PATH,
    };
  }

  private setRefreshCookie(res: Response, refresh: IssuedRefresh): void {
    res.cookie(REFRESH_COOKIE, refresh.token, {
      ...this.cookieOptions(),
      expires: refresh.expiresAt,
    });
  }
}
