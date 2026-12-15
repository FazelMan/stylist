import { Inject, Injectable } from '@nestjs/common';
import {
  type AdminAccountRow,
  type AdminAccountUsage,
  type AdminOverview,
  type Pricing,
  pricingSchema,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { DomainError } from '../../common/domain-error';
import { SettingsService } from '../../infra/settings.service';
import { AuditService } from '../audit';
import { UsersService } from '../auth';
import {
  type AccountRowData,
  type AdminRequestMeta,
  CreditsConsoleService,
  CreditsService,
  type WalletOwnerRef,
  auditRequest,
} from '../credits';
import { JobsService } from '../jobs';
import { NotificationsService } from '../notifications';
import { ShopsService } from '../shops';

const DAY_MS = 86_400_000;

/** Pricing keys in `settings` (docs/07 §5.1 item 9) and their documented defaults. */
const PRICING_KEYS: { [K in keyof Pricing]: string } = {
  costs: 'credits.costs',
  cacheHitCost: 'credits.cacheHitCost',
  tryonPayer: 'credits.tryonPayer',
  tryonPayerByShop: 'credits.tryonPayer.byShop',
  tryonShopDailyQuota: 'credits.tryonShopDailyQuota',
  lowBalanceAt: 'credits.lowBalanceAt',
  confirmTypingAbove: 'credits.confirmTypingAbove',
  unitNameFa: 'credits.unitNameFa',
  packages: 'credits.packages',
};
const PRICING_DEFAULTS: Pricing = {
  costs: {},
  cacheHitCost: 1,
  tryonPayer: 'SHOP',
  tryonPayerByShop: {},
  tryonShopDailyQuota: 3,
  lowBalanceAt: 20,
  confirmTypingAbove: 1000,
  unitNameFa: t('credits.unitName'),
  packages: [],
};

const toFaDigits = (n: number) => n.toLocaleString('fa-IR');

/**
 * Central credits console (docs/07 §5, M1.11): joins the credit tables (CreditsConsoleService)
 * with names from shops and users and provider costs from jobs, each through its own service.
 */
@Injectable()
export class AdminConsoleService {
  constructor(
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(CreditsConsoleService) private readonly console: CreditsConsoleService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async overview(from: Date, to: Date, now: Date = new Date()): Promise<AdminOverview> {
    if (!(from < to)) throw new DomainError('VALIDATION_FAILED', { fields: ['from', 'to'] });
    const [liability, day, week, month, range, top, cost] = await Promise.all([
      this.console.liability(),
      this.console.flow(new Date(now.getTime() - DAY_MS), now),
      this.console.flow(new Date(now.getTime() - 7 * DAY_MS), now),
      this.console.flow(new Date(now.getTime() - 30 * DAY_MS), now),
      this.console.flow(from, to),
      this.console.topConsumers(from, to, 20),
      this.jobs.providerCost({ from, to }),
    ]);
    const labels = await this.labels(top);
    return {
      liability,
      windows: {
        day,
        week,
        month,
        range: { ...range, from: from.toISOString(), to: to.toISOString() },
      },
      providerCost: { ...cost, creditsCaptured: range.consumed },
      topWallets: top.map((a) => ({
        accountId: a.id,
        ownerType: a.ownerType,
        label: labels.get(a.id)?.label ?? a.id,
        consumed: a.consumed,
      })),
    };
  }

  /**
   * Wallet search (docs/07 §5.1 item 2). `q` is a phone (any part), a shop name or slug, a user,
   * shop or wallet id; it is resolved through the shops and users services.
   */
  async searchAccounts(q: {
    q?: string | undefined;
    ownerType?: 'SHOP' | 'USER' | undefined;
    frozen?: boolean | undefined;
    lowBalance?: boolean | undefined;
    cursor?: string | undefined;
  }): Promise<{ items: AdminAccountRow[]; nextCursor: string | null }> {
    const text = q.q?.trim();
    let owners: { shopIds?: string[]; userIds?: string[]; accountIds?: string[] } = {};
    if (text) {
      const [shops, users] = await Promise.all([
        this.shops.adminSearch({ q: text, limit: 100 }),
        this.users.adminSearch({ q: text, limit: 100 }),
      ]);
      owners = {
        shopIds: shops.items.map((s) => s.id),
        userIds: users.items.map((u) => u.id),
        accountIds: [text],
      };
    }
    const page = await this.console.search({
      ...owners,
      ownerType: q.ownerType,
      frozen: q.frozen,
      lowBalance: q.lowBalance,
      cursor: q.cursor,
    });
    const labels = await this.labels(page.items);
    return {
      items: page.items.map((a) => ({
        accountId: a.id,
        ownerType: a.ownerType,
        shopId: a.shopId,
        userId: a.userId,
        label: labels.get(a.id)?.label ?? a.id,
        sublabel: labels.get(a.id)?.sublabel ?? null,
        balance: a.balance,
        reserved: a.reserved,
        frozen: a.frozen,
        lowBalanceAt: a.lowBalanceAt,
      })),
      nextCursor: page.nextCursor,
    };
  }

  /** Header of the wallet page: who owns it. */
  async accountLabel(accountId: string): Promise<{ label: string; sublabel: string | null }> {
    const accounts = await this.console.accounts([accountId]);
    const labels = await this.labels([...accounts.values()]);
    return labels.get(accountId) ?? { label: accountId, sublabel: null };
  }

  async usage(accountId: string): Promise<AdminAccountUsage> {
    const summary = await this.credits.summary(accountId, 30);
    const [captured, open] = await Promise.all([
      this.console.capturedJobIds({ accountId }),
      this.console.openReservationJobIds(accountId),
    ]);
    const [cost, running] = await Promise.all([
      this.jobs.providerCost({ jobIds: captured }),
      this.jobs.briefs(open),
    ]);
    return {
      usageByType: summary.usageByType,
      usageByDay: summary.usageByDay,
      providerCostUsd: cost.usd,
      running: running.map((j) => ({
        jobId: j.id,
        type: j.type,
        status: j.status,
        createdAt: j.createdAt.toISOString(),
      })),
    };
  }

  /**
   * After a manual grant or deduct: an in-app notification to the recipient (shop owners or the
   * user), and an SMS when asked (docs/07 §5.1 item 4, Q141). The admin's reason is never sent.
   */
  async notifyGrant(
    owner: WalletOwnerRef,
    direction: 'GRANT' | 'DEDUCT',
    amount: number,
    note: string | undefined,
    sms: boolean,
  ): Promise<void> {
    const unit = await this.settings.get(
      'credits.unitNameFa',
      pricingSchema.shape.unitNameFa,
      t('credits.unitName'),
    );
    const params = { amount: toFaDigits(amount), unit };
    const input = {
      kind: direction === 'GRANT' ? 'CREDITS_GRANTED' : 'CREDITS_DEDUCTED',
      titleFa: t(
        direction === 'GRANT' ? 'notifications.creditsGranted' : 'notifications.creditsDeducted',
        params,
      ),
      bodyFa: note ?? '',
      link: 'shopId' in owner ? '/dashboard/credits' : '/account/credits',
    };
    if ('shopId' in owner) await this.notifications.notifyShop(owner.shopId, input, { sms });
    else await this.notifications.notify([owner.userId], input, { sms });
  }

  async pricing(): Promise<Pricing> {
    const entries = await Promise.all(
      (Object.keys(PRICING_KEYS) as (keyof Pricing)[]).map(async (k) => {
        const schema = pricingSchema.shape[k];
        const parsed = schema.safeParse(await this.settings.raw(PRICING_KEYS[k]));
        return [k, parsed.success ? parsed.data : PRICING_DEFAULTS[k]] as const;
      }),
    );
    const prices = Object.fromEntries(entries) as Pricing;
    prices.costs = {
      ...prices.costs,
      STYLIST_PARSE: prices.costs.STYLIST_PARSE ?? (await this.jobs.expertCost()),
    };
    return prices;
  }

  /**
   * Saves prices and policies (docs/07 §5.1 item 9). A job keeps the cost stored on it at
   * reservation, so a change never touches running jobs. AuditLog keeps the changed keys before
   * and after.
   */
  async setPricing(
    next: Pricing,
    actorUserId: string,
    request: AdminRequestMeta,
  ): Promise<Pricing> {
    const before = await this.pricing();
    const changed = (Object.keys(PRICING_KEYS) as (keyof Pricing)[]).filter(
      (k) => JSON.stringify(before[k]) !== JSON.stringify(next[k]),
    );
    if (changed.length === 0) return before;
    for (const k of changed) {
      await this.settings.set(PRICING_KEYS[k], next[k]);
    }
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'CREDITS_PRICING_CHANGED',
      targetType: 'Setting',
      targetId: changed.map((k) => PRICING_KEYS[k]).join(','),
      meta: {
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: Object.fromEntries(changed.map((k) => [k, next[k]])),
        request: auditRequest(request),
      },
    });
    return this.pricing();
  }

  /** Display names of wallets: shop name and slug, or the user's phone and name. */
  private async labels(
    accounts: Pick<AccountRowData, 'id' | 'shopId' | 'userId'>[],
  ): Promise<Map<string, { label: string; sublabel: string | null }>> {
    const shopIds = accounts.flatMap((a) => (a.shopId ? [a.shopId] : []));
    const userIds = accounts.flatMap((a) => (a.userId ? [a.userId] : []));
    const [shops, phones] = await Promise.all([
      this.shops.namesOf(shopIds),
      this.users.phonesOf(userIds),
    ]);
    const out = new Map<string, { label: string; sublabel: string | null }>();
    for (const a of accounts) {
      if (a.shopId) {
        const s = shops.get(a.shopId);
        out.set(a.id, { label: s?.name ?? a.shopId, sublabel: s?.slug ?? null });
      } else if (a.userId) {
        out.set(a.id, { label: phones.get(a.userId) ?? a.userId, sublabel: null });
      }
    }
    return out;
  }
}
