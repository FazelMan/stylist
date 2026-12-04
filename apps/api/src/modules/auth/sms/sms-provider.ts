/** Sends SMS. Only FakeSmsProvider exists in M1.1 (T1, Q33); real providers come later. */
export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<void>;
}

export const SMS_PROVIDER = Symbol('SMS_PROVIDER');
