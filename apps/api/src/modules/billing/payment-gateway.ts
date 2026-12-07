import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { REDIS, type RedisLike } from '../../infra/redis.service';

/** A payment gateway (Q117). Amounts are rial (CLAUDE.md rule 4). */
export interface PaymentGateway {
  readonly name: string;
  /** Opens a transaction; the browser goes to `redirectUrl` and returns to `callbackUrl`. */
  create(p: {
    paymentId: string;
    amountRial: bigint;
    callbackUrl: string;
  }): Promise<{ authority: string; redirectUrl: string }>;
  /** Asks the gateway whether `authority` was paid with exactly `amountRial`. */
  verify(p: {
    authority: string;
    amountRial: bigint;
  }): Promise<{ ok: true; refId: string } | { ok: false; reason: string }>;
}
export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');
/**
 * The licensed payment facilitator for storefront orders (M2.6, T16, ADR 0025): the platform
 * collects and settles to the seller. Same contract as a gateway; only the fake exists so far,
 * behind ORDER_PAYMENTS (off by default).
 */
export const ORDER_FACILITATOR = Symbol('ORDER_FACILITATOR');

const TTL_SECONDS = 24 * 3600;
const stateSchema = z.object({
  amountRial: z.string(),
  state: z.enum(['PENDING', 'PAID', 'CANCELED']),
  callbackUrl: z.string(),
});
type FakeState = z.infer<typeof stateSchema>;

/**
 * Development and test gateway (Q117): no money moves. The fake payment page
 * (`/pay/fake/[authority]`) completes a transaction here; `verify` only succeeds for a
 * transaction completed as paid with the stored amount, so a forged `Status=OK` callback fails.
 * State lives in Redis, so several API instances agree. Never enabled in production (env check).
 */
@Injectable()
export class FakeGateway implements PaymentGateway {
  readonly name = 'fake';

  constructor(
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async create(p: {
    paymentId: string;
    amountRial: bigint;
    callbackUrl: string;
  }): Promise<{ authority: string; redirectUrl: string }> {
    const authority = `F${randomBytes(16).toString('hex')}`;
    const state: FakeState = {
      amountRial: p.amountRial.toString(),
      state: 'PENDING',
      callbackUrl: p.callbackUrl,
    };
    await this.redis.set(this.key(authority), JSON.stringify(state), 'EX', TTL_SECONDS);
    return { authority, redirectUrl: `${this.env.PUBLIC_SITE_URL}/pay/fake/${authority}` };
  }

  async verify(p: {
    authority: string;
    amountRial: bigint;
  }): Promise<{ ok: true; refId: string } | { ok: false; reason: string }> {
    const state = await this.read(p.authority);
    if (!state) return { ok: false, reason: 'UNKNOWN_AUTHORITY' };
    if (state.state !== 'PAID') return { ok: false, reason: 'NOT_PAID' };
    if (state.amountRial !== p.amountRial.toString())
      return { ok: false, reason: 'AMOUNT_MISMATCH' };
    return { ok: true, refId: `FAKE-${p.authority.slice(1, 11)}` };
  }

  /** The fake payment page: what is being paid. */
  async view(authority: string): Promise<{ authority: string } & Omit<FakeState, 'callbackUrl'>> {
    const state = await this.read(authority);
    if (!state) throw new DomainError('PAYMENT_NOT_FOUND');
    return { authority, amountRial: state.amountRial, state: state.state };
  }

  /** The fake payment page's pay or cancel button. Returns where the browser goes next. */
  async complete(authority: string, result: 'OK' | 'NOK'): Promise<{ callbackUrl: string }> {
    const state = await this.read(authority);
    if (!state) throw new DomainError('PAYMENT_NOT_FOUND');
    if (state.state === 'PENDING') {
      state.state = result === 'OK' ? 'PAID' : 'CANCELED';
      await this.redis.set(this.key(authority), JSON.stringify(state), 'EX', TTL_SECONDS);
    }
    const url = new URL(state.callbackUrl);
    url.searchParams.set('Authority', authority);
    url.searchParams.set('Status', result);
    return { callbackUrl: url.toString() };
  }

  private key(authority: string): string {
    return `fakepay:${authority}`;
  }

  private async read(authority: string): Promise<FakeState | null> {
    if (!/^F[0-9a-f]{32}$/.test(authority)) return null;
    const raw = await this.redis.get(this.key(authority));
    if (!raw) return null;
    const parsed = stateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  }
}

/** PAYMENT_GATEWAY=none: payments are off until a real gateway is chosen (Q117). */
export class NoGateway implements PaymentGateway {
  readonly name = 'none';

  create(): Promise<{ authority: string; redirectUrl: string }> {
    return Promise.reject(new DomainError('PAYMENT_GATEWAY_UNAVAILABLE'));
  }

  verify(): Promise<{ ok: false; reason: string }> {
    return Promise.resolve({ ok: false, reason: 'NO_GATEWAY' });
  }
}
