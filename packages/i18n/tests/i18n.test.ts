import { describe, expect, it } from 'vitest';
import { errorMessage, t } from '../src/index';

describe('i18n', () => {
  it('fills placeholders', () => {
    expect(t('auth.codeSentTo', { phone: '۰۹۱۲' })).toBe('کد ۶ رقمی به ۰۹۱۲ ارسال شد.');
  });

  it('returns the Persian message of a known error code and a fallback for unknown ones', () => {
    expect(errorMessage('OTP_INVALID')).toBe('کد واردشده درست نیست.');
    expect(errorMessage('NO_SUCH_CODE')).toBe(errorMessage('INTERNAL_ERROR'));
  });
});
