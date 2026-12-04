import { Injectable, type PipeTransform } from '@nestjs/common';
import { isErrorCode } from '@stylist/i18n';
import type { z } from 'zod';
import { DomainError } from './domain-error';

/** Validates a request body with the endpoint's Zod schema from @stylist/contracts. */
@Injectable()
export class ZodBodyPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    // A schema may name a domain code as its message (e.g. PHONE_INVALID).
    const coded = result.error.issues.find((i) => isErrorCode(i.message));
    if (coded && isErrorCode(coded.message)) {
      throw new DomainError(coded.message, { fields: [coded.path.join('.')] });
    }
    throw new DomainError('VALIDATION_FAILED', {
      fields: result.error.issues.map((i) => i.path.join('.')),
    });
  }
}
