import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { readFile, readdir, rm, writeFile, mkdir, link } from 'node:fs/promises';
import { get, Agent } from 'node:https';
import { apinexChange, type ApinexChange, type ApinexDashboard } from '@stylist/contracts';
import { z } from 'zod';

const floor = 0.5;
const fingerprint = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 24);
const money = z.number();
const response = z.object({
  balance_usd: money,
  reserved_usd: money.nonnegative(),
  api_key: z.object({ spent_usd: money.nullish() }).nullish(),
});
type Balance = z.infer<typeof response> | 'invalid' | 'offline';
async function probe(key: string): Promise<Balance> {
  try {
    return await new Promise<Balance>((resolve) => {
      const req = get(
        'https://api.apinex.bond/v1/balance',
        {
          agent: new Agent({ proxyEnv: process.env }),
          signal: AbortSignal.timeout(7500),
          headers: { Authorization: 'Bearer ' + key },
        },
        (res) => {
          res.on('error', () => {
            resolve('offline');
          });
          res.on('close', () => {
            resolve('offline');
          });
          if (res.statusCode !== 200) {
            resolve(res.statusCode === 401 || res.statusCode === 403 ? 'invalid' : 'offline');
            res.resume();
            return;
          }
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (s: string) => {
            raw += s;
            if (raw.length > 65536) res.destroy();
          });
          res.on('end', () => {
            try {
              resolve(response.parse(JSON.parse(raw)));
            } catch {
              resolve('offline');
            }
          });
        },
      );
      req.on('error', () => {
        resolve('offline');
      });
    });
  } catch {
    return 'offline';
  }
}
type Entry = { id: string; key: string; primary: boolean; paused: boolean };
export class ApinexRegistry {
  constructor(
    private readonly root = '/var/lib/stylist-fitting/apinex',
    private readonly keyFile = '/run/fitting-key/key',
    private readonly primary = process.env.APINEX_API_KEY?.trim(),
    private readonly check = probe,
  ) {}
  private async secret() {
    return Buffer.from(
      hkdfSync('sha256', await readFile(this.keyFile), '', 'stylist-apinex-v1', 32),
    );
  }
  private async entries() {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const names = await readdir(this.root);
    const entries: Entry[] = [];
    const add = (key: string, primary: boolean) => {
      const id = fingerprint(key);
      entries.push({ key, primary, id, paused: names.includes(id + '.paused') });
    };
    if (this.primary) add(this.primary, true);
    for (const name of names.sort()) {
      if (!/^[a-f0-9]{24}\.enc$/.test(name)) continue;
      if (this.primary && name === fingerprint(this.primary) + '.enc') continue;
      try {
        const data = await readFile(this.root + '/' + name);
        const d = createDecipheriv('aes-256-gcm', await this.secret(), data.subarray(0, 12));
        d.setAuthTag(data.subarray(12, 28));
        const key = Buffer.concat([d.update(data.subarray(28)), d.final()]).toString();
        if (name !== fingerprint(key) + '.enc') throw Error();
        add(key, false);
      } catch {
        entries.push({
          key: '',
          primary: false,
          id: name.slice(0, 24),
          paused: names.includes(name.slice(0, 24) + '.paused'),
        });
      }
    }
    return entries;
  }
  async change(input: ApinexChange) {
    const op = apinexChange.parse(input);
    const entries = await this.entries();
    if (op.action === 'add') {
      const id = fingerprint(op.key);
      if (entries.some((e) => e.id === id)) return 'duplicate';
      if (entries.length >= 32) return 'limit';
      const balance = await this.check(op.key);
      if (typeof balance === 'string') return balance;
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', await this.secret(), iv);
      const data = Buffer.concat([c.update(op.key), c.final()]);
      const tmp = this.root + '/' + randomBytes(16).toString('hex') + '.tmp';
      try {
        await writeFile(tmp, Buffer.concat([iv, c.getAuthTag(), data]), {
          mode: 0o600,
          flag: 'wx',
        });
        await link(tmp, this.root + '/' + id + '.enc');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') return 'duplicate';
        throw e;
      } finally {
        await rm(tmp, { force: true });
      }
    } else {
      const entry = entries.find((e) => e.id === op.id);
      if (!entry || (entry.primary && op.action === 'remove')) return 'missing';
      const path = this.root + '/' + entry.id;
      if (op.action === 'pause') await writeFile(path + '.paused', '', { mode: 0o600 });
      else {
        if (op.action === 'remove') await rm(path + '.enc', { force: true });
        await rm(path + '.paused', { force: true });
      }
    }
    return 'ok';
  }
  private pending = new Map<string, Promise<Balance>>();
  private inspect(e: Entry) {
    if (!e.key) return 'offline';
    const existing = this.pending.get(e.id);
    if (existing) return existing;
    const task = this.check(e.key).finally(() => this.pending.delete(e.id));
    this.pending.set(e.id, task);
    return task;
  }
  private async snapshot(entries: Entry[], cents: number): Promise<ApinexDashboard> {
    const accounts = await Promise.all(
      entries.map(async (e) => {
        const b = await this.inspect(e);
        const row = { id: e.id, primary: e.primary, suffix: e.key.slice(-4), paused: e.paused };
        if (typeof b === 'string')
          return { ...row, status: b, balance: null, reserved: null, spent: null, available: null };
        const available = Math.max(0, Math.round((b.balance_usd - b.reserved_usd) * 1e6) / 1e6);
        return {
          ...row,
          status: available >= floor + 0.01 ? ('ready' as const) : ('low' as const),
          balance: b.balance_usd,
          reserved: b.reserved_usd,
          spent: b.api_key?.spent_usd ?? null,
          available,
        };
      }),
    );
    const eligible = accounts.filter(
      (a) =>
        !a.paused &&
        a.available !== null &&
        (!cents || Math.round(a.available * 1e6) >= 500000 + cents * 10000),
    );
    eligible.sort((a, b) => (b.available ?? 0) - (a.available ?? 0));
    return { accounts, updated: Date.now(), floor, selected: eligible[0]?.id ?? null };
  }
  /** ADR 0075 import: the keys this pool holds (env primary first); unreadable files skipped. */
  async legacyKeys(): Promise<{ key: string; primary: boolean; paused: boolean }[]> {
    return (await this.entries())
      .filter((e) => e.key)
      .map(({ key, primary, paused }) => ({ key, primary, paused }));
  }
  async dashboard() {
    return this.snapshot(await this.entries(), 1);
  }
  async select(cents: number) {
    if (!Number.isSafeInteger(cents) || cents < 0) throw Error();
    const entries = (await this.entries()).filter((e) => !e.paused);
    const state = await this.snapshot(entries, cents);
    return entries.find((e) => e.id === state.selected)?.key;
  }
}
