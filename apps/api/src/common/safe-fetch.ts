import { type LookupAddress, lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';

/**
 * Outbound requests to addresses a seller typed (feed URL, webhook URL; ADR 0026). SSRF rules of
 * docs/04: https only, no credentials in the URL, no redirect, and every address the host resolves
 * to is checked when the socket connects (not only before), so DNS rebinding cannot reach the
 * internal network. Size and time are capped.
 */

export type SafeFetchCode = 'URL_INVALID' | 'ADDRESS_BLOCKED' | 'TIMEOUT' | 'TOO_LARGE' | 'NETWORK';

/** A failed request; `code` is safe to store and show (no URL, no address). */
export class SafeFetchError extends Error {
  constructor(readonly code: SafeFetchCode) {
    super(code);
  }
}

/** The 8 hextets of an IPv6 address in any notation (`::`, embedded IPv4), or null. */
function ipv6Words(ip: string): number[] | null {
  let v = ip.toLowerCase().split('%')[0] ?? '';
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(v);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number];
    v = `${v.slice(0, v4.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = v.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const parts = [...head, ...Array<string>(Math.max(fill, 0)).fill('0'), ...tail];
  if (parts.length !== 8) return null;
  const words = parts.map((p) => parseInt(p || '0', 16));
  return words.some((w) => Number.isNaN(w) || w < 0 || w > 0xffff) ? null : words;
}

function privateV4(ip: string): boolean {
  const [a = 0, b = 0] = ip.split('.').map(Number);
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

/**
 * Loopback, private, link-local, CGNAT, multicast and reserved ranges (IPv4 and IPv6). IPv6 is
 * read in every notation: `::ffff:7f00:1` (how URL writes `[::ffff:127.0.0.1]`) is loopback too,
 * as are IPv4-compatible and NAT64 (64:ff9b::/96) forms of a private IPv4 address.
 */
export function privateAddress(ip: string): boolean {
  if (isIP(ip) !== 6) return privateV4(ip);
  const w = ipv6Words(ip);
  if (!w) return true; // unparseable: refuse
  const [w0 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, w5 = 0, w6 = 0, w7 = 0] = w;
  const embedded = `${String(w6 >> 8)}.${String(w6 & 0xff)}.${String(w7 >> 8)}.${String(w7 & 0xff)}`;
  const zeroHead = w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0;
  if (zeroHead && w5 === 0 && w6 === 0 && (w7 === 0 || w7 === 1)) return true; // :: and ::1
  if (zeroHead && (w5 === 0xffff || w5 === 0)) return privateV4(embedded); // mapped, compatible
  if (w0 === 0x64 && w1 === 0xff9b && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0) {
    return privateV4(embedded); // NAT64
  }
  if ((w0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((w0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((w0 & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (deprecated)
  if ((w0 & 0xff00) === 0xff00) return true; // multicast
  if (w0 === 0x2001 && w1 === 0xdb8) return true; // documentation
  return false;
}

export interface SafeUrlOptions {
  /** Development and tests only: http:// and private addresses. */
  allowPrivate: boolean;
}

/** Shape of the URL (no network): https (http only when allowed), no credentials, no fragment. */
export function checkUrl(raw: string, opts: SafeUrlOptions): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SafeFetchError('URL_INVALID');
  }
  const okProtocol = url.protocol === 'https:' || (opts.allowPrivate && url.protocol === 'http:');
  if (!okProtocol || url.username || url.password || url.hash) {
    throw new SafeFetchError('URL_INVALID');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!opts.allowPrivate && (host === 'localhost' || host.endsWith('.localhost'))) {
    throw new SafeFetchError('ADDRESS_BLOCKED');
  }
  if (!opts.allowPrivate && isIP(host) && privateAddress(host)) {
    throw new SafeFetchError('ADDRESS_BLOCKED');
  }
  return url;
}

export interface SafeFetchOptions extends SafeUrlOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  maxBytes: number;
}

export interface SafeResponse {
  status: number;
  headers: Record<string, string | undefined>;
  body: Buffer;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/** dns.lookup that refuses a host with any private address (runs at connect time). */
function guardedLookup(allowPrivate: boolean) {
  return (hostname: string, options: { all?: boolean }, callback: LookupCallback): void => {
    dnsLookup(hostname, { all: true }, (err, addresses) => {
      if (err) {
        callback(err, '');
        return;
      }
      if (
        addresses.length === 0 ||
        (!allowPrivate && addresses.some((a) => privateAddress(a.address)))
      ) {
        callback(Object.assign(new SafeFetchError('ADDRESS_BLOCKED'), { code: 'EBLOCKED' }), '');
        return;
      }
      if (options.all) {
        callback(null, addresses);
        return;
      }
      const first = addresses[0] as LookupAddress;
      callback(null, first.address, first.family);
    });
  };
}

/** One request; a 3xx is returned as is (never followed). */
export async function safeFetch(raw: string, opts: SafeFetchOptions): Promise<SafeResponse> {
  const url = checkUrl(raw, opts);
  const client = url.protocol === 'https:' ? https : http;
  return new Promise<SafeResponse>((resolve, reject) => {
    let settled = false;
    const fail = (code: SafeFetchCode) => {
      if (settled) return;
      settled = true;
      reject(new SafeFetchError(code));
    };
    const req = client.request(
      url,
      {
        method: opts.method ?? 'GET',
        headers: { 'user-agent': 'StylistBot/1.0', ...opts.headers },
        lookup: guardedLookup(opts.allowPrivate),
        timeout: opts.timeoutMs,
      },
      (res) => {
        const declared = Number(res.headers['content-length'] ?? '0');
        if (declared > opts.maxBytes) {
          res.destroy();
          fail('TOO_LARGE');
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > opts.maxBytes) {
            res.destroy();
            fail('TOO_LARGE');
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (settled) return;
          settled = true;
          const headers: Record<string, string | undefined> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            headers[k] = Array.isArray(v) ? v.join(', ') : v;
          }
          resolve({ status: res.statusCode ?? 0, headers, body: Buffer.concat(chunks) });
        });
        res.on('error', () => {
          fail('NETWORK');
        });
      },
    );
    const timer = setTimeout(() => {
      req.destroy();
      fail('TIMEOUT');
    }, opts.timeoutMs);
    req.on('timeout', () => {
      req.destroy();
      fail('TIMEOUT');
    });
    req.on('error', (err) => {
      fail(err instanceof SafeFetchError ? err.code : 'NETWORK');
    });
    req.on('close', () => {
      clearTimeout(timer);
    });
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}
