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
  SHOP_NOT_FOUND: 404,
  SHOP_FORBIDDEN: 403,
  SHOP_SLUG_INVALID: 400,
  SHOP_SLUG_RESERVED: 400,
  SHOP_SLUG_TAKEN: 409,
  MEMBER_NOT_FOUND: 404,
  MEMBER_OWNER_IMMUTABLE: 409,
  CHANNEL_VALUE_INVALID: 400,
  CHANNEL_DUPLICATE: 400,
  CHANNEL_LIMIT: 400,
  LOGO_INVALID: 400,
  LOGO_TOO_LARGE: 413,
  IDEMPOTENCY_CONFLICT: 409,
  TENANT_SCOPE_MISSING: 500,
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
