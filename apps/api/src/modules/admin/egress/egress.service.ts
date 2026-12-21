import { Inject, Injectable } from '@nestjs/common';
import {
  EGRESS_TARGETS,
  egressTypeSchema,
  type EgressDnsSet,
  type EgressMode,
  type EgressOverview,
  type EgressProxy,
  type EgressUpdate,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import { z } from 'zod';
import { DomainError } from '../../../common/domain-error';
import { PrismaService } from '../../../infra/prisma.service';
import { SECRET_STORE, type SecretStore } from '../../../infra/secret-store';
import { LinkError, parseLink, type ParsedProxy } from './link-parser';

/**
 * ADR 0075: the proxy list of the egress service. A link is parsed on save into the sing-box
 * config of one member and kept in Vault (`egress/<id>`); the table has only name, type,
 * host:port and the switches. The egress service (deploy/egress) reads both, runs sing-box and
 * writes health, heartbeat and switches back.
 */

const MAX_PROXIES = 32;
const STALE_MS = 90_000;
const RUNTIME_ID = 1;

const targetJson = z.array(
  z.object({
    target: z.string(),
    ok: z.boolean(),
    status: z.number().int().nullable(),
    ms: z.number().int().nullable(),
    error: z.string().nullable(),
  }),
);
const sampleJson = z.array(
  z.object({
    at: z.string(),
    ok: z.number().int(),
    total: z.number().int(),
    ms: z.number().int().nullable(),
  }),
);
const switchJson = z.array(
  z.object({
    at: z.string(),
    fromId: z.string().nullable(),
    toId: z.string().nullable(),
    reason: z.string(),
  }),
);
const configErrorsJson = z.record(z.string(), z.string());

type ProxyRow = Prisma.EgressProxyGetPayload<{ include: { health: true } }>;

/** The value kept in Vault for one member (read by deploy/egress). */
export const memberSecret = (p: ParsedProxy): Record<string, string> => ({
  kind: p.kind,
  config: JSON.stringify(p.config),
});

@Injectable()
export class EgressService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SECRET_STORE) private readonly secrets: SecretStore,
  ) {}

  private get db() {
    return this.prisma.unscoped('ADR 0075 platform egress proxies (not tenant data)');
  }

  async overview(now = new Date()): Promise<EgressOverview> {
    const [rows, runtime, dns] = await Promise.all([
      this.db.egressProxy.findMany({
        where: { removedAt: null },
        include: { health: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.runtime(),
      this.db.egressDnsSet.findMany({ orderBy: { createdAt: 'asc' } }),
    ]);
    const errors = configErrorsJson.safeParse(runtime.configErrors);
    const configErrors = errors.success ? errors.data : {};
    const proxies = rows.map((r) => this.view(r, runtime.selectedProxyId, configErrors));
    const names = new Map<string, string>(rows.map((r) => [r.id, r.name]));
    // Switches may name a removed proxy: look those names up too.
    const switches = switchJson.safeParse(runtime.switches);
    const missing = (switches.success ? switches.data : [])
      .flatMap((s) => [s.fromId, s.toId])
      .filter((id): id is string => id !== null && !names.has(id));
    if (missing.length) {
      const gone = await this.db.egressProxy.findMany({
        where: { id: { in: [...new Set(missing)] } },
        select: { id: true, name: true },
      });
      for (const g of gone) names.set(g.id, g.name);
    }
    const checked = rows
      .map((r) => r.health?.checkedAt.getTime() ?? 0)
      .reduce((a, b) => Math.max(a, b), 0);
    return {
      vault: this.secrets.available ? 'ok' : 'unavailable',
      mode: runtime.mode,
      selectedProxyId: runtime.selectedProxyId,
      selectedName: runtime.selectedProxyId ? (names.get(runtime.selectedProxyId) ?? null) : null,
      selectedAt: runtime.selectedAt?.toISOString() ?? null,
      selectedReason: runtime.selectedReason,
      heartbeatAt: runtime.heartbeatAt?.toISOString() ?? null,
      stale: !runtime.heartbeatAt || now.getTime() - runtime.heartbeatAt.getTime() > STALE_MS,
      checkRequestedAt: runtime.checkRequestedAt?.toISOString() ?? null,
      lastCheckAt: checked ? new Date(checked).toISOString() : null,
      proxies,
      switches: (switches.success ? switches.data : []).map((s) => ({
        ...s,
        fromName: s.fromId ? (names.get(s.fromId) ?? null) : null,
        toName: s.toId ? (names.get(s.toId) ?? null) : null,
      })),
      dnsSets: dns.map((d) => ({ id: d.id, name: d.name, servers: d.servers, active: d.active })),
      targets: EGRESS_TARGETS.map((t) => ({ ...t })),
    };
  }

  async add(
    input: { name: string; link: string; autoEnabled: boolean },
    actorId: string,
  ): Promise<EgressProxy> {
    this.requireVault();
    const parsed = this.parse(input.link);
    const live = await this.db.egressProxy.count({ where: { removedAt: null } });
    if (live >= MAX_PROXIES) throw new DomainError('EGRESS_LIMIT');
    const row = await this.unique(() =>
      this.db.egressProxy.create({
        data: {
          name: input.name,
          type: parsed.type,
          host: parsed.host,
          port: parsed.port,
          autoEnabled: input.autoEnabled,
          createdById: actorId,
          updatedById: actorId,
        },
      }),
    );
    try {
      await this.secrets.write(`egress/${row.id}`, memberSecret(parsed));
    } catch (err) {
      await this.db.egressProxy.delete({ where: { id: row.id } });
      throw err;
    }
    return this.one(row.id);
  }

  async update(id: string, input: EgressUpdate, actorId: string): Promise<EgressProxy> {
    await this.live(id);
    const parsed = input.link === undefined ? null : this.parse(input.link);
    if (parsed) {
      this.requireVault();
      await this.secrets.write(`egress/${id}`, memberSecret(parsed));
    }
    await this.unique(() =>
      this.db.egressProxy.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.autoEnabled !== undefined ? { autoEnabled: input.autoEnabled } : {}),
          ...(parsed
            ? {
                type: parsed.type,
                host: parsed.host,
                port: parsed.port,
                revision: { increment: 1 },
              }
            : {}),
          updatedById: actorId,
        },
      }),
    );
    return this.one(id);
  }

  /** Soft delete (switch history keeps the name); the member leaves Vault at once. */
  async remove(id: string, actorId: string): Promise<void> {
    const row = await this.live(id);
    const runtime = await this.runtime();
    // Removing the manual choice must not quietly send traffic direct (no proxy): the egress
    // service picks again in AUTO.
    const wasManualChoice = runtime.mode === 'MANUAL' && row.active;
    await this.db.$transaction([
      this.db.egressProxy.update({
        where: { id },
        data: { removedAt: new Date(), active: false, updatedById: actorId },
      }),
      ...(wasManualChoice
        ? [
            this.db.egressRuntime.update({
              where: { id: RUNTIME_ID },
              data: { mode: 'AUTO', checkRequestedAt: new Date() },
            }),
          ]
        : []),
    ]);
    await this.secrets.remove(`egress/${id}`);
  }

  /** AUTO: the egress service picks; MANUAL: this proxy (null = direct, no proxy). */
  async setMode(input: EgressMode): Promise<void> {
    const proxyId = input.mode === 'MANUAL' ? (input.proxyId ?? null) : undefined;
    if (proxyId) await this.live(proxyId);
    await this.db.$transaction([
      ...(proxyId !== undefined
        ? [this.db.egressProxy.updateMany({ where: { active: true }, data: { active: false } })]
        : []),
      ...(proxyId
        ? [this.db.egressProxy.update({ where: { id: proxyId }, data: { active: true } })]
        : []),
      this.db.egressRuntime.update({
        where: { id: RUNTIME_ID },
        data: { mode: input.mode, checkRequestedAt: new Date() },
      }),
    ]);
  }

  async requestCheck(): Promise<void> {
    await this.db.egressRuntime.update({
      where: { id: RUNTIME_ID },
      data: { checkRequestedAt: new Date() },
    });
  }

  async addDns(input: { name: string; servers: string[] }, actorId: string): Promise<EgressDnsSet> {
    for (const s of input.servers) {
      const [ip, port] = s.split(':');
      const octets = (ip ?? '').split('.').map(Number);
      if (
        octets.some((o) => o > 255) ||
        (port !== undefined && !(Number(port) >= 1 && Number(port) <= 65535))
      ) {
        throw new DomainError('EGRESS_DNS_INVALID');
      }
    }
    const row = await this.db.egressDnsSet.create({
      data: { name: input.name, servers: input.servers, createdById: actorId },
    });
    return { id: row.id, name: row.name, servers: row.servers, active: row.active };
  }

  async activateDns(id: string, active: boolean): Promise<void> {
    await this.dns(id);
    await this.db.$transaction([
      ...(active
        ? [this.db.egressDnsSet.updateMany({ where: { active: true }, data: { active: false } })]
        : []),
      this.db.egressDnsSet.update({ where: { id }, data: { active } }),
      this.db.egressRuntime.update({
        where: { id: RUNTIME_ID },
        data: { checkRequestedAt: new Date() },
      }),
    ]);
  }

  async removeDns(id: string): Promise<void> {
    await this.dns(id);
    await this.db.egressDnsSet.delete({ where: { id } });
  }

  // ---- internals --------------------------------------------------------------------------

  private parse(link: string): ParsedProxy {
    try {
      return parseLink(link);
    } catch (err) {
      if (err instanceof LinkError) {
        throw new DomainError('EGRESS_LINK_INVALID', { reason: err.reason });
      }
      throw err;
    }
  }

  private async unique<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new DomainError('EGRESS_NAME_TAKEN');
      }
      throw err;
    }
  }

  private requireVault(): void {
    if (!this.secrets.available) throw new DomainError('VAULT_UNAVAILABLE');
  }

  private async runtime() {
    return this.db.egressRuntime.upsert({
      where: { id: RUNTIME_ID },
      create: { id: RUNTIME_ID },
      update: {},
    });
  }

  private async live(id: string) {
    const row = await this.db.egressProxy.findFirst({ where: { id, removedAt: null } });
    if (!row) throw new DomainError('EGRESS_PROXY_NOT_FOUND');
    return row;
  }

  private async dns(id: string) {
    const row = await this.db.egressDnsSet.findUnique({ where: { id } });
    if (!row) throw new DomainError('EGRESS_PROXY_NOT_FOUND');
    return row;
  }

  private async one(id: string): Promise<EgressProxy> {
    const [row, runtime] = await Promise.all([
      this.db.egressProxy.findUniqueOrThrow({ where: { id }, include: { health: true } }),
      this.runtime(),
    ]);
    const errors = configErrorsJson.safeParse(runtime.configErrors);
    return this.view(row, runtime.selectedProxyId, errors.success ? errors.data : {});
  }

  private view(
    r: ProxyRow,
    selected: string | null,
    configErrors: Record<string, string>,
  ): EgressProxy {
    const h = r.health;
    const targets = h ? targetJson.safeParse(h.targets) : null;
    const samples = h ? sampleJson.safeParse(h.samples) : null;
    const s = samples?.success ? samples.data : [];
    const total = s.reduce((n, x) => n + x.total, 0);
    return {
      id: r.id,
      name: r.name,
      type: egressTypeSchema.catch('http').parse(r.type),
      host: r.host,
      port: r.port,
      autoEnabled: r.autoEnabled,
      active: r.active,
      inUse: selected === r.id,
      configError: configErrors[r.id] ?? null,
      health: h
        ? {
            checkedAt: h.checkedAt.toISOString(),
            okCount: h.okCount,
            targetCount: h.targetCount,
            latencyMs: h.latencyMs,
            error: h.error,
            stability: total ? Math.round((100 * s.reduce((n, x) => n + x.ok, 0)) / total) : null,
            targets: targets?.success ? targets.data : [],
            samples: s,
          }
        : null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }
}
