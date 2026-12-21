import { readFileSync } from 'node:fs';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { z } from 'zod';
import { DomainError } from '../common/domain-error';
import { ENV, type Env } from '../config/env';

/**
 * ADR 0075: operational secrets (AI account keys, proxy outbounds) live in Vault only. Paths are
 * relative to `secret/<VAULT_KV_PREFIX>/`; values are flat string maps. Nothing here logs or
 * returns a value to a caller other than the one that asked for it.
 */
export interface SecretStore {
  readonly available: boolean;
  read(path: string): Promise<Record<string, string> | null>;
  write(path: string, data: Record<string, string>): Promise<void>;
  /** Removes every version and the metadata: the secret cannot be read back afterwards. */
  remove(path: string): Promise<void>;
}

export const SECRET_STORE = Symbol('SECRET_STORE');

const PATH = /^[a-z0-9-]+(\/[a-zA-Z0-9_-]{1,64}){1,3}$/;
const kvRead = z.object({ data: z.object({ data: z.record(z.string(), z.string()) }) });
const REQUEST_TIMEOUT_MS = 5000;
/** Periodic tokens (deploy/vault/bootstrap.sh: period 768h) are renewed well inside the period. */
const RENEW_EVERY_MS = 12 * 60 * 60 * 1000;

function checkPath(path: string): void {
  if (!PATH.test(path)) throw new Error('invalid secret path');
}

@Injectable()
export class VaultSecretStore implements SecretStore, OnModuleDestroy {
  private readonly logger = new Logger('Vault');
  private readonly addr: string | null;
  private readonly prefix: string;
  private readonly tokenFile: string | null;
  private readonly fixedToken: string | null;
  private renewTimer?: NodeJS.Timeout;

  constructor(@Inject(ENV) env: Env) {
    this.addr = env.VAULT_ADDR ? env.VAULT_ADDR.replace(/\/+$/, '') : null;
    this.prefix = env.VAULT_KV_PREFIX;
    this.tokenFile = env.VAULT_TOKEN_FILE ?? null;
    this.fixedToken = env.VAULT_TOKEN ?? null;
    if (this.available && env.NODE_ENV !== 'test') {
      this.renewTimer = setInterval(() => void this.renew(), RENEW_EVERY_MS);
      this.renewTimer.unref();
    }
  }

  get available(): boolean {
    return this.addr !== null && (this.tokenFile !== null || this.fixedToken !== null);
  }

  onModuleDestroy(): void {
    if (this.renewTimer) clearInterval(this.renewTimer);
  }

  /** Read per call: a rotated token file takes effect without a restart. */
  private token(): string {
    if (this.fixedToken) return this.fixedToken;
    if (!this.tokenFile) throw new DomainError('VAULT_UNAVAILABLE');
    const token = readFileSync(this.tokenFile, 'utf8').trim();
    if (!/^[\x21-\x7e]{16,512}$/.test(token)) throw new DomainError('VAULT_UNAVAILABLE');
    return token;
  }

  private async call(method: string, url: string, body?: unknown): Promise<Response> {
    if (!this.addr) throw new DomainError('VAULT_UNAVAILABLE');
    try {
      return await fetch(this.addr + url, {
        method,
        headers: {
          'X-Vault-Token': this.token(),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      if (err instanceof DomainError) throw err;
      this.logger.warn({ method, code: (err as Error).name }, 'vault unreachable');
      throw new DomainError('VAULT_UNAVAILABLE');
    }
  }

  private fail(method: string, status: number): never {
    this.logger.warn({ method, status }, 'vault request refused');
    throw new DomainError('VAULT_UNAVAILABLE');
  }

  async read(path: string): Promise<Record<string, string> | null> {
    checkPath(path);
    const res = await this.call('GET', `/v1/secret/data/${this.prefix}/${path}`);
    if (res.status === 404) return null;
    if (!res.ok) this.fail('read', res.status);
    const parsed = kvRead.safeParse(await res.json());
    if (!parsed.success) this.fail('read', 200);
    return parsed.data.data.data;
  }

  async write(path: string, data: Record<string, string>): Promise<void> {
    checkPath(path);
    const res = await this.call('POST', `/v1/secret/data/${this.prefix}/${path}`, { data });
    if (!res.ok) this.fail('write', res.status);
  }

  async remove(path: string): Promise<void> {
    checkPath(path);
    const res = await this.call('DELETE', `/v1/secret/metadata/${this.prefix}/${path}`);
    if (!res.ok && res.status !== 404) this.fail('remove', res.status);
  }

  private async renew(): Promise<void> {
    try {
      const res = await this.call('POST', '/v1/auth/token/renew-self', {});
      if (!res.ok) this.logger.warn({ status: res.status }, 'vault token renewal refused');
    } catch {
      // Logged by call(); the next renewal or request retries.
    }
  }
}

/** Tests and development without Vault: same contract, values in process memory. */
export class MemorySecretStore implements SecretStore {
  readonly available = true;
  readonly values = new Map<string, Record<string, string>>();

  read(path: string): Promise<Record<string, string> | null> {
    checkPath(path);
    const v = this.values.get(path);
    return Promise.resolve(v ? { ...v } : null);
  }

  write(path: string, data: Record<string, string>): Promise<void> {
    checkPath(path);
    this.values.set(path, { ...data });
    return Promise.resolve();
  }

  remove(path: string): Promise<void> {
    checkPath(path);
    this.values.delete(path);
    return Promise.resolve();
  }
}
