import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { DomainError } from '../../../common/domain-error';
import { ENV, type Env } from '../../../config/env';
import type { SmsProvider } from './sms-provider';

const BASE = 'https://api.kavenegar.com/v1';

/** Kavenegar answers every call with `return.status` (200 = accepted) and a message. */
const answer = z.object({
  return: z.object({ status: z.number().int(), message: z.string() }),
});

/** +989121234567 → 09121234567 (Kavenegar's receptor form). */
export function receptorOf(phone: string): string {
  return phone.startsWith('+98') ? `0${phone.slice(3)}` : phone;
}

/**
 * ADR 0054: SMS through Kavenegar. Login codes go through a Verify Lookup template approved in the
 * Kavenegar panel (KAVENEGAR_OTP_TEMPLATE, with %token); notices through plain send from
 * KAVENEGAR_SENDER, or are skipped when no sender line is set. The API key is part of the URL by
 * Kavenegar's design: the URL, the phone and the code are never logged (only a masked phone).
 */
@Injectable()
export class KavenegarSmsProvider implements SmsProvider {
  private readonly logger = new Logger('Kavenegar');
  /** Replaced in tests; no request leaves a test. */
  fetcher: typeof fetch = (input, init) => fetch(input, init);

  constructor(@Inject(ENV) private readonly env: Env) {
    if (!env.KAVENEGAR_API_KEY || !env.KAVENEGAR_OTP_TEMPLATE) {
      throw new Error('SMS_PROVIDER=kavenegar needs KAVENEGAR_API_KEY and KAVENEGAR_OTP_TEMPLATE');
    }
  }

  async sendOtp(phone: string, code: string): Promise<void> {
    await this.call('verify/lookup.json', {
      receptor: receptorOf(phone),
      token: code,
      template: this.env.KAVENEGAR_OTP_TEMPLATE,
    });
  }

  async sendNotice(phone: string, text: string): Promise<void> {
    if (!this.env.KAVENEGAR_SENDER) {
      this.logger.warn('notice not sent: no KAVENEGAR_SENDER line');
      return;
    }
    await this.call('sms/send.json', {
      receptor: receptorOf(phone),
      sender: this.env.KAVENEGAR_SENDER,
      message: text,
    });
  }

  private async call(path: string, form: Record<string, string>): Promise<void> {
    const url = `${BASE}/${encodeURIComponent(this.env.KAVENEGAR_API_KEY)}/${path}`;
    let res: Response;
    try {
      res = await this.fetcher(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
        body: new URLSearchParams(form).toString(),
        signal: AbortSignal.timeout(this.env.KAVENEGAR_TIMEOUT_MS),
        redirect: 'error',
      });
    } catch (err) {
      // Never the error text: a fetch error can carry the URL, and the URL carries the key.
      this.logger.warn({ kind: err instanceof Error ? err.name : 'unknown', path }, 'sms failed');
      throw new DomainError('SMS_UNAVAILABLE');
    }
    const parsed = answer.safeParse(await res.json().catch(() => null));
    const kStatus = parsed.success ? parsed.data.return.status : null;
    if (res.ok && kStatus === 200) return;
    this.logger.warn({ httpStatus: res.status, kavenegarStatus: kStatus, path }, 'sms refused');
    throw new DomainError('SMS_UNAVAILABLE');
  }
}
