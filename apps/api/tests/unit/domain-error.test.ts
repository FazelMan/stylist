import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import { ZodBodyPipe } from '../../src/common/zod-body.pipe';
import { authEndpoints } from '@stylist/contracts';

describe('DomainError and ZodBodyPipe', () => {
  it('carries a fixed code, HTTP status and Persian message', () => {
    const err = new DomainError('OTP_RATE_LIMITED');
    expect(err.status).toBe(429);
    expect(err.message).toMatch(/[؀-ۿ]/);
  });

  it('maps an invalid phone to PHONE_INVALID and other errors to VALIDATION_FAILED', () => {
    const pipe = new ZodBodyPipe(authEndpoints.otpRequest.request);
    expect(() => pipe.transform({ phone: '12345' })).toThrow(
      expect.objectContaining({ code: 'PHONE_INVALID' }),
    );
    expect(() => pipe.transform({})).toThrow(
      expect.objectContaining({ code: 'VALIDATION_FAILED' }),
    );
    expect(pipe.transform({ phone: '۰۹۱۲ ۱۲۳ ۴۵۶۷' })).toEqual({ phone: '+989121234567' });
  });
});
