import type { Request } from 'express';
import { DomainError } from '../../common/domain-error';
import type { AdminRequestMeta } from '../credits';

export function requireKey(key: string | undefined): string {
  if (!key) throw new DomainError('VALIDATION_FAILED', { fields: ['Idempotency-Key'] });
  return key;
}

/** IP and User-Agent for the audit entry of an admin change (docs/07 §6). */
export function requestMeta(req: Request): AdminRequestMeta {
  return { ip: req.ip, userAgent: req.get('user-agent') };
}

/** `true`/`false` query flags; anything else is unset. */
export function queryBool(v: string | undefined): boolean | undefined {
  return v === 'true' ? true : v === 'false' ? false : undefined;
}

/** An ISO date query parameter, or the fallback; a malformed value is VALIDATION_FAILED. */
export function queryDate(v: string | undefined, fallback: Date, field: string): Date {
  if (v === undefined || v === '') return fallback;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new DomainError('VALIDATION_FAILED', { fields: [field] });
  return d;
}
