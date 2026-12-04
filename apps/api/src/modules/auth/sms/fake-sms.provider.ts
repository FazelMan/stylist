import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../../../config/env';
import type { SmsProvider } from './sms-provider';

export interface OutboxMessage {
  phone: string;
  code: string;
  sentAt: string;
}

const OUTBOX_LIMIT = 200;

/**
 * Keeps messages in memory instead of sending them. In development it logs the full phone and
 * code (the only allowed exception to the no-personal-data log rule, CLAUDE.md).
 */
@Injectable()
export class FakeSmsProvider implements SmsProvider {
  private readonly logger = new Logger('FakeSms');
  private readonly outbox: OutboxMessage[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {
    if (env.NODE_ENV === 'production') {
      throw new Error('FakeSmsProvider must not be used in production');
    }
  }

  sendOtp(phone: string, code: string): Promise<void> {
    this.outbox.push({ phone, code, sentAt: new Date().toISOString() });
    if (this.outbox.length > OUTBOX_LIMIT) this.outbox.shift();
    if (this.env.NODE_ENV === 'development') {
      this.logger.log({ devPhone: phone, devCode: code }, 'fake SMS (development only)');
    }
    return Promise.resolve();
  }

  /** Newest first. */
  messagesFor(phone: string): OutboxMessage[] {
    return this.outbox.filter((m) => m.phone === phone).reverse();
  }
}
