import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type TestApp, startApp } from './app';

// docs/04 §1: 3 sends per phone per 10 minutes, 20 per IP per hour, against real Redis.
describe('OTP send rate limits (real Redis)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startApp({ TRUST_PROXY_HOPS: '1' });
  });
  afterAll(async () => {
    await t.app.close();
  });
  beforeEach(async () => {
    await t.flushRedis();
  });
  const send = (phone: string, ip = '203.0.113.7') =>
    request(t.app.getHttpServer())
      .post('/v1/auth/otp/request')
      .set('X-Forwarded-For', ip)
      .send({ phone });

  it('allows exactly 3 sends per phone, then 429 OTP_RATE_LIMITED with retryAfterSeconds', async () => {
    for (let i = 0; i < 3; i++) await send('09121230001').expect(204);
    const res = await send('09121230001').expect(429);
    expect(res.body).toMatchObject({ error: { code: 'OTP_RATE_LIMITED' } });
    const retry = (res.body as { error: { details: { retryAfterSeconds: number } } }).error.details
      .retryAfterSeconds;
    expect(retry).toBeGreaterThan(590);
    expect(retry).toBeLessThanOrEqual(600);
    expect(res.headers['retry-after']).toBe(String(retry));
    // The limit is per phone: another number from the same IP still works.
    await send('09121230002').expect(204);
  });

  it('allows exactly 20 sends per IP, then 429', async () => {
    for (let i = 0; i < 20; i++) await send(`0912124${String(i).padStart(4, '0')}`).expect(204);
    await send('09121249999').expect(429);
    await send('09121249999', '198.51.100.9').expect(204);
  });

  it('opens again when the window ends', async () => {
    const short = await startApp({ OTP_SEND_WINDOW_PHONE_SECONDS: '1' });
    try {
      const s = (phone: string) =>
        request(short.app.getHttpServer()).post('/v1/auth/otp/request').send({ phone });
      for (let i = 0; i < 3; i++) await s('09121250001').expect(204);
      await s('09121250001').expect(429);
      await new Promise((r) => setTimeout(r, 1100));
      await s('09121250001').expect(204);
    } finally {
      await short.app.close();
    }
  });
});
