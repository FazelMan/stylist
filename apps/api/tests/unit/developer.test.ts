// M2.7 (ADR 0026): outbound request guard (SSRF), webhook signature and backoff, site origins.
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SafeFetchError, checkUrl, privateAddress, safeFetch } from '../../src/common/safe-fetch';
import { normalizeOrigin } from '../../src/modules/integrations/developer/sites.service';
import {
  WEBHOOK_BACKOFF_MINUTES,
  WEBHOOK_MAX_ATTEMPTS,
  signWebhook,
  verifyWebhook,
} from '../../src/modules/integrations/developer/webhook-signature';

let server: Server;
let base = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data' }).end();
    } else if (req.url === '/big') {
      res.writeHead(200).end(Buffer.alloc(4096, 'x'));
    } else if (req.url === '/slow') {
      setTimeout(() => res.writeHead(200).end('late'), 500);
    } else {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('سلام');
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterAll(() => {
  server.close();
});

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'OK';
  } catch (err) {
    return err instanceof SafeFetchError ? err.code : String(err);
  }
};

describe('privateAddress', () => {
  it.each([
    ['127.0.0.1', true],
    ['10.2.3.4', true],
    ['172.16.0.1', true],
    ['172.32.0.1', false],
    ['192.168.1.10', true],
    ['169.254.169.254', true],
    ['100.64.0.1', true],
    ['0.0.0.0', true],
    ['::1', true],
    ['fd00::1', true],
    ['fe80::1', true],
    ['::ffff:10.0.0.1', true],
    // How WHATWG URL writes [::ffff:127.0.0.1] and [::ffff:169.254.169.254].
    ['::ffff:7f00:1', true],
    ['::ffff:a9fe:a9fe', true],
    ['0:0:0:0:0:ffff:7f00:1', true],
    ['::7f00:1', true],
    ['64:ff9b::a00:1', true],
    ['fec0::1', true],
    ['::ffff:b98f:e90a', false],
    ['185.143.233.10', false],
    ['2a01:5ec0::1', false],
  ])('%s → %s', (ip, expected) => {
    expect(privateAddress(ip)).toBe(expected);
  });
});

describe('checkUrl', () => {
  it('https only, no credentials or fragment, no private host in production', () => {
    expect(checkUrl('https://shop.example.ir/feed.xml', { allowPrivate: false }).host).toBe(
      'shop.example.ir',
    );
    for (const bad of [
      'http://shop.example.ir/feed.xml',
      'ftp://shop.example.ir/x',
      'https://user:pass@shop.example.ir/x',
      'https://shop.example.ir/x#y',
      'not a url',
    ]) {
      expect(() => checkUrl(bad, { allowPrivate: false })).toThrow(SafeFetchError);
    }
    for (const blocked of [
      'https://localhost/x',
      'https://127.0.0.1/x',
      'https://[::1]/x',
      'https://[::ffff:127.0.0.1]/x',
      'https://[::ffff:169.254.169.254]/latest',
    ]) {
      expect(() => checkUrl(blocked, { allowPrivate: false })).toThrow('ADDRESS_BLOCKED');
    }
    expect(() => checkUrl('http://127.0.0.1:8080/x', { allowPrivate: true })).not.toThrow();
  });
});

describe('safeFetch', () => {
  it('reads a body when private addresses are allowed (development and tests)', async () => {
    const res = await safeFetch(`${base}/ok`, {
      allowPrivate: true,
      timeoutMs: 2000,
      maxBytes: 1000,
    });
    expect(res.status).toBe(200);
    expect(res.body.toString('utf8')).toBe('سلام');
  });

  it('refuses a private address when private addresses are not allowed', async () => {
    const port = (server.address() as AddressInfo).port;
    expect(
      await codeOf(
        safeFetch(`https://127.0.0.1:${String(port)}/ok`, {
          allowPrivate: false,
          timeoutMs: 2000,
          maxBytes: 1000,
        }),
      ),
    ).toBe('ADDRESS_BLOCKED');
  });

  it('never follows a redirect', async () => {
    const res = await safeFetch(`${base}/redirect`, {
      allowPrivate: true,
      timeoutMs: 2000,
      maxBytes: 1000,
    });
    expect(res.status).toBe(302);
    expect(res.body.length).toBe(0);
  });

  it('caps size and time', async () => {
    expect(
      await codeOf(
        safeFetch(`${base}/big`, { allowPrivate: true, timeoutMs: 2000, maxBytes: 1000 }),
      ),
    ).toBe('TOO_LARGE');
    expect(
      await codeOf(
        safeFetch(`${base}/slow`, { allowPrivate: true, timeoutMs: 100, maxBytes: 1000 }),
      ),
    ).toBe('TIMEOUT');
  });
});

describe('webhook signature', () => {
  const body = JSON.stringify({ id: 'd1', event: 'ping', shopId: 's1', data: {} });

  it('verifies only with the same secret, body and a fresh timestamp', () => {
    const now = 1_800_000_000;
    const ts = String(now);
    const signature = signWebhook('whsec_a', ts, body);
    expect(signature).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(verifyWebhook('whsec_a', { signature, timestamp: ts }, body, now)).toBe(true);
    expect(verifyWebhook('whsec_b', { signature, timestamp: ts }, body, now)).toBe(false);
    expect(verifyWebhook('whsec_a', { signature, timestamp: ts }, `${body} `, now)).toBe(false);
    expect(verifyWebhook('whsec_a', { signature, timestamp: ts }, body, now + 301)).toBe(false);
    expect(verifyWebhook('whsec_a', { signature: 'sha256=00', timestamp: ts }, body, now)).toBe(
      false,
    );
  });

  it('8 attempts over about 22 hours', () => {
    expect(WEBHOOK_MAX_ATTEMPTS).toBe(8);
    const total = WEBHOOK_BACKOFF_MINUTES.reduce((a, b) => a + b, 0);
    expect(total / 60).toBeGreaterThan(20);
    expect(total / 60).toBeLessThan(24);
  });
});

describe('site origins', () => {
  it('keeps scheme, host and port only, in lower case', () => {
    expect(normalizeOrigin('https://Shop.Example.ir/p/1?x=2', false)).toBe(
      'https://shop.example.ir',
    );
    expect(normalizeOrigin('https://shop.example.ir:8443', false)).toBe(
      'https://shop.example.ir:8443',
    );
    expect(normalizeOrigin('http://shop.example.ir', false)).toBeNull();
    expect(normalizeOrigin('http://localhost:3001', true)).toBe('http://localhost:3001');
    expect(normalizeOrigin('javascript:alert(1)', true)).toBeNull();
  });
});
