import { REFRESH_COOKIE } from '@stylist/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type TestApp, startApp } from './app';

const PHONE_INPUT = '۰۹۱۲۱۱۱۲۲۳۳';
const PHONE = '+989121112233';

function refreshCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
  if (!cookie) throw new Error('no refresh cookie');
  return cookie;
}
const cookiePair = (setCookie: string) => setCookie.split(';')[0] ?? '';

describe('auth flow (Postgres + Redis)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startApp();
  });
  afterAll(async () => {
    await t.app.close();
  });
  beforeEach(async () => {
    await t.flushRedis();
  });
  const http = () => request(t.app.getHttpServer());

  async function login(): Promise<{ accessToken: string; cookie: string }> {
    await http().post('/v1/auth/otp/request').send({ phone: PHONE_INPUT }).expect(204);
    const res = await http()
      .post('/v1/auth/otp/verify')
      .send({ phone: PHONE, code: t.lastCode(PHONE) })
      .expect(200);
    return {
      accessToken: (res.body as { accessToken: string }).accessToken,
      cookie: refreshCookie(res),
    };
  }

  it('health reports database and redis up', async () => {
    const res = await http().get('/v1/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', checks: { database: 'up', redis: 'up' } });
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('logs in with OTP, sets a secure refresh cookie and returns /v1/me', async () => {
    const { accessToken, cookie } = await login();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\/v1\/auth/);
    const me = await http().get('/v1/me').set('Authorization', `Bearer ${accessToken}`).expect(200);
    expect(me.body).toMatchObject({ phone: PHONE, platformRole: 'USER', name: null });
  });

  it('second login reuses the same user', async () => {
    const a = await login();
    await t.flushRedis();
    const b = await login();
    const meA = await http().get('/v1/me').set('Authorization', `Bearer ${a.accessToken}`);
    const meB = await http().get('/v1/me').set('Authorization', `Bearer ${b.accessToken}`);
    expect((meA.body as { id: string }).id).toBe((meB.body as { id: string }).id);
  });

  it('rejects /v1/me without a token, with a Persian error envelope', async () => {
    const res = await http().get('/v1/me').expect(401);
    expect(res.body).toMatchObject({ error: { code: 'AUTH_REQUIRED' } });
    expect((res.body as { error: { message: string; requestId: string } }).error.message).toMatch(
      /[؀-ۿ]/,
    );
    expect((res.body as { error: { requestId: string } }).error.requestId).toBeTruthy();
  });

  it('rejects a wrong code with OTP_INVALID and an invalid phone with PHONE_INVALID', async () => {
    await http().post('/v1/auth/otp/request').send({ phone: PHONE }).expect(204);
    const wrong = t.lastCode(PHONE) === '000000' ? '111111' : '000000';
    const res = await http()
      .post('/v1/auth/otp/verify')
      .send({ phone: PHONE, code: wrong })
      .expect(400);
    expect(res.body).toMatchObject({ error: { code: 'OTP_INVALID' } });
    const bad = await http().post('/v1/auth/otp/request').send({ phone: '12345' }).expect(400);
    expect(bad.body).toMatchObject({ error: { code: 'PHONE_INVALID' } });
  });

  it('refresh rotates the cookie; reusing the old one revokes the family', async () => {
    const { cookie } = await login();
    const r1 = await http().post('/v1/auth/refresh').set('Cookie', cookiePair(cookie)).expect(200);
    const rotated = refreshCookie(r1);
    expect(cookiePair(rotated)).not.toBe(cookiePair(cookie));
    await http().post('/v1/auth/refresh').set('Cookie', cookiePair(cookie)).expect(401);
    // Theft detection: the newer token of the same family no longer works either.
    await http().post('/v1/auth/refresh').set('Cookie', cookiePair(rotated)).expect(401);
  });

  it('logout revokes the refresh token and clears the cookie', async () => {
    const { cookie } = await login();
    const out = await http().post('/v1/auth/logout').set('Cookie', cookiePair(cookie)).expect(204);
    expect(refreshCookie(out)).toMatch(/Expires=Thu, 01 Jan 1970/);
    const res = await http().post('/v1/auth/refresh').set('Cookie', cookiePair(cookie)).expect(401);
    expect(res.body).toMatchObject({ error: { code: 'AUTH_SESSION_INVALID' } });
  });

  it('exposes the dev SMS outbox outside production', async () => {
    await http().post('/v1/auth/otp/request').send({ phone: PHONE }).expect(204);
    const res = await http().get('/v1/dev/sms-outbox').query({ phone: '09121112233' }).expect(200);
    expect((res.body as { messages: { code: string }[] }).messages[0]?.code).toMatch(/^\d{6}$/);
  });
});
