/** Sends SMS. Only FakeSmsProvider exists in M1.1 (T1, Q33); real providers come later. */
export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<void>;
  /** A short notice (M1.11 notifications, Q141). Never personal data beyond the number itself. */
  sendNotice(phone: string, text: string): Promise<void>;
}

export const SMS_PROVIDER = Symbol('SMS_PROVIDER');
