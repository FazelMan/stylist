import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import type { PaymentGateway } from './payment-gateway';

const origin = 'https://payment.zarinpal.com';
const authoritySchema = z.string().regex(/^A[0-9A-Za-z]{35}$/);
const resultSchema = z.object({
  code: z.number().int(),
  authority: authoritySchema.optional(),
  ref_id: z.union([z.string().regex(/^\d+$/), z.number().int().positive()]).optional(),
});

/** ZarinPal v4. Transport and malformed responses leave verification pending for retry. */
export class ZarinpalGateway implements PaymentGateway {
  readonly name = 'zarinpal';
  constructor(private readonly merchant: string) {}
  private async post(action: 'request' | 'verify', amount: bigint, fields: Record<string, string>) {
    if (!this.merchant || amount < 1000n || amount > BigInt(Number.MAX_SAFE_INTEGER))
      throw new DomainError('PAYMENT_GATEWAY_UNAVAILABLE');
    try {
      const response = await fetch(origin + '/pg/v4/payment/' + action + '.json', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ merchant_id: this.merchant, amount: Number(amount), ...fields }),
      });
      if (!response.ok) throw new Error();
      const body = z
        .object({ data: z.unknown(), errors: z.unknown().optional() })
        .parse(await response.json());
      const parsed = resultSchema.safeParse(body.data);
      if (parsed.success) return parsed.data;
      return z.object({ code: z.number().int().negative() }).parse(body.errors) as z.infer<
        typeof resultSchema
      >;
    } catch {
      throw new DomainError('PAYMENT_GATEWAY_UNAVAILABLE');
    }
  }
  async create(p: { paymentId: string; amountRial: bigint; callbackUrl: string }) {
    const data = await this.post('request', p.amountRial, {
      currency: 'IRR',
      callback_url: p.callbackUrl,
      description: 'خرید اعتبار استایلیست ' + p.paymentId,
    });
    if (data.code !== 100 || !data.authority) throw new DomainError('PAYMENT_GATEWAY_UNAVAILABLE');
    return { authority: data.authority, redirectUrl: origin + '/pg/StartPay/' + data.authority };
  }
  async verify(p: { authority: string; amountRial: bigint }) {
    if (!authoritySchema.safeParse(p.authority).success)
      return { ok: false as const, reason: 'INVALID_AUTHORITY' };
    const data = await this.post('verify', p.amountRial, { authority: p.authority });
    if ((data.code === 100 || data.code === 101) && data.ref_id && String(data.ref_id) !== '0')
      return { ok: true as const, refId: String(data.ref_id) };
    if (data.code === -51 || data.code === -50 || data.code === -54)
      return { ok: false as const, reason: 'ZARINPAL_' + String(-data.code) };
    throw new DomainError('PAYMENT_GATEWAY_UNAVAILABLE');
  }
}
