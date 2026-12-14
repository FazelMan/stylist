import { describe, expect, it } from 'vitest';
import { checkPassword, hashPassword } from '../../src/modules/auth/password.service';

describe('password hash (ADR 0049, ADR 0054)', () => {
  it('checks the right password and refuses a wrong one', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(hash).toMatch(/^scrypt\$32768\$8\$1\$[\w-]+\$[\w-]+$/);
    expect(await checkPassword('correct horse battery', hash)).toBe(true);
    expect(await checkPassword('correct horse batterx', hash)).toBe(false);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('correct horse battery')).not.toBe(
      await hashPassword('correct horse battery'),
    );
  });

  it('treats a malformed or foreign hash as a mismatch', async () => {
    expect(await checkPassword('x', '')).toBe(false);
    expect(await checkPassword('x', 'bcrypt$2b$10$abc')).toBe(false);
    expect(await checkPassword('x', 'scrypt$1024$8$1$c2FsdA$aGFzaA')).toBe(false);
  });

  it('refuses a password shorter than 8 characters', async () => {
    await expect(hashPassword('short')).rejects.toThrow(/8/);
  });
});
