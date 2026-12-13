import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../../../config/env';
import type { SmsProvider } from './sms-provider';

export interface OutboxMessage {
  phone: string;
  code: string;
  sentAt: string;
}

export interface NoticeMessage {
  phone: string;
  text: string;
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
  private readonly notices: NoticeMessage[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {
    if (env.NODE_ENV === 'production' && !env.DEMO_MODE) {
      throw new Error('FakeSmsProvider must not be used in production');
    }
  }

  sendOtp(phone: string, code: string): Promise<void> {
    this.outbox.push({ phone, code, sentAt: new Date().toISOString() });
    if (this.outbox.length > OUTBOX_LIMIT) this.outbox.shift();
    if (this.env.NODE_ENV === 'development') {
      this.logger.log({ devPhone: phone, devCode: code }, 'fake SMS (development only)');
    } else if (this.env.DEMO_MODE) {
      // ADR 0042: the operator reads demo codes in the API log; the phone is masked (last 4).
      this.logger.log({ demoPhone: `***${phone.slice(-4)}`, demoCode: code }, 'demo SMS');
    }
    return Promise.resolve();
  }

  sendNotice(phone: string, text: string): Promise<void> {
    this.notices.push({ phone, text, sentAt: new Date().toISOString() });
    if (this.notices.length > OUTBOX_LIMIT) this.notices.shift();
    return Promise.resolve();
  }

  /** Notices sent to a phone, newest first (tests). */
  noticesFor(phone: string): NoticeMessage[] {
    return this.notices.filter((m) => m.phone === phone).reverse();
  }

  /** Newest first. */
  messagesFor(phone: string): OutboxMessage[] {
    return this.outbox.filter((m) => m.phone === phone).reverse();
  }
}
