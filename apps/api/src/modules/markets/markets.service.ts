import { Inject, Injectable } from '@nestjs/common';
import {
  MARKETS_CONFIG_DEFAULT,
  MARKETS_CONFIG_KEY,
  type Currency,
  type Market,
  type MarketsConfig,
  RATE_PATTERN,
  marketsConfigSchema,
  rateScaled,
} from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { SettingsService } from '../../infra/settings.service';
import { AuditService } from '../audit';
import { ProductsService } from '../catalog';
import { ShopsService } from '../shops';

/** Advisory lock of a markets configuration change (read, modify, write in one transaction). */
const CONFIG_LOCK = 61_401;

/**
 * M3.7 (ADR 0035, SCP-0016): the regional markets. The operator enables a market (after its legal
 * and payment review), sets display rates, and moves a shop to an enabled market. All from the
 * platform CLI by a SUPER_ADMIN, with a reason, audited.
 */
@Injectable()
export class MarketsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(ProductsService) private readonly products: ProductsService,
  ) {}

  /** Read fresh: a market change must take effect at once. */
  async config(): Promise<MarketsConfig> {
    const parsed = marketsConfigSchema.safeParse(await this.settings.raw(MARKETS_CONFIG_KEY));
    return parsed.success ? parsed.data : MARKETS_CONFIG_DEFAULT;
  }

  private async change(
    actorUserId: string,
    action: 'MARKET_ENABLED' | 'MARKET_DISABLED' | 'MARKET_RATE_SET',
    targetId: string,
    reason: string,
    fn: (c: MarketsConfig) => MarketsConfig,
  ): Promise<MarketsConfig> {
    const next = await this.prisma.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CONFIG_LOCK})`;
      const raw = marketsConfigSchema.safeParse(await this.settings.raw(MARKETS_CONFIG_KEY, tx));
      const before = raw.success ? raw.data : MARKETS_CONFIG_DEFAULT;
      const after = marketsConfigSchema.parse(fn(before));
      await this.settings.set(MARKETS_CONFIG_KEY, after, tx);
      await this.audit.record(
        {
          actorUserId,
          shopId: null,
          action,
          targetType: 'Market',
          targetId,
          meta: { before, after, reason },
        },
        tx,
      );
      return after;
    });
    this.settings.invalidate(MARKETS_CONFIG_KEY);
    return next;
  }

  /** Enables or disables a market (IR is always enabled). */
  async setEnabled(market: Market, enabled: boolean, actorUserId: string, reason: string) {
    if (market === 'IR' && !enabled) throw new DomainError('MARKET_NOT_ENABLED');
    return this.change(
      actorUserId,
      enabled ? 'MARKET_ENABLED' : 'MARKET_DISABLED',
      market,
      reason,
      (c) => ({
        ...c,
        enabled: enabled
          ? [...new Set([...c.enabled, market])]
          : c.enabled.filter((m) => m !== market),
      }),
    );
  }

  /** A display rate: rial per one major unit, as a decimal string (no float on money). */
  async setRate(currency: Currency, rialPerUnit: string, actorUserId: string, reason: string) {
    if (currency === 'IRR' || !RATE_PATTERN.test(rialPerUnit) || rateScaled(rialPerUnit) === 0n) {
      throw new DomainError('MARKET_RATE_INVALID');
    }
    return this.change(actorUserId, 'MARKET_RATE_SET', currency, reason, (c) => ({
      ...c,
      rates: { ...c.rates, [currency]: { rialPerUnit, at: new Date().toISOString() } },
    }));
  }

  /**
   * Moves a shop to an enabled market. Refused once the shop has a product: its amounts are
   * stored in the current market's currency and would silently change meaning.
   */
  async setShopMarket(shopId: string, market: Market, actorUserId: string, reason: string) {
    const config = await this.config();
    if (market !== 'IR' && !config.enabled.includes(market)) {
      throw new DomainError('MARKET_NOT_ENABLED');
    }
    const counts = await this.products.countsByStatus(shopId);
    if (counts.DRAFT + counts.ACTIVE + counts.ARCHIVED > 0) throw new DomainError('MARKET_LOCKED');
    return this.shops.setMarket(shopId, market, actorUserId, reason);
  }
}
