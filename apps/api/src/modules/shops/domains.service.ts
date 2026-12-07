import { randomBytes } from 'node:crypto';
import { resolveTxt } from 'node:dns/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DOMAIN_TXT_PREFIX,
  type ShopDomainView,
  classifyHost,
  domainTxtValue,
  normalizeHostname,
  type shopDomainResponse,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { ShopsService } from './shops.service';

/** TXT lookups; replaced in tests so they never need the network. */
@Injectable()
export class DnsTxtResolver {
  async resolve(name: string): Promise<string[]> {
    try {
      return (await resolveTxt(name)).map((chunks) => chunks.join(''));
    } catch {
      return []; // NXDOMAIN, no answer or no network: simply not verified yet
    }
  }
}

type DomainResponse = z.output<typeof shopDomainResponse>;

/**
 * Subdomains and custom domains of a storefront (phase-2 M2.6, ADR 0025). A custom domain is
 * proven by a TXT record before it is served; Caddy's on-demand TLS asks `resolve` before it
 * requests a certificate, so a certificate is issued only for a verified domain or a shop's
 * subdomain.
 */
@Injectable()
export class DomainsService {
  private readonly logger = new Logger(DomainsService.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(DnsTxtResolver) private readonly dns: DnsTxtResolver,
  ) {}

  private get root(): string | null {
    return normalizeHostname(this.env.STOREFRONT_ROOT_DOMAIN);
  }

  private async response(shopId: string): Promise<DomainResponse> {
    const shop = await this.shops.byId(shopId);
    const root = this.root;
    const row = await this.prisma.forShop(shopId, (tx) =>
      tx.shopDomain.findFirst({ where: { shopId } }),
    );
    const subdomain = root ? `${shop.slug}.${root}` : null;
    const domain: ShopDomainView | null = row
      ? {
          hostname: row.hostname,
          verified: row.verifiedAt !== null,
          verifiedAt: row.verifiedAt?.toISOString() ?? null,
          txtName: `${DOMAIN_TXT_PREFIX}.${row.hostname}`,
          txtValue: domainTxtValue(row.verifyToken),
          cnameTarget: subdomain,
        }
      : null;
    return { domain, subdomain };
  }

  get(shopId: string): Promise<DomainResponse> {
    return this.response(shopId);
  }

  /** Sets (or replaces) the shop's one custom domain; a new name starts unverified. */
  async put(shopId: string, hostname: string): Promise<DomainResponse> {
    const root = this.root;
    // The platform's own hosts are never a shop's custom domain.
    const site = normalizeHostname(new URL(this.env.PUBLIC_SITE_URL).hostname);
    const platform = [root, site].filter((h): h is string => h !== null);
    if (platform.some((p) => hostname === p || hostname.endsWith(`.${p}`))) {
      throw new DomainError('DOMAIN_INVALID');
    }
    const taken = await this.prisma
      .unscoped('a hostname is unique across shops')
      .shopDomain.findUnique({ where: { hostname }, select: { shopId: true } });
    if (taken && taken.shopId !== shopId) throw new DomainError('DOMAIN_TAKEN');
    await this.prisma.forShop(shopId, async (tx) => {
      const cur = await tx.shopDomain.findFirst({ where: { shopId } });
      if (cur?.hostname === hostname) return;
      const data = { hostname, verifyToken: randomBytes(16).toString('hex'), verifiedAt: null };
      try {
        if (cur) await tx.shopDomain.update({ where: { id: cur.id, shopId }, data });
        else await tx.shopDomain.create({ data: { shopId, ...data } });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new DomainError('DOMAIN_TAKEN');
        }
        throw err;
      }
    });
    return this.response(shopId);
  }

  async remove(shopId: string): Promise<void> {
    await this.prisma.forShop(shopId, (tx) => tx.shopDomain.deleteMany({ where: { shopId } }));
  }

  /** Looks up `_stylist.{host}`; the expected TXT value marks the domain verified. */
  async verify(shopId: string): Promise<DomainResponse> {
    const row = await this.prisma.forShop(shopId, (tx) =>
      tx.shopDomain.findFirst({ where: { shopId } }),
    );
    if (!row) throw new DomainError('NOT_FOUND');
    if (!row.verifiedAt) {
      const records = await this.dns.resolve(`${DOMAIN_TXT_PREFIX}.${row.hostname}`);
      if (!records.includes(domainTxtValue(row.verifyToken))) {
        throw new DomainError('DOMAIN_NOT_VERIFIED');
      }
      await this.prisma.forShop(shopId, (tx) =>
        tx.shopDomain.update({ where: { id: row.id, shopId }, data: { verifiedAt: new Date() } }),
      );
      this.logger.log({ shopId }, 'custom domain verified');
    }
    return this.response(shopId);
  }

  /**
   * The shop a host serves, for the web proxy and the TLS `ask` hook: a subdomain of a visible
   * shop, or a verified custom domain of a visible shop. Anything else is NOT_FOUND.
   */
  async resolve(host: string): Promise<{ slug: string }> {
    const kind = classifyHost(host, this.root);
    if (kind.kind === 'subdomain') {
      const shop = await this.shops.findBySlug(kind.slug);
      if (shop && shop.status !== 'DRAFT') return { slug: shop.slug };
    } else if (kind.kind === 'custom') {
      const row = await this.prisma
        .unscoped('a request host names the shop; it is not known before the read')
        .shopDomain.findUnique({
          where: { hostname: kind.hostname },
          select: { verifiedAt: true, shopId: true },
        });
      if (row?.verifiedAt) {
        const shop = await this.shops.byId(row.shopId);
        if (shop.status !== 'DRAFT') return { slug: shop.slug };
      }
    }
    throw new DomainError('NOT_FOUND');
  }
}
