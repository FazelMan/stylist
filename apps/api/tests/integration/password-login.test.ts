import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AdminAuthService } from '../../src/modules/admin';
import { PasswordService, UsersService } from '../../src/modules/auth';
import { type TestApp, startApp } from './app';

// ADR 0049: password login for platform staff only.
const STAFF = '+989121230001';
const BUYER = '+989121230002';
const DEMOTED = '+989121230003';
const PASSWORD = 'a-long-staff-password-۱۴۰۵';

describe('staff password login (Postgres + Redis)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const login = (phone: string, password: string) =>
    http().post('/v1/auth/password/login').send({ phone, password });

  beforeAll(async () => {
    t = await startApp();
    const users = t.app.get(UsersService);
    const roles = t.app.get(AdminAuthService);
    const passwords = t.app.get(PasswordService);
    const staff = await users.findOrCreateByPhone(STAFF);
    await roles.setRole(staff.id, 'SUPER_ADMIN', null);
    await passwords.set(staff.id, PASSWORD);
    const demoted = await users.findOrCreateByPhone(DEMOTED);
    await roles.setRole(demoted.id, 'SUPPORT', null);
    await passwords.set(demoted.id, PASSWORD);
    await roles.setRole(demoted.id, 'USER', null);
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

  it('gives one error for a wrong password, a buyer, a demoted user and an unknown phone', async () => {
    for (const [phone, password] of [
      [STAFF, 'wrong-password-here'],
      [BUYER, PASSWORD],
      [DEMOTED, PASSWORD],
      ['+989121230009', PASSWORD],
    ] as const) {
      const res = await login(phone, password).expect(401);
      expect(res.body).toMatchObject({ error: { code: 'PASSWORD_LOGIN_INVALID' } });
    }
  });

  it('locks a phone after five failures, even for the right password', async () => {
    for (let i = 0; i < 5; i++) await login(STAFF, `wrong-password-${i}`).expect(401);
    const res = await login(STAFF, PASSWORD).expect(429);
    expect(res.body).toMatchObject({ error: { code: 'PASSWORD_LOGIN_LOCKED' } });
  });

  it('refuses a password for a non-staff user and one shorter than 12 characters', async () => {
    const passwords = t.app.get(PasswordService);
    const users = t.app.get(UsersService);
    const buyer = await users.findOrCreateByPhone(BUYER);
    await expect(passwords.set(buyer.id, PASSWORD)).rejects.toThrow(/SUPPORT or SUPER_ADMIN/);
    const staff = await users.findOrCreateByPhone(STAFF);
    await expect(passwords.set(staff.id, 'short')).rejects.toThrow(/12/);
  });
});
