import { Controller, Get, Inject, Query } from '@nestjs/common';
import { normalizeIranMobile } from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { FakeSmsProvider, type OutboxMessage } from './sms/fake-sms.provider';

/**
 * Development/test only: reads the FakeSmsProvider outbox so E2E tests can log in. AuthModule does
 * not register this controller when NODE_ENV=production.
 */
@Controller('v1/dev/sms-outbox')
export class DevSmsController {
  constructor(@Inject(FakeSmsProvider) private readonly sms: FakeSmsProvider) {}

  @Get()
  list(@Query('phone') phone: unknown): { messages: OutboxMessage[] } {
    const e164 = typeof phone === 'string' ? normalizeIranMobile(phone) : null;
    if (!e164) throw new DomainError('PHONE_INVALID');
    return { messages: this.sms.messagesFor(e164) };
  }
}
