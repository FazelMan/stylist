import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@stylist/db';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';

/** Actions recorded in audit_logs (docs/04 §8; Decision Q48 for SHOP_CREATED). */
export type AuditAction =
  | 'SHOP_CREATED'
  | 'SHOP_UPDATED'
  | 'SHOP_PUBLISHED'
  | 'SHOP_UNPUBLISHED'
  | 'MEMBER_ADDED'
  | 'MEMBER_ROLE_CHANGED'
  | 'MEMBER_REMOVED'
  // M1.6 credits (docs/07 §5–6; Q118 for the scheduled notices)
  | 'CREDITS_ADMIN_GRANT'
  | 'CREDITS_ADMIN_DEDUCT'
  | 'CREDITS_GRANT_REVERSED'
  | 'CREDITS_FROZEN'
  | 'CREDITS_UNFROZEN'
  | 'CREDITS_BATCH_EXECUTED'
  | 'CREDITS_EXPIRING'
  | 'CREDITS_RECONCILE_MISMATCH'
  | 'ADMIN_ROLE_CHANGED'
  | 'ADMIN_PASSWORD_CHANGED'
  // Dev panel (ADR 0023, development only): a tester switched their own shop role.
  | 'DEV_PANEL_SHOP_ROLE'
  | 'ADMIN_TOTP_ENROLLED'
  | 'ADMIN_STEP_UP'
  // M1.11 console (docs/07 §5–6, docs/04 §8)
  | 'ADMIN_LOGIN'
  | 'ADMIN_LOGOUT'
  | 'SHOP_SUSPENDED'
  | 'SHOP_UNSUSPENDED'
  // M3.5 (ADR 0033)
  | 'SHOP_WHITE_LABEL_CHANGED'
  | 'TREND_REPORT_DRAFTED'
  | 'TREND_REPORT_PUBLISHED'
  | 'TRENDS_DASHBOARD_GRANTED'
  | 'SHOP_MARKET_CHANGED'
  | 'MARKET_ENABLED'
  | 'MARKET_DISABLED'
  | 'MARKET_RATE_SET'
  // M4.1 (ADR 0036)
  | 'SHOP_TRAINING_CONSENT_CHANGED'
  | 'TRAINING_DATA_EXPORTED'
  | 'AI_DOMESTIC_ONLY_CHANGED'
  // M4.3 (ADR 0038)
  | 'GARMENT_TWIN_IMPORTED'
  | 'GARMENT_TWIN_REMOVED'
  | 'FAMILY_LINK_ACCEPTED'
  | 'FAMILY_LINK_ENDED'
  | 'TRENDS_DASHBOARD_REVOKED'
  | 'CREDITS_PRICING_CHANGED'
  // M2.9 (ADR 0028)
  | 'REFERRAL_PRICING_CHANGED'
  | 'CREDITS_AUTO_GRANT_CHANGED'
  | 'CREDITS_BATCH_CREATED'
  | 'CREDITS_BATCH_PREVIEWED'
  | 'CREDITS_BATCH_REVERSED'
  | 'CREDITS_EXPORTED'
  | 'PLAN_CHANGED'
  | 'SETTINGS_CHANGED'
  | 'JOB_RERUN'
  | 'REPORT_RESOLVED'
  | 'MEDIA_REMOVED_BY_ADMIN'
  | 'EVAL_LABELED'
  | 'ADMIN_PRIVATE_MEDIA_VIEWED'
  // M1.13 evaluation and retention
  | 'EVAL_CASE_ADDED'
  | 'TRYON_OUTPUT_PURGED'
  | 'SHOPPER_PHOTO_PURGED'
  // M2.1 public search
  | 'SEARCH_SYNONYMS_CHANGED'
  | 'SEARCH_CLUSTER_DECIDED'
  | 'SEARCH_CLUSTERS_SCANNED'
  | 'SEARCH_REINDEXED'
  // M2.7 (ADR 0026)
  | 'API_KEY_CREATED'
  | 'API_KEY_REVOKED'
  | 'WEBHOOK_CREATED'
  | 'WEBHOOK_UPDATED'
  | 'WEBHOOK_DELETED'
  | 'FEED_EXPORT_CHANGED'
  | 'SITE_ADDED'
  | 'SITE_REMOVED'
  // ADR 0047 market radar
  | 'RADAR_REFRESH_REQUESTED'
  | 'RADAR_REFRESHED'
  | 'RADAR_SOURCE_CHANGED'
  // ADR 0075 AI accounts and egress proxies (meta.operation says which change)
  | 'AI_ACCOUNT_CHANGED'
  | 'EGRESS_CHANGED'
  // A fictional shop model registered by the operator CLI (personas:import).
  | 'PERSONA_IMPORTED'
  // ADR 0080: credit value, dollar rate or model price set in the console (meta.kind)
  | 'COST_PRICING_CHANGED'
  // ADR 0081: a SUPER_ADMIN signed in as a user (actor = the admin, target = the user)
  | 'IMPERSONATION_STARTED'
  | 'IMPERSONATION_ENDED';

export interface AuditEntry {
  actorUserId: string | null;
  shopId: string | null;
  action: AuditAction;
  targetType: string;
  targetId: string;
  /** Never personal data (phone numbers, image URLs). */
  meta?: Prisma.InputJsonValue;
}

type AuditWriter = Pick<TenantTx, 'auditLog'>;

/** Append-only audit trail. Pass the caller's transaction so the entry commits with the change. */
@Injectable()
export class AuditService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry, tx?: AuditWriter): Promise<void> {
    const db: AuditWriter = tx ?? this.prisma.client;
    await db.auditLog.create({ data: entry });
  }

  /** `meta` of the newest entry of this action on this target of a shop, or null. */
  async latestMeta(
    action: AuditAction,
    shopId: string,
    targetId: string,
    tx?: AuditWriter,
  ): Promise<Prisma.JsonValue | null> {
    const db: AuditWriter = tx ?? this.prisma.client;
    const row = await db.auditLog.findFirst({
      where: { shopId, action, targetId },
      orderBy: { createdAt: 'desc' },
      select: { meta: true },
    });
    return row?.meta ?? null;
  }
}
