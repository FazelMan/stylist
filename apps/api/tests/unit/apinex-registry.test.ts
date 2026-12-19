import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { ApinexRegistry } from '../../src/modules/admin/apinex-registry';
it('protects stored keys and selects a funded account across restarts', async () => {
  const root = await mkdtemp(tmpdir() + '/pool-');
  try {
    const keyFile = root + '/root';
    await writeFile(keyFile, randomBytes(32));
    const [first, second, third] = ['a'.repeat(30), 'b'.repeat(30), 'c'.repeat(30)] as const;
    const wallets = new Map([
      [first, 0.2],
      [second, 1],
      [third, 0.8],
    ] as [string, number][]);
    const registry = () =>
      new ApinexRegistry(root, keyFile, first, (key) =>
        Promise.resolve(
          wallets.has(key)
            ? { balance_usd: wallets.get(key) ?? 0, reserved_usd: key === second ? 0.25 : 0 }
            : ('invalid' as const),
        ),
      );
    const pool = registry();
    expect(await pool.select(0)).toBe(first);
    expect(await pool.select(1)).toBeUndefined();
    expect(await pool.change({ action: 'add', key: 'z'.repeat(20) })).toBe('invalid');
    for (const key of [second, third]) {
      expect(await pool.change({ action: 'add', key })).toBe('ok');
      expect(await pool.change({ action: 'add', key })).toBe('duplicate');
    }
    const dashboard = await registry().dashboard();
    expect(JSON.stringify(dashboard)).not.toContain(third);
    const id = dashboard.selected ?? '';
    expect((await readFile(root + '/' + id + '.enc')).includes(third)).toBe(false);
    expect(await pool.select(30)).toBe(third);
    expect(await pool.select(31)).toBeUndefined();
    await pool.change({ action: 'pause', id });
    expect(await registry().select(25)).toBe(second);
    await pool.change({ action: 'resume', id });
    expect(await pool.select(25)).toBe(third);
    wallets.delete(third);
    expect(await pool.select(25)).toBe(second);
    await pool.change({ action: 'remove', id });
    expect((await pool.dashboard()).accounts).toHaveLength(2);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
