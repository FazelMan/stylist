import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { stat, readFile, readdir, rm, writeFile, link } from 'node:fs/promises';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';

const item = z.object({
  label: z.string().min(1).max(85),
  image: z
    .string()
    .max(9_000_000)
    .regex(/^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$/),
});
const keyId = z.union([z.literal('portrait'), z.uuid()]);
// Encrypted photos are immutable. Keep only labels for unchanged files in memory.
const labels = new Map<string, { mtime: number; label: string }>();
export class PrivateGallery {
  constructor(
    private readonly owner: string,
    private readonly root = '/var/lib/stylist-fitting',
    private readonly keyFile = '/run/fitting-key/key',
  ) {
    if (!/^[a-f0-9]{64}$/.test(owner)) throw new DomainError('NOT_FOUND');
  }
  private path(id: string) {
    return this.root + '/' + this.owner + '-' + keyId.parse(id) + '.bin';
  }
  private async cipherKey() {
    return readFile(this.keyFile);
  }
  async list() {
    const prefix = this.owner + '-';
    const ids = (await readdir(this.root))
      .filter((n) => n.startsWith(prefix) && n.endsWith('.bin'))
      .map((n) => keyId.parse(n.slice(prefix.length, -4)))
      .sort();
    const summaries = [];
    for (const id of ids) {
      const path = this.path(id);
      const mtime = (await stat(path)).mtimeMs;
      const cached = labels.get(path);
      if (id !== 'portrait' && cached?.mtime === mtime) {
        summaries.push({ id, label: cached.label, image: '' });
        continue;
      }
      const row = await this.read(id);
      if (labels.size >= 64) labels.clear();
      labels.set(path, { mtime, label: row.label });
      summaries.push({ id, label: row.label, image: id === 'portrait' ? row.image : '' });
    }
    return summaries;
  }
  async read(id: string) {
    const path = this.path(id);
    const data = await readFile(path);
    const decipher = createDecipheriv('aes-256-gcm', await this.cipherKey(), data.subarray(0, 12));
    decipher.setAAD(Buffer.from(this.owner + ':' + id));
    decipher.setAuthTag(data.subarray(12, 28));
    const raw = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
    return item.parse(JSON.parse(raw.toString('utf8')));
  }
  async save(id: string, label: string, image: string) {
    const path = this.path(id);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', await this.cipherKey(), iv);
    cipher.setAAD(Buffer.from(this.owner + ':' + id));
    const data = Buffer.concat([
      cipher.update(JSON.stringify(item.parse({ label, image }))),
      cipher.final(),
    ]);
    const temp = path + '.' + iv.toString('hex') + '.tmp';
    try {
      await writeFile(temp, Buffer.concat([iv, cipher.getAuthTag(), data]), {
        flag: 'wx',
        mode: 0o600,
      });
      await link(temp, path);
    } finally {
      await rm(temp, { force: true });
    }
  }
  async remove(id: string) {
    labels.delete(this.path(id));
    await rm(this.path(id), { force: true });
  }
}
