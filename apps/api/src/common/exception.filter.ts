import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { ErrorEnvelope } from '@stylist/contracts';
import { errorMessage, type ErrorCode } from '@stylist/i18n';
import type { Request, Response } from 'express';
import { DomainError } from './domain-error';

function codeForHttpStatus(status: number): ErrorCode {
  if (status === 404) return 'NOT_FOUND';
  if (status === 401) return 'AUTH_REQUIRED';
  if (status >= 400 && status < 500) return 'VALIDATION_FAILED';
  return 'INTERNAL_ERROR';
}

/** Every error leaves the API as {error:{code, message (Persian), requestId}}. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: unknown }>();
    const res = http.getResponse<Response>();
    const requestId = typeof req.id === 'string' ? req.id : undefined;

    let status: number;
    let code: ErrorCode;
    let details: Record<string, unknown> | undefined;
    if (exception instanceof DomainError) {
      ({ status, code, details } = exception);
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = codeForHttpStatus(status);
    } else {
      status = 500;
      code = 'INTERNAL_ERROR';
    }
    if (status >= 500) {
      this.logger.error({ err: exception, requestId }, 'unhandled error');
    }
    const retryAfter = details?.retryAfterSeconds;
    if (status === 429 && typeof retryAfter === 'number') {
      res.setHeader('Retry-After', String(retryAfter));
    }
    const body: ErrorEnvelope = {
      error: { code, message: errorMessage(code), requestId, details },
    };
    res.status(status).json(body);
  }
}
