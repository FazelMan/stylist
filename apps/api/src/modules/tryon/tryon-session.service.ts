import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { TRYON_SESSION_COOKIE } from '@stylist/contracts';
import type { CookieOptions, Request, Response } from 'express';
import { readTryonSession, signTryonSession } from '../../common/tryon-cookie';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * The shopper's try-on session (M1.9): a signed, HttpOnly cookie holding a ShopperSession id.
 * No login, no personal data: the row keeps only an HMAC of the IP (docs/02). The cookie is the
 * only key to the session's photos and results.
 */
@Injectable()
export class TryonSessionService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  private get db() {
    return this.prisma.unscoped('shopper sessions are not tenant data (one cookie, many shops)');
  }

  private sign(id: string): string {
    return signTryonSession(id, this.env.OTP_HMAC_SECRET);
  }

  /** The session id of a valid cookie, else null (never trusted without its signature). */
  read(req: Request): string | null {
    return readTryonSession(req, this.env.OTP_HMAC_SECRET);
  }

  /** The existing session, or a new one with its cookie set. */
  async ensure(req: Request, res: Response): Promise<string> {
    const current = this.read(req);
    if (current) {
      const row = await this.db.shopperSession.findUnique({
        where: { id: current },
        select: { id: true },
      });
      if (row) return row.id;
    }
    const ipHash = createHmac('sha256', this.env.OTP_HMAC_SECRET)
      .update(`ip:${req.ip ?? 'unknown'}`)
      .digest('hex');
    const row = await this.db.shopperSession.create({ data: { ipHash }, select: { id: true } });
    res.cookie(TRYON_SESSION_COOKIE, `${row.id}.${this.sign(row.id)}`, this.cookieOptions());
    return row.id;
  }

  /**
   * M3.5: the session of one end user of a platform-API key (a derived id, no cookie). The
   * integrator states the end user's consent on its own site; it is recorded like a widget
   * consent. No IP or personal data: the hash marks the session as an API one.
   */
  async ensureApi(sessionId: string): Promise<void> {
    const now = new Date();
    await this.db.shopperSession.upsert({
      where: { id: sessionId },
      create: { id: sessionId, ipHash: 'api', consentAt: now },
      update: {},
    });
    await this.consent(sessionId);
  }

  /** The session of the request; TRYON_SESSION_REQUIRED is raised by the caller when null. */
  async consented(sessionId: string): Promise<boolean> {
    const row = await this.db.shopperSession.findUnique({
      where: { id: sessionId },
      select: { consentAt: true },
    });
    return row?.consentAt != null;
  }

  async consent(sessionId: string): Promise<void> {
    await this.db.shopperSession.updateMany({
      where: { id: sessionId, consentAt: null },
      data: { consentAt: new Date() },
    });
  }

  /**
   * In production (HTTPS) the widget runs in an iframe on the seller's site, so the cookie is
   * SameSite=None; Secure. Without HTTPS (development) it is Lax.
   */
  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: this.env.COOKIE_SECURE ? 'none' : 'lax',
      path: '/v1/',
      maxAge: MAX_AGE_MS,
    };
  }
}
