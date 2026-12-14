import { REFRESH_COOKIE } from '@stylist/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AdminAuthService } from '../../src/modules/admin';
import { PasswordService, UsersService } from '../../src/modules/auth';
import { type TestApp, startApp } from './app';

// ADR 0054: every user may log in with OTP or a fixed password (ADR 0049 was staff only); a
// password is set or replaced only with an SMS code of the same phone.
const STAFF = '+989121230001';
const BUYER = '+989121230002';
const NEWCOMER = '+989121230004';
const PASSWORD = 'a-long-staff-password-۱۴۰۵';
const BUYER_PASSWORD = 'buyer-pass';

describe('password login and set (Postgres + Redis)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const login = (phone: string, password: string) =>
    http().post('/v1/auth/password/login').send({ phone, password });
  const codeFor = async (phone: string) => {
    await http().post('/v1/auth/otp/request').send({ phone }).expect(204);
    return t.lastCode(phone);
  };
  const set = (phone: string, code: string, password: string) =>
    http().post('/v1/auth/password/set').send({ phone, code, password });

  beforeAll(async () => {
    t = await startApp();
    const users = t.app.get(UsersService);
    const roles = t.app.get(AdminAuthService);
    const passwords = t.app.get(PasswordService);
    const staff = await users.findOrCreateByPhone(STAFF);
    await roles.setRole(staff.id, 'SUPER_ADMIN', null);
    await passwords.set(staff.id, PASSWORD);
    await users.findOrCreateByPhone(BUYER);
  });
  afterAll(async () => {
    await t.app.close();
  });
  beforeEach(async () => {
    await t.flushRedis();
  });

  it('logs a staff member in with the right password', async () => {
    const res = await login('09121230001', PASSWORD).expect(200);
    const token = (res.body as { accessToken: string }).accessToken;
    expect(res.headers['set-cookie']).toBeTruthy();
    const me = await http().get('/v1/me').set('Authorization', `Bearer ${token}`).expect(200);
    expect(me.body).toMatchObject({ phone: STAFF, platformRole: 'SUPER_ADMIN' });
  });

  it('gives one error for a wrong password, a user without a password and an unknown phone', async () => {
    for (const [phone, password] of [
      [STAFF, 'wrong-password-here'],
      [BUYER, PASSWORD],
      ['+989121230009', PASSWORD],
    ] as const) {
      const res = await login(phone, password).expect(401);
      expect(res.body).toMatchObject({ error: { code: 'PASSWORD_LOGIN_INVALID' } });
    }
  });

  it('a buyer sets a password with an SMS code, is logged in, and logs in with it later; other sessions end', async () => {
    // An earlier OTP session of the buyer.
    const otpCode = await codeFor(BUYER);
    const first = await http()
      .post('/v1/auth/otp/verify')
      .send({ phone: BUYER, code: otpCode })
      .expect(200);
    const raw = first.headers['set-cookie'] as unknown as string[] | undefined;
    const oldCookie = (raw?.find((c) => c.startsWith(`${REFRESH_COOKIE}=`)) ?? '').split(';')[0];

    const code = await codeFor(BUYER);
    const res = await set(BUYER, code, BUYER_PASSWORD).expect(200);
    expect((res.body as { accessToken: string }).accessToken).toBeTruthy();
    // The code is used up.
    await set(BUYER, code, BUYER_PASSWORD).expect(400);
    // The session from before the new password no longer refreshes.
    await http()
      .post('/v1/auth/refresh')
      .set('Cookie', oldCookie ?? '')
      .expect(401);
    await login(BUYER, BUYER_PASSWORD).expect(200);
  });

  it('a new phone becomes a user with a password, as with OTP login', async () => {
    await set(NEWCOMER, await codeFor(NEWCOMER), 'newcomer-1').expect(200);
    await login(NEWCOMER, 'newcomer-1').expect(200);
  });

  it('refuses a wrong code, a short password, and a staff password under 12 characters without using the code', async () => {
    const code = await codeFor(STAFF);
    const wrong = code === '000000' ? '111111' : '000000';
    expect((await set(STAFF, wrong, 'long-enough-pass').expect(400)).body).toMatchObject({
      error: { code: 'OTP_INVALID' },
    });
    expect((await set(STAFF, code, 'short').expect(400)).body).toMatchObject({
      error: { code: 'PASSWORD_WEAK' },
    });
    expect((await set(STAFF, code, 'only-11-chr').expect(400)).body).toMatchObject({
      error: { code: 'PASSWORD_WEAK' },
    });
    // The code is still good after the refusals above.
    await set(STAFF, code, 'staff-password-twelve').expect(200);
    await login(STAFF, 'staff-password-twelve').expect(200);
  });

  it('locks a phone after five failures, even for the right password; a new password lifts the lock', async () => {
    for (let i = 0; i < 5; i++) await login(BUYER, `wrong-password-${i}`).expect(401);
    const res = await login(BUYER, BUYER_PASSWORD).expect(429);
    expect(res.body).toMatchObject({ error: { code: 'PASSWORD_LOGIN_LOCKED' } });
    await set(BUYER, await codeFor(BUYER), 'buyer-pass-2').expect(200);
    await login(BUYER, 'buyer-pass-2').expect(200);
  });
});
