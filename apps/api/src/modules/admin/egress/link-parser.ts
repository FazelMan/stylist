import { isIP } from 'node:net';
import type { EgressType } from '@stylist/contracts';

/**
 * ADR 0075: turns a proxy share link (or a wg-quick file, or sing-box JSON) into the sing-box
 * config of one member. The result goes to Vault as is; only type, host and port reach the
 * database. A link that cannot be read is refused on save (EGRESS_LINK_INVALID), so the egress
 * service never sees a member it cannot render. Messages are fixed codes, never the link.
 */

export type ParsedProxy = {
  type: EgressType;
  host: string;
  port: number;
  /** WireGuard is an endpoint in sing-box ≥ 1.11; everything else an outbound. */
  kind: 'outbound' | 'endpoint';
  /** sing-box config without `tag` (the egress service sets it). */
  config: Record<string, unknown>;
};

export class LinkError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'LinkError';
  }
}

type Obj = Record<string, unknown>;

const HOSTNAME =
  /^(?=.{1,253}$)([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z0-9-]{2,63}$/;

/** A public server name or address: no loopback, unspecified or link-local (metadata) hosts. */
export function checkHost(raw: string): string {
  const host = raw.replace(/^\[|\]$/g, '').toLowerCase();
  const ip = isIP(host);
  if (ip === 4) {
    const [a, b] = host.split('.').map(Number) as [number, number];
    if (a === 127 || a === 0 || (a === 169 && b === 254) || a >= 224) throw new LinkError('HOST');
    return host;
  }
  if (ip === 6) {
    if (host === '::1' || host === '::' || host.startsWith('fe80:')) throw new LinkError('HOST');
    return host;
  }
  if (!HOSTNAME.test(host) || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw new LinkError('HOST');
  }
  return host;
}

function checkPort(raw: string | number | undefined): number {
  const port = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new LinkError('PORT');
  return port;
}

function b64(text: string): string {
  const clean = text.trim().replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new LinkError('BASE64');
  return Buffer.from(clean, 'base64').toString('utf8');
}

const truthy = (v: string | null | undefined) => v === '1' || v === 'true';
const list = (v: string | null | undefined) =>
  v
    ? v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
const decode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    throw new LinkError('ENCODING');
  }
};

/** URL with a custom scheme: host, port, user and password, query. */
function url(link: string, defaultPort?: number) {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    throw new LinkError('URL');
  }
  return {
    host: checkHost(u.hostname),
    // WHATWG URL drops a special scheme's default port (http://h:80 has port '').
    port: checkPort(u.port || defaultPort),
    user: decode(u.username),
    pass: decode(u.password),
    q: u.searchParams,
  };
}

function compact(o: Obj): Obj {
  return Object.fromEntries(
    Object.entries(o).filter(
      ([, v]) =>
        v !== undefined &&
        v !== '' &&
        !(typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0),
    ),
  );
}

function tls(q: URLSearchParams, host: string, forced = false): Obj | undefined {
  const security = q.get('security') ?? (forced ? 'tls' : '');
  if (security !== 'tls' && security !== 'reality' && security !== 'xtls') return undefined;
  const fp = q.get('fp');
  const reality =
    security === 'reality'
      ? compact({ enabled: true, public_key: q.get('pbk') ?? '', short_id: q.get('sid') ?? '' })
      : undefined;
  if (reality && !reality.public_key) throw new LinkError('REALITY_KEY');
  return compact({
    enabled: true,
    server_name: q.get('sni') ?? q.get('peer') ?? (isIP(host) ? undefined : host),
    insecure: truthy(q.get('allowInsecure')) || truthy(q.get('insecure')) || undefined,
    alpn: list(q.get('alpn')),
    // REALITY needs uTLS; a share link without fp gets chrome (what clients use by default).
    utls: fp || reality ? { enabled: true, fingerprint: fp ?? 'chrome' } : undefined,
    reality,
  });
}

function transport(
  net: string | null,
  q: { path?: string | null; host?: string | null; service?: string | null },
): Obj | undefined {
  switch (net ?? 'tcp') {
    case 'tcp':
    case 'raw':
    case '':
      return undefined;
    case 'ws':
      return compact({
        type: 'ws',
        path: q.path || '/',
        headers: q.host ? { Host: q.host } : undefined,
      });
    case 'grpc':
      return compact({ type: 'grpc', service_name: q.service ?? '' });
    case 'http':
    case 'h2':
      return compact({ type: 'http', path: q.path || undefined, host: list(q.host) });
    case 'httpupgrade':
      return compact({ type: 'httpupgrade', path: q.path || '/', host: q.host || undefined });
    default:
      throw new LinkError('TRANSPORT');
  }
}

function vless(link: string): ParsedProxy {
  const { host, port, user, q } = url(link);
  if (!/^[0-9a-f-]{32,36}$/i.test(user)) throw new LinkError('UUID');
  const config = compact({
    type: 'vless',
    server: host,
    server_port: port,
    uuid: user,
    flow: q.get('flow') || undefined,
    tls: tls(q, host),
    transport: transport(q.get('type'), {
      path: q.get('path'),
      host: q.get('host'),
      service: q.get('serviceName'),
    }),
    packet_encoding: 'xudp',
  });
  return { type: 'vless', host, port, kind: 'outbound', config };
}

function vmess(link: string): ParsedProxy {
  let j: Obj;
  try {
    j = JSON.parse(b64(link.slice('vmess://'.length))) as Obj;
  } catch (err) {
    if (err instanceof LinkError) throw err;
    throw new LinkError('JSON');
  }
  const s = (k: string) =>
    typeof j[k] === 'string' || typeof j[k] === 'number' ? String(j[k]) : '';
  const host = checkHost(s('add'));
  const port = checkPort(s('port'));
  if (!/^[0-9a-f-]{32,36}$/i.test(s('id'))) throw new LinkError('UUID');
  const q = new URLSearchParams();
  if (s('tls') === 'tls') q.set('security', 'tls');
  if (s('sni')) q.set('sni', s('sni'));
  if (s('alpn')) q.set('alpn', s('alpn'));
  if (s('fp')) q.set('fp', s('fp'));
  const config = compact({
    type: 'vmess',
    server: host,
    server_port: port,
    uuid: s('id'),
    security: s('scy') || 'auto',
    alter_id: Number(s('aid') || 0),
    tls: tls(q, host),
    transport: transport(s('net'), {
      path: s('path'),
      host: s('host'),
      service: s('path'),
    }),
  });
  return { type: 'vmess', host, port, kind: 'outbound', config };
}

function trojan(link: string): ParsedProxy {
  const { host, port, user, q } = url(link);
  if (!user) throw new LinkError('PASSWORD');
  const config = compact({
    type: 'trojan',
    server: host,
    server_port: port,
    password: user,
    tls: tls(q, host, true),
    transport: transport(q.get('type'), {
      path: q.get('path'),
      host: q.get('host'),
      service: q.get('serviceName'),
    }),
  });
  return { type: 'trojan', host, port, kind: 'outbound', config };
}

const SS_METHODS = new Set([
  'aes-128-gcm',
  'aes-192-gcm',
  'aes-256-gcm',
  'chacha20-ietf-poly1305',
  'xchacha20-ietf-poly1305',
  '2022-blake3-aes-128-gcm',
  '2022-blake3-aes-256-gcm',
  '2022-blake3-chacha20-poly1305',
  'none',
]);

function shadowsocks(link: string): ParsedProxy {
  let rest = link.slice('ss://'.length).split('#')[0] ?? '';
  // SIP002 (`ss://b64(method:pass)@host:port`) or the legacy all-base64 form.
  if (!rest.includes('@')) rest = b64(rest.split('?')[0] ?? '');
  const at = rest.lastIndexOf('@');
  const info = rest.slice(0, at);
  const plain = info.includes(':') ? decode(info) : b64(decode(info));
  const colon = plain.indexOf(':');
  const method = plain.slice(0, colon).toLowerCase();
  const password = plain.slice(colon + 1);
  if (colon < 1 || !SS_METHODS.has(method) || !password) throw new LinkError('SS_METHOD');
  const { host, port, q } = url(`ss://x@${rest.slice(at + 1)}`);
  const plugin = q.get('plugin');
  const [name, ...opts] = plugin ? decode(plugin).split(';') : [];
  if (name && name !== 'obfs-local' && name !== 'v2ray-plugin') throw new LinkError('SS_PLUGIN');
  const config = compact({
    type: 'shadowsocks',
    server: host,
    server_port: port,
    method,
    password,
    plugin: name,
    plugin_opts: opts.length ? opts.join(';') : undefined,
  });
  return { type: 'shadowsocks', host, port, kind: 'outbound', config };
}

function hysteria2(link: string): ParsedProxy {
  const { host, port, user, pass, q } = url(link.replace(/^hy2:\/\//, 'hysteria2://'));
  const password = pass ? `${user}:${pass}` : user;
  if (!password) throw new LinkError('PASSWORD');
  const obfs = q.get('obfs');
  const config = compact({
    type: 'hysteria2',
    server: host,
    server_port: port,
    password,
    obfs:
      obfs === 'salamander'
        ? { type: 'salamander', password: q.get('obfs-password') ?? '' }
        : undefined,
    tls: tls(q, host, true),
  });
  return { type: 'hysteria2', host, port, kind: 'outbound', config };
}

function tuic(link: string): ParsedProxy {
  const { host, port, user, pass, q } = url(link);
  if (!/^[0-9a-f-]{32,36}$/i.test(user) || !pass) throw new LinkError('UUID');
  const forced = new URLSearchParams(q);
  if (!forced.get('alpn')) forced.set('alpn', 'h3');
  if (q.get('allow_insecure')) forced.set('allowInsecure', q.get('allow_insecure') ?? '');
  const config = compact({
    type: 'tuic',
    server: host,
    server_port: port,
    uuid: user,
    password: pass,
    congestion_control: q.get('congestion_control') ?? 'bbr',
    udp_relay_mode: q.get('udp_relay_mode') ?? undefined,
    tls: tls(forced, host, true),
  });
  return { type: 'tuic', host, port, kind: 'outbound', config };
}

const WG_KEY = /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;

function wireguardConf(text: string): ParsedProxy {
  const sections: Record<string, Record<string, string>> = {};
  let current = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/[#;].*$/, '').trim();
    if (!line) continue;
    const head = /^\[(\w+)\]$/.exec(line);
    if (head) {
      current = (head[1] ?? '').toLowerCase();
      if (sections[current]) throw new LinkError('WG_PEERS');
      sections[current] = {};
      continue;
    }
    const eq = line.indexOf('=');
    if (eq < 1 || !current) throw new LinkError('WG_SYNTAX');
    const section = sections[current];
    if (section) section[line.slice(0, eq).trim().toLowerCase()] = line.slice(eq + 1).trim();
  }
  const i = sections.interface;
  const p = sections.peer;
  if (!i || !p) throw new LinkError('WG_SECTIONS');
  return wireguard({
    privateKey: i.privatekey,
    address: i.address,
    mtu: i.mtu,
    publicKey: p.publickey,
    preshared: p.presharedkey,
    endpoint: p.endpoint,
    keepalive: p.persistentkeepalive,
    reserved: undefined,
  });
}

function wireguardUrl(link: string): ParsedProxy {
  const { host, port, user, q } = url(link);
  return wireguard({
    privateKey: user,
    address: q.get('address') ?? q.get('ip') ?? undefined,
    mtu: q.get('mtu') ?? undefined,
    publicKey: q.get('publickey') ?? q.get('publicKey') ?? undefined,
    preshared: q.get('presharedkey') ?? undefined,
    endpoint: `${host.includes(':') ? `[${host}]` : host}:${String(port)}`,
    keepalive: q.get('keepalive') ?? undefined,
    reserved: q.get('reserved') ?? undefined,
  });
}

function wireguard(w: {
  privateKey: string | undefined;
  address: string | undefined;
  mtu: string | undefined;
  publicKey: string | undefined;
  preshared: string | undefined;
  endpoint: string | undefined;
  keepalive: string | undefined;
  reserved: string | undefined;
}): ParsedProxy {
  if (!w.privateKey || !WG_KEY.test(w.privateKey)) throw new LinkError('WG_KEY');
  if (!w.publicKey || !WG_KEY.test(w.publicKey)) throw new LinkError('WG_KEY');
  if (w.preshared && !WG_KEY.test(w.preshared)) throw new LinkError('WG_KEY');
  const addresses = list(w.address) ?? [];
  if (!addresses.length || addresses.some((a) => !/^[0-9a-fA-F:.]+\/\d{1,3}$/.test(a))) {
    throw new LinkError('WG_ADDRESS');
  }
  const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(w.endpoint ?? '');
  if (!m) throw new LinkError('WG_ENDPOINT');
  const host = checkHost(m[1] ?? '');
  const port = checkPort(m[2]);
  const reserved = w.reserved ? w.reserved.split(',').map(Number) : undefined;
  if (reserved && (reserved.length !== 3 || reserved.some((n) => !(n >= 0 && n <= 255)))) {
    throw new LinkError('WG_RESERVED');
  }
  const config = compact({
    type: 'wireguard',
    address: addresses,
    private_key: w.privateKey,
    mtu: w.mtu ? Number(w.mtu) : 1408,
    peers: [
      compact({
        address: host,
        port,
        public_key: w.publicKey,
        pre_shared_key: w.preshared,
        allowed_ips: ['0.0.0.0/0', '::/0'],
        persistent_keepalive_interval: w.keepalive ? Number(w.keepalive) : undefined,
        reserved,
      }),
    ],
  });
  return { type: 'wireguard', host, port, kind: 'endpoint', config };
}

/** `ssh://user[:password]@host:port`, optionally followed by an OpenSSH private key block. */
function ssh(text: string): ParsedProxy {
  const [first, ...rest] = text.split(/\r?\n/);
  const { host, port, user, pass, q } = url(first ?? '');
  if (!user) throw new LinkError('SSH_USER');
  const key = rest.join('\n').trim();
  if (
    key &&
    !/^-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+-----END [A-Z ]*PRIVATE KEY-----$/.test(key)
  ) {
    throw new LinkError('SSH_KEY');
  }
  const hostKey = q.get('hostkey');
  return sshMember({ host, port, user, pass, key, hostKey: hostKey ? decode(hostKey) : '' });
}

function sshMember(a: {
  host: string;
  port: number;
  user: string;
  pass: string;
  key: string;
  hostKey: string;
}): ParsedProxy {
  if (!a.pass && !a.key) throw new LinkError('SSH_AUTH');
  const config = compact({
    type: 'ssh',
    server: a.host,
    server_port: a.port,
    user: a.user,
    password: a.pass || undefined,
    private_key: a.key || undefined,
    host_key: a.hostKey ? [a.hostKey] : undefined,
  });
  return { type: 'ssh', host: a.host, port: a.port, kind: 'outbound', config };
}

/**
 * The account JSON of SSH client apps: `{"host","port","username","password","proto":
 * "SSH-Direct","udpPort","name"}`. Only a plain SSH connection: SSH over TLS, websocket or a
 * payload needs a layer sing-box does not have. `udpPort` (a UDP gateway on the server) and
 * `name` are not used here: the app's traffic is TCP, the panel has its own name field.
 */
function sshClientJson(o: Obj): ParsedProxy {
  const text = (k: string) => (typeof o[k] === 'string' ? o[k] : '');
  const proto = o.proto === undefined ? 'SSH-DIRECT' : text('proto').toUpperCase();
  if (proto !== 'SSH-DIRECT' && proto !== 'SSH') throw new LinkError('SSH_PROTO');
  const user = text('username');
  if (!user) throw new LinkError('SSH_USER');
  return sshMember({
    host: checkHost(text('host').trim()),
    port: checkPort((o.port as string | number | undefined) ?? 22),
    user,
    pass: text('password'),
    key: '',
    hostKey: '',
  });
}

function socks(link: string): ParsedProxy {
  const { host, port, user, pass } = url(link);
  const config = compact({
    type: 'socks',
    server: host,
    server_port: port,
    version: '5',
    username: user || undefined,
    password: pass || undefined,
  });
  return { type: 'socks', host, port, kind: 'outbound', config };
}

function http(link: string): ParsedProxy {
  const secure = link.startsWith('https://');
  const { host, port, user, pass } = url(link, secure ? 443 : 80);
  const config = compact({
    type: 'http',
    server: host,
    server_port: port,
    username: user || undefined,
    password: pass || undefined,
    tls: secure ? { enabled: true, server_name: isIP(host) ? undefined : host } : undefined,
  });
  return { type: 'http', host, port, kind: 'outbound', config };
}

const JSON_TYPES = new Set<string>([
  'vless',
  'vmess',
  'trojan',
  'shadowsocks',
  'hysteria2',
  'tuic',
  'wireguard',
  'ssh',
  'socks',
  'http',
]);

/** A sing-box outbound (or WireGuard endpoint) or an SSH client account, pasted as JSON. */
function json(text: string): ParsedProxy {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    throw new LinkError('JSON');
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) throw new LinkError('JSON');
  // No sing-box `type`, but a host and a user name: the export of an SSH client app.
  if (!('type' in o) && 'host' in o && 'username' in o) return sshClientJson(o);
  const { detour, ...config } = o as Obj;
  delete config.tag;
  // A detour would chain through a member the panel does not know.
  if (detour !== undefined) throw new LinkError('JSON_DETOUR');
  const type = config.type;
  if (typeof type !== 'string' || !JSON_TYPES.has(type)) throw new LinkError('TYPE');
  if (type === 'wireguard') {
    const peers = config.peers;
    const peer = Array.isArray(peers) && peers.length === 1 ? (peers[0] as Obj) : null;
    if (!peer) throw new LinkError('WG_PEERS');
    return {
      type: 'wireguard',
      host: checkHost(typeof peer.address === 'string' ? peer.address : ''),
      port: checkPort(peer.port as number),
      kind: 'endpoint',
      config,
    };
  }
  return {
    type: type as EgressType,
    host: checkHost(typeof config.server === 'string' ? config.server : ''),
    port: checkPort(config.server_port as number),
    kind: 'outbound',
    config,
  };
}

/** Reads one proxy. Throws LinkError with a fixed reason code. */
export function parseLink(input: string): ParsedProxy {
  const text = input.trim();
  if (text.startsWith('{')) return json(text);
  if (/^\[Interface\]/im.test(text)) return wireguardConf(text);
  const scheme = /^([a-z0-9]+):\/\//i.exec(text)?.[1]?.toLowerCase();
  if (scheme !== 'ssh' && /\s/.test(text)) throw new LinkError('WHITESPACE');
  switch (scheme) {
    case 'vless':
      return vless(text);
    case 'vmess':
      return vmess(text);
    case 'trojan':
      return trojan(text);
    case 'ss':
      return shadowsocks(text);
    case 'hysteria2':
    case 'hy2':
      return hysteria2(text);
    case 'tuic':
      return tuic(text);
    case 'wireguard':
    case 'wg':
      return wireguardUrl(text.replace(/^wg:\/\//, 'wireguard://'));
    case 'ssh':
      return ssh(text);
    case 'socks':
    case 'socks5':
    case 'socks5h':
      return socks(text);
    case 'http':
    case 'https':
      return http(text);
    default:
      throw new LinkError('SCHEME');
  }
}
