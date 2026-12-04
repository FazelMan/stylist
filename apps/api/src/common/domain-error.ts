import { errorMessage, type ErrorCode } from '@stylist/i18n';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  PHONE_INVALID: 400,
  OTP_RATE_LIMITED: 429,
  OTP_INVALID: 400,
  OTP_EXPIRED: 400,
  AUTH_REQUIRED: 401,
  AUTH_SESSION_INVALID: 401,
  NOT_FOUND: 404,
  INTERNAL_ERROR: 500,
};

/** Domain error with a fixed code and a Persian message for the UI (CLAUDE.md coding rules). */
export class DomainError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    readonly details?: Record<string, unknown>,
  ) {
    super(errorMessage(code));
    this.name = 'DomainError';
    this.status = STATUS[code];
  }
}
