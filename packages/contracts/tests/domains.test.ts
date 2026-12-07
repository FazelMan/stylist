import { describe, expect, it } from 'vitest';
import { classifyHost, domainTxtValue, normalizeHostname, storefrontRewritePath } from '../src';

describe('normalizeHostname', () => {
  it('drops scheme, path, port and trailing dot', () => {
    expect(normalizeHostname('HTTPS://Shop.Example.com:443/path')).toBe('shop.example.com');
    expect(normalizeHostname('example.ir.')).toBe('example.ir');
  });

  it('refuses IPs, single labels and bad labels', () => {
    expect(normalizeHostname('127.0.0.1')).toBeNull();
    expect(normalizeHostname('localhost')).toBeNull();
    expect(normalizeHostname('-bad.example.com')).toBeNull();
    expect(normalizeHostname('a_b.example.com')).toBeNull();
    expect(normalizeHostname('')).toBeNull();
  });
});

describe('classifyHost (ADR 0025)', () => {
  const root = 'stylist.ir';

  it('maps a shop subdomain to its slug', () => {
    expect(classifyHost('mahsa-shop.stylist.ir', root)).toEqual({
      kind: 'subdomain',
      slug: 'mahsa-shop',
    });
    expect(classifyHost('Mahsa-Shop.Stylist.ir:3000', root)).toEqual({
      kind: 'subdomain',
      slug: 'mahsa-shop',
    });
  });

  it('keeps the platform hosts and reserved subdomains', () => {
    expect(classifyHost('stylist.ir', root)).toEqual({ kind: 'platform' });
    expect(classifyHost('www.stylist.ir', root)).toEqual({ kind: 'platform' });
    expect(classifyHost('api.stylist.ir', root)).toEqual({ kind: 'platform' });
    expect(classifyHost('a.b.stylist.ir', root)).toEqual({ kind: 'platform' });
    expect(classifyHost('localhost:3000', root)).toEqual({ kind: 'platform' });
  });

  it('treats any other host as a possible custom domain', () => {
    expect(classifyHost('www.mahsa.com', root)).toEqual({
      kind: 'custom',
      hostname: 'www.mahsa.com',
    });
  });

  it('is the platform everywhere without a root domain', () => {
    expect(classifyHost('mahsa-shop.stylist.ir', null)).toEqual({ kind: 'platform' });
  });

  it('builds the TXT value', () => {
    expect(domainTxtValue('abc')).toBe('stylist-verify=abc');
  });
});

describe('storefrontRewritePath', () => {
  it('maps shop-host paths into /s/{slug}', () => {
    expect(storefrontRewritePath('/', 'mahsa')).toBe('/s/mahsa');
    expect(storefrontRewritePath('/p/abc', 'mahsa')).toBe('/s/mahsa/p/abc');
    expect(storefrontRewritePath('/cart', 'mahsa')).toBe('/s/mahsa/cart');
  });

  it('serves sign-in, account, payment and /s/ links as they are', () => {
    for (const p of [
      '/login',
      '/account',
      '/account/orders/x',
      '/pay/fake/F1',
      '/s/mahsa/p/1',
      '/legal/privacy',
    ]) {
      expect(storefrontRewritePath(p, 'mahsa')).toBeNull();
    }
    expect(storefrontRewritePath('/loginx', 'mahsa')).toBe('/s/mahsa/loginx');
  });
});
