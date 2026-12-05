// M1.11 part 1: in-app notifications (Q141, ADR 0015) and the USER_CREATED welcome grant (Q142).
import type { NotificationList } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { SettingsService } from '../../src/infra/settings.service';
import { FakeSmsProvider } from '../../src/modules/auth';
import { CreditsScheduler } from '../../src/modules/billing/credits.scheduler';
import { CreditsService } from '../../src/modules/credits';
import { NotificationsService } from '../../src/modules/notifications';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let phone = 9_500_000;
const http = () => request(t.app.getHttpServer());
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const nextPhone = () => `+98912${(phone += 1)}`;

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
});
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

describe('notifications', () => {
  it('lists only the caller’s own notifications, newest first, and marks them read', async () => {
    const a = await t.login(nextPhone());
    const b = await t.login(nextPhone());
    const svc = t.app.get(NotificationsService);
    await svc.notify([a.userId], { kind: 'TEST', titleFa: 'اول', bodyFa: 'متن', link: '/x' });
    await svc.notify([a.userId, b.userId], { kind: 'TEST', titleFa: 'دوم', bodyFa: 'متن' });

    const list = (await http().get('/v1/me/notifications').set(bearer(a.token)).expect(200))
      .body as NotificationList;
    expect(list.unread).toBe(2);
    expect(list.items.map((n) => n.titleFa)).toEqual(['دوم', 'اول']);
    expect(list.items[1]?.link).toBe('/x');

    // b cannot mark a's notification.
    const first = list.items[0];
    if (!first) throw new Error('no item');
    await http().post(`/v1/me/notifications/${first.id}/read`).set(bearer(b.token)).expect(200);
    const again = (await http().get('/v1/me/notifications').set(bearer(a.token)))
      .body as NotificationList;
    expect(again.unread).toBe(2);

    await http().post(`/v1/me/notifications/${first.id}/read`).set(bearer(a.token)).expect(200);
    const one = (await http().get('/v1/me/notifications').set(bearer(a.token)))
      .body as NotificationList;
    expect(one.unread).toBe(1);

    await http().post('/v1/me/notifications/read-all').set(bearer(a.token)).expect(200);
    const none = (await http().get('/v1/me/notifications').set(bearer(a.token)))
      .body as NotificationList;
    expect(none.unread).toBe(0);
    const forB = (await http().get('/v1/me/notifications').set(bearer(b.token)))
      .body as NotificationList;
    expect(forB.unread).toBe(1);
  });

  it('needs a login', async () => {
    await http().get('/v1/me/notifications').expect(401);
  });

  it('notifies shop owners and sends an optional SMS notice with only the title', async () => {
    const owner = await t.login(nextPhone());
    const res = await http()
      .post('/v1/shops')
      .set(bearer(owner.token))
      .send({ name: 'فروشگاه اعلان', slug: `notify-${phone}` })
      .expect(201);
    const shopId = (res.body as { id: string }).id;
    const ownerPhone = `+98912${phone}`;
    await t.app
      .get(NotificationsService)
      .notifyShop(
        shopId,
        { kind: 'TEST', titleFa: 'اعتبار شما افزایش یافت', bodyFa: 'جزئیات' },
        { sms: true },
      );
    const list = (await http().get('/v1/me/notifications').set(bearer(owner.token)))
      .body as NotificationList;
    expect(list.items[0]?.titleFa).toBe('اعتبار شما افزایش یافت');
    const notices = t.app.get(FakeSmsProvider).noticesFor(ownerPhone);
    expect(notices[0]?.text).toBe('اعتبار شما افزایش یافت');
  });
});

describe('USER_CREATED welcome grant (Q142)', () => {
  it('is off by default: a new user gets no credit', async () => {
    const u = await t.login(nextPhone());
    const credits = t.app.get(CreditsService);
    const s = await credits.summary(await credits.accountFor({ userId: u.userId }));
    expect(s.balance).toBe(0);
  });

  it('when enabled, a new user gets the amount once; an existing user gets nothing more', async () => {
    await db.autoGrantRule.update({
      where: { id: 'auto-user-created' },
      data: { active: true, amount: 15 },
    });
    try {
      const p = nextPhone();
      const u = await t.login(p);
      const credits = t.app.get(CreditsService);
      const account = await credits.accountFor({ userId: u.userId });
      expect((await credits.summary(account)).balance).toBe(15);
      await t.login(p);
      expect((await credits.summary(account)).balance).toBe(15);
    } finally {
      await db.autoGrantRule.update({
        where: { id: 'auto-user-created' },
        data: { active: false, amount: 0 },
      });
    }
  });
});

describe('scheduled notices (Q118, Q99, docs/07 §6)', () => {
  it('credit expiring within 7 days notifies the shop owners once', async () => {
    const owner = await t.login(nextPhone());
    const res = await http()
      .post('/v1/shops')
      .set(bearer(owner.token))
      .send({ name: 'فروشگاه انقضا', slug: `expiring-${phone}` })
      .expect(201);
    const shopId = (res.body as { id: string }).id;
    await t.app.get(CreditsService).adminGrant({
      owner: { shopId },
      direction: 'GRANT',
      amount: 9,
      reasonCode: 'TEST',
      reasonText: 'expiry notice',
      idempotencyKey: `exp-${phone}`,
      actorUserId: 'it',
      expiresAt: new Date(Date.now() + 3 * 86_400_000),
    });
    const scheduler = t.app.get(CreditsScheduler);
    await scheduler.expire();
    await scheduler.expire();
    const list = (await http().get('/v1/me/notifications').set(bearer(owner.token)))
      .body as NotificationList;
    const expiring = list.items.filter((n) => n.kind === 'CREDITS_EXPIRING');
    expect(expiring).toHaveLength(1);
    expect(expiring[0]?.titleFa).toMatch(/^۹ اعتبار تا .+ منقضی می‌شود$/);
    expect(expiring[0]?.link).toBe('/dashboard/credits');
  });

  it('models-sync problems and the daily report reach every SUPER_ADMIN', async () => {
    const admin = await t.admin(nextPhone(), 'SUPER_ADMIN');
    await db.setting.upsert({
      where: { key: 'ai.modelsSync.status' },
      create: {
        key: 'ai.modelsSync.status',
        value: { checkedAt: `${Date.now()}`, problems: ['studio_dress: openrouter/x is REMOVED'] },
      },
      update: {
        value: { checkedAt: `${Date.now()}`, problems: ['studio_dress: openrouter/x is REMOVED'] },
      },
    });
    t.app.get(SettingsService).invalidate();
    const scheduler = t.app.get(CreditsScheduler);
    await scheduler.modelsSyncAlert();
    await scheduler.modelsSyncAlert();
    await t.app.get(CreditsService).adminGrant({
      owner: { userId: admin.userId },
      direction: 'GRANT',
      amount: 2,
      reasonCode: 'TEST',
      reasonText: 'daily report',
      idempotencyKey: `daily-${phone}`,
      actorUserId: 'it',
    });
    await scheduler.dailyReport();
    const list = (await http().get('/v1/me/notifications').set(bearer(admin.token)))
      .body as NotificationList;
    const kinds = list.items.map((n) => n.kind);
    expect(kinds.filter((k) => k === 'MODELS_SYNC_ALERT')).toHaveLength(1);
    expect(kinds).toContain('CREDITS_DAILY_REPORT');
    expect(list.items.find((n) => n.kind === 'MODELS_SYNC_ALERT')?.bodyFa).toContain('REMOVED');
    await db.setting.delete({ where: { key: 'ai.modelsSync.status' } });
    t.app.get(SettingsService).invalidate();
  });
});
