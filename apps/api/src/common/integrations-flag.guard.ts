import { type CanActivate, Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import { DomainError } from './domain-error';

/** M2.7 (ADR 0019, ADR 0026): integrations v2 is on by default except in production. */
export function integrationsEnabled(env: Env): boolean {
  return env.INTEGRATIONS_V2 ?? env.NODE_ENV !== 'production';
}

/** Every route of integrations v2: 404 INTEGRATIONS_DISABLED while the feature flag is off. */
@Injectable()
export class IntegrationsFlagGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(): boolean {
    if (!integrationsEnabled(this.env)) throw new DomainError('INTEGRATIONS_DISABLED');
    return true;
  }
}
