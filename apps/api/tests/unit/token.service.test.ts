import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import { TokenService } from '../../src/modules/auth/token.service';
import { testEnv } from '../helpers/env';

describe('TokenService', () => {
  const tokens = new TokenService(testEnv());

  it('signs and verifies an access token', async () => {
    const jwt = await tokens.sign({ sub: 'user-1', role: 'USER' });
    await expect(tokens.verify(jwt)).resolves.toEqual({ sub: 'user-1', role: 'USER' });
  });

  it('expires after 15 minutes', async () => {
    const t0 = new Date('2026-12-04T10:00:00Z');
    const jwt = await tokens.sign({ sub: 'user-1', role: 'USER' }, t0);
    await expect(tokens.verify(jwt, new Date(t0.getTime() + 899_000))).resolves.toBeDefined();
    await expect(tokens.verify(jwt, new Date(t0.getTime() + 901_000))).rejects.toBeInstanceOf(
      DomainError,
    );
  });

  it('rejects a token signed with another secret', async () => {
    const other = new TokenService(
      testEnv({ JWT_SECRET: 'another-secret-0123456789abcdef0123456789' }),
    );
    const jwt = await other.sign({ sub: 'user-1', role: 'SUPER_ADMIN' });
    await expect(tokens.verify(jwt)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
  });

  it('rejects garbage', async () => {
    await expect(tokens.verify('not-a-jwt')).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
  });
});
