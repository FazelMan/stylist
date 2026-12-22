// ADR 0075: proxy links → sing-box members. Every link here is made up (documentation addresses,
// random UUIDs and keys); none is a real server.
import { describe, expect, it } from 'vitest';
import { LinkError, parseLink } from '../../src/modules/admin/egress/link-parser';

const UUID = '3f1c2b9e-8a4d-4c1e-9b7a-2d5e6f708192';
const WG_PRIV = 'yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk=';
const WG_PUB = 'xTIBA5rboUvnH4htodjb6e697QjLERt1NAB4mZqp8Dg=';

const reason = (link: string) => {
  try {
    parseLink(link);
  } catch (err) {
    return err instanceof LinkError ? err.reason : 'OTHER';
  }
  return 'PARSED';
};

describe('parseLink', () => {
  it('reads vless with REALITY and uTLS', () => {
    const p = parseLink(
      `vless://${UUID}@vpn.example.com:443?security=reality&sni=www.example.org&pbk=AbCdEf123&sid=ab12&fp=firefox&flow=xtls-rprx-vision&type=tcp#name`,
    );
    expect(p).toMatchObject({
      type: 'vless',
      host: 'vpn.example.com',
      port: 443,
      kind: 'outbound',
    });
    expect(p.config).toEqual({
      type: 'vless',
      server: 'vpn.example.com',
      server_port: 443,
      uuid: UUID,
      flow: 'xtls-rprx-vision',
      tls: {
        enabled: true,
        server_name: 'www.example.org',
        utls: { enabled: true, fingerprint: 'firefox' },
        reality: { enabled: true, public_key: 'AbCdEf123', short_id: 'ab12' },
      },
      packet_encoding: 'xudp',
    });
  });

  it('reads vless over websocket TLS', () => {
    const p = parseLink(
      `vless://${UUID}@203.0.113.7:8443?security=tls&type=ws&path=%2Fws&host=cdn.example.com&sni=cdn.example.com`,
    );
    expect(p.config.transport).toEqual({
      type: 'ws',
      path: '/ws',
      headers: { Host: 'cdn.example.com' },
    });
    expect(p.config.tls).toEqual({ enabled: true, server_name: 'cdn.example.com' });
  });

  it('reads vmess (base64 JSON)', () => {
    const body = Buffer.from(
      JSON.stringify({
        v: '2',
        ps: 'x',
        add: 'vm.example.net',
        port: '2053',
        id: UUID,
        aid: '0',
        net: 'grpc',
        path: 'svc',
        tls: 'tls',
        sni: 'vm.example.net',
      }),
    ).toString('base64');
    const p = parseLink(`vmess://${body}`);
    expect(p).toMatchObject({ type: 'vmess', host: 'vm.example.net', port: 2053 });
    expect(p.config).toMatchObject({
      security: 'auto',
      alter_id: 0,
      transport: { type: 'grpc', service_name: 'svc' },
      tls: { enabled: true, server_name: 'vm.example.net' },
    });
  });

  it('reads trojan with TLS on by default', () => {
    const p = parseLink('trojan://s3cret@tr.example.com:443?sni=tr.example.com#t');
    expect(p.config).toMatchObject({
      type: 'trojan',
      password: 's3cret',
      tls: { enabled: true, server_name: 'tr.example.com' },
    });
  });

  it('reads shadowsocks in SIP002 and legacy forms', () => {
    const info = Buffer.from('chacha20-ietf-poly1305:pa:ss').toString('base64url');
    const sip = parseLink(`ss://${info}@198.51.100.4:8388#s`);
    expect(sip.config).toMatchObject({
      type: 'shadowsocks',
      server: '198.51.100.4',
      server_port: 8388,
      method: 'chacha20-ietf-poly1305',
      password: 'pa:ss',
    });
    const legacy = Buffer.from('aes-256-gcm:pw@ss.example.com:443').toString('base64');
    expect(parseLink(`ss://${legacy}`).config).toMatchObject({
      method: 'aes-256-gcm',
      password: 'pw',
    });
    expect(reason(`ss://${Buffer.from('rc4-md5:x').toString('base64')}@ss.example.com:1`)).toBe(
      'SS_METHOD',
    );
  });

  it('reads hysteria2 and tuic', () => {
    const hy = parseLink(
      'hy2://auth@hy.example.com:443?sni=hy.example.com&obfs=salamander&obfs-password=o',
    );
    expect(hy.config).toMatchObject({
      type: 'hysteria2',
      password: 'auth',
      obfs: { type: 'salamander', password: 'o' },
      tls: { enabled: true, server_name: 'hy.example.com' },
    });
    const tu = parseLink(`tuic://${UUID}:pw@tu.example.com:443?congestion_control=bbr&alpn=h3`);
    expect(tu.config).toMatchObject({
      type: 'tuic',
      uuid: UUID,
      password: 'pw',
      tls: { enabled: true, alpn: ['h3'] },
    });
  });

  it('reads a wg-quick file as a sing-box endpoint', () => {
    const conf = `[Interface]
PrivateKey = ${WG_PRIV}
Address = 10.8.0.2/32, fd00::2/128
MTU = 1280
DNS = 1.1.1.1

[Peer]
PublicKey = ${WG_PUB}
Endpoint = wg.example.com:51820
AllowedIPs = 0.0.0.0/0
PersistentKeepalive = 25`;
    const p = parseLink(conf);
    expect(p).toMatchObject({
      type: 'wireguard',
      kind: 'endpoint',
      host: 'wg.example.com',
      port: 51820,
    });
    expect(p.config).toEqual({
      type: 'wireguard',
      address: ['10.8.0.2/32', 'fd00::2/128'],
      private_key: WG_PRIV,
      mtu: 1280,
      peers: [
        {
          address: 'wg.example.com',
          port: 51820,
          public_key: WG_PUB,
          allowed_ips: ['0.0.0.0/0', '::/0'],
          persistent_keepalive_interval: 25,
        },
      ],
    });
    expect(reason(conf.replace(WG_PUB, 'short'))).toBe('WG_KEY');
  });

  it('reads ssh with a password or a private key, socks and http', () => {
    expect(parseLink('ssh://root:pw@ssh.example.com:22').config).toMatchObject({
      type: 'ssh',
      user: 'root',
      password: 'pw',
    });
    const key = '-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----';
    expect(parseLink(`ssh://tunnel@ssh.example.com:2222\n${key}`).config).toMatchObject({
      user: 'tunnel',
      private_key: key,
    });
    expect(reason('ssh://tunnel@ssh.example.com:22')).toBe('SSH_AUTH');
    expect(parseLink('socks5://u:p@socks.example.com:1080').config).toMatchObject({
      type: 'socks',
      version: '5',
      username: 'u',
    });
    expect(parseLink('http://proxy.example.com').port).toBe(80);
    expect(parseLink('https://proxy.example.com').config).toMatchObject({
      tls: { enabled: true, server_name: 'proxy.example.com' },
    });
  });

  it('reads the account JSON of an SSH client app (SSH-Direct)', () => {
    const account = {
      host: '203.0.113.9',
      port: 22,
      username: 'first.last-ab1',
      password: 'made:up@pw',
      udpPort: 0,
      proto: 'SSH-Direct',
      name: 'first.last-ab1',
    };
    expect(parseLink(JSON.stringify(account))).toEqual({
      type: 'ssh',
      host: '203.0.113.9',
      port: 22,
      kind: 'outbound',
      config: {
        type: 'ssh',
        server: '203.0.113.9',
        server_port: 22,
        user: 'first.last-ab1',
        password: 'made:up@pw',
      },
    });
    const without = (over: object) => reason(JSON.stringify({ ...account, ...over }));
    expect(without({ port: '2222' })).toBe('PARSED');
    expect(without({ proto: undefined, port: undefined })).toBe('PARSED');
    expect(without({ proto: 'SSH-TLS' })).toBe('SSH_PROTO');
    expect(without({ username: '' })).toBe('SSH_USER');
    expect(without({ password: '' })).toBe('SSH_AUTH');
    expect(without({ host: '127.0.0.1' })).toBe('HOST');
    expect(without({ port: 0 })).toBe('PORT');
  });

  it('accepts sing-box JSON without tag or detour', () => {
    const p = parseLink(
      JSON.stringify({
        type: 'trojan',
        tag: 'x',
        server: 'j.example.com',
        server_port: 443,
        password: 'p',
      }),
    );
    expect(p.config).not.toHaveProperty('tag');
    expect(reason(JSON.stringify({ type: 'direct' }))).toBe('TYPE');
    expect(
      reason(
        JSON.stringify({ type: 'socks', server: 'j.example.com', server_port: 1, detour: 'x' }),
      ),
    ).toBe('JSON_DETOUR');
  });

  it('refuses loopback, metadata and malformed hosts and unknown schemes', () => {
    expect(reason('socks5://127.0.0.1:1080')).toBe('HOST');
    expect(reason('socks5://169.254.169.254:80')).toBe('HOST');
    expect(reason('socks5://[::1]:1080')).toBe('HOST');
    expect(reason('socks5://localhost:1080')).toBe('HOST');
    expect(reason('socks5://redis:6379')).toBe('HOST');
    expect(reason(`vless://${UUID}@vpn.example.com:0`)).toBe('PORT');
    expect(reason('ftp://x.example.com:21')).toBe('SCHEME');
    expect(reason('vless://not-a-uuid@vpn.example.com:443')).toBe('UUID');
    expect(reason('trojan://p@x.example.com:443 extra')).toBe('WHITESPACE');
  });
});
