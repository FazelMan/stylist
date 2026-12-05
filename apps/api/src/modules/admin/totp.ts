import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

/** RFC 6238 TOTP: HMAC-SHA1, 30-second steps, 6 digits (what authenticator apps use). */
const STEP_MS = 30_000;
const DIGITS = 6;

export function hotp(key: Buffer, counter: bigint): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(counter);
  const h = createHmac('sha1', key).update(msg).digest();
  const offset = (h[h.length - 1] ?? 0) & 0xf;
  const code = (h.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(code).padStart(DIGITS, '0');
}

export function totp(key: Buffer, at: number = Date.now()): string {
  return hotp(key, BigInt(Math.floor(at / STEP_MS)));
}

/**
 * Checks `code` against the current step and one step either side (clock drift). Returns the
 * matched step, so the caller can refuse a code that was already used.
 */
export function verifyTotp(key: Buffer, code: string, at: number = Date.now()): bigint | null {
  if (!/^\d{6}$/.test(code)) return null;
  const step = BigInt(Math.floor(at / STEP_MS));
  for (const d of [0n, -1n, 1n]) {
    const expected = Buffer.from(hotp(key, step + d));
    if (timingSafeEqual(expected, Buffer.from(code))) return step + d;
  }
  return null;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 4648 base32 without padding (otpauth:// secrets). */
export function base32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET.charAt((value << (5 - bits)) & 31);
  return out;
}

export function newTotpSecret(): Buffer {
  return randomBytes(20);
}

/** AES-256-GCM with a key derived from TOTP_ENC_KEY; stored as v1:<iv>:<tag>:<data> (base64). */
export function encryptSecret(secret: Buffer, encKey: string): string {
  const key = createHash('sha256').update(encKey).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(secret), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), data]
    .map((p) => (typeof p === 'string' ? p : p.toString('base64')))
    .join(':');
}

export function decryptSecret(stored: string, encKey: string): Buffer {
  const [version, iv, tag, data] = stored.split(':');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('unknown TOTP secret format');
  const key = createHash('sha256').update(encKey).digest();
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]);
}
