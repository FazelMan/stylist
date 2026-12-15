import { afterEach, it, expect, vi } from 'vitest';
import { ZarinpalGateway } from '../../src/modules/billing/zarinpal';
const gateway = new ZarinpalGateway('merchant');
const authority = 'A' + '0'.repeat(35);
const request = { authority, amountRial: 50000n };
afterEach(() => {
  vi.unstubAllGlobals();
});
it('opens an IRR payment against the production origin and validates authority', async () => {
  const mock = vi.fn().mockResolvedValue(Response.json({ data: { code: 100, authority } }));
  vi.stubGlobal('fetch', mock);
  expect(
    await gateway.create({
      paymentId: 'id',
      amountRial: request.amountRial,
      callbackUrl: 'https://example.com',
    }),
  ).toEqual({ authority, redirectUrl: 'https://payment.zarinpal.com/pg/StartPay/' + authority });
  expect(mock).toHaveBeenCalledWith(
    'https://payment.zarinpal.com/pg/v4/payment/request.json',
    expect.objectContaining({ body: expect.stringContaining('"amount":50000') as unknown }),
  );
});
it.each([100, 101])('requires a reference even for approved code %d', async (code) => {
  vi.stubGlobal('fetch', () => Response.json({ data: { code, ref_id: 8876 } }));
  expect(await gateway.verify(request)).toEqual({ ok: true, refId: '8876' });
  vi.stubGlobal('fetch', () => Response.json({ data: { code } }));
  await expect(gateway.verify(request)).rejects.toThrow();
});
it('declines an unpaid authority, does not accept bad data or a timeout', async () => {
  vi.stubGlobal('fetch', () => Response.json({ data: [], errors: { code: -51 } }));
  expect(await gateway.verify(request)).toMatchObject({ ok: false });
  vi.stubGlobal('fetch', () => Response.error());
  await expect(gateway.verify(request)).rejects.toThrow();
  vi.stubGlobal('fetch', () => Promise.reject(new Error()));
  await expect(gateway.verify(request)).rejects.toThrow();
});
