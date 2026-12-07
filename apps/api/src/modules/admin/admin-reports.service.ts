import { Inject, Injectable } from '@nestjs/common';
import type { AdminReport, CreateReportBody, resolveReportBody } from '@stylist/contracts';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { AuditService } from '../audit';
import { CatalogMediaService } from '../catalog';
import { scrubPii } from '../feedback';
import { type AdminRequestMeta, auditRequest } from '../credits';
import { TryonService } from '../tryon';
import { ShopsService } from '../shops';
import { StorefrontService } from '../storefront';

const PAGE = 50;
const STATUSES = ['OPEN', 'RESOLVED', 'DISMISSED'] as const;
const TARGETS = ['PRODUCT', 'MEDIA', 'SHOP'] as const;
const REASONS = ['COUNTERFEIT', 'OFFENSIVE', 'MISLEADING', 'STOLEN_PHOTO', 'OTHER'] as const;
const ACTION_OF = {
  REMOVE_MEDIA: 'MEDIA_REMOVED',
  SUSPEND_SHOP: 'SHOP_SUSPENDED',
  DISMISS: 'DISMISSED',
} as const;

const oneOf = <T extends string>(list: readonly T[], v: string, fallback: T): T =>
  list.find((x) => x === v) ?? fallback;

/**
 * A report's free text without the reporter's or anyone else's contact data (Q146): the shared
 * scrubber of the feedback module (ADR 0017, Q165).
 */
export function sanitizeDetails(text: string | undefined): string | null {
  return scrubPii(text);
}

type Row = {
  id: string;
  targetType: string;
  targetId: string;
  shopId: string | null;
  reason: string;
  details: string | null;
  status: string;
  action: string | null;
  resolvedById: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
};

/**
 * Abuse reports (M1.11 §5, Q146). The admin module owns `abuse_reports`; a shop never reads it.
 * Actions go through the owning modules' public services (media removal, shop suspension).
 */
@Injectable()
export class AdminReportsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(StorefrontService) private readonly storefront: StorefrontService,
    @Inject(CatalogMediaService) private readonly media: CatalogMediaService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(TryonService) private readonly tryon: TryonService,
  ) {}

  private get db() {
    return this.prisma.unscoped('console: abuse reports across shops (M1.11, Q146)');
  }

  /** Public report from the storefront: rate limited per IP; no personal data is stored. */
  async create(body: CreateReportBody, ip: string, sessionId?: string): Promise<{ id: string }> {
    await this.storefront.rateLimit(ip, 'abuse-report');
    const shopId =
      body.targetType === 'TRYON_RESULT'
        ? await this.tryon.reportTarget(sessionId ?? null, body.shopSlug, body.targetId)
        : await this.storefront.reportTarget({ ...body, targetType: body.targetType });
    const row = await this.db.abuseReport.create({
      data: {
        targetType: body.targetType,
        targetId: body.targetType === 'SHOP' ? shopId : body.targetId,
        shopId,
        reason: body.reason,
        details: sanitizeDetails(body.details),
        reporterSessionId: sessionId ?? null,
      },
      select: { id: true },
    });
    return row;
  }

  /** Reports against each shop since `since` that were not dismissed (search shop score, M2.1). */
  async countsByShop(shopIds: string[], since: Date): Promise<Map<string, number>> {
    if (shopIds.length === 0) return new Map();
    const rows = await this.db.abuseReport.groupBy({
      by: ['shopId'],
      where: { shopId: { in: shopIds }, createdAt: { gte: since }, status: { not: 'DISMISSED' } },
      _count: { _all: true },
    });
    return new Map(rows.flatMap((r) => (r.shopId ? [[r.shopId, r._count._all] as const] : [])));
  }

  async list(f: {
    status?: string;
    cursor?: string;
  }): Promise<{ items: AdminReport[]; nextCursor: string | null }> {
    const status = f.status ? oneOf(STATUSES, f.status, 'OPEN') : undefined;
    const rows = await this.db.abuseReport.findMany({
      where: status ? { status } : {},
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE + 1,
      ...(f.cursor ? { cursor: { id: f.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, PAGE);
    const items = await this.views(page);
    return { items, nextCursor: rows.length > PAGE ? (page.at(-1)?.id ?? null) : null };
  }

  /**
   * Resolves an open report (M1.11 §5): removes an image (CatalogMediaService.remove), suspends
   * the shop (ShopsService.setSuspended) or dismisses it. Audited as REPORT_RESOLVED; the action
   * itself also writes its own entry (MEDIA_REMOVED_BY_ADMIN, SHOP_SUSPENDED).
   */
  async resolve(
    reportId: string,
    body: z.output<typeof resolveReportBody>,
    adminUserId: string,
    meta: AdminRequestMeta,
  ): Promise<AdminReport> {
    const report = await this.db.abuseReport.findUnique({ where: { id: reportId } });
    if (!report) throw new DomainError('REPORT_NOT_FOUND');
    if (body.action !== 'DISMISS' && !report.shopId) throw new DomainError('REPORT_TARGET_INVALID');
    const mediaId =
      body.action !== 'REMOVE_MEDIA'
        ? undefined
        : report.targetType === 'MEDIA'
          ? report.targetId
          : body.mediaId;
    if (body.action === 'REMOVE_MEDIA' && !mediaId) {
      throw new DomainError('VALIDATION_FAILED', { fields: ['mediaId'] });
    }
    // Claim the open report first: two concurrent resolves never both run the action.
    const claimed = await this.db.abuseReport.updateMany({
      where: { id: reportId, status: 'OPEN' },
      data: {
        status: body.action === 'DISMISS' ? 'DISMISSED' : 'RESOLVED',
        action: ACTION_OF[body.action],
        resolvedById: adminUserId,
        resolvedAt: new Date(),
      },
    });
    if (claimed.count === 0) throw new DomainError('REPORT_ALREADY_RESOLVED');
    const shopId = report.shopId;
    const request = auditRequest(meta);
    try {
      if (body.action === 'REMOVE_MEDIA' && shopId) {
        await this.media.remove(shopId, mediaId ?? '');
        await this.audit.record({
          actorUserId: adminUserId,
          shopId,
          action: 'MEDIA_REMOVED_BY_ADMIN',
          targetType: 'Media',
          targetId: mediaId ?? '',
          meta: { reportId, request },
        });
      } else if (body.action === 'SUSPEND_SHOP' && shopId) {
        await this.shops.setSuspended(shopId, true, body.note, adminUserId, request);
      }
    } catch (err) {
      // The action failed: the report is open again, so it can be retried or handled otherwise.
      await this.db.abuseReport.update({
        where: { id: reportId },
        data: { status: 'OPEN', action: null, resolvedById: null, resolvedAt: null },
      });
      throw err;
    }
    const updated = await this.db.abuseReport.findUniqueOrThrow({ where: { id: reportId } });
    await this.audit.record({
      actorUserId: adminUserId,
      shopId,
      action: 'REPORT_RESOLVED',
      targetType: 'AbuseReport',
      targetId: reportId,
      meta: { action: body.action, note: body.note, request },
    });
    const [view] = await this.views([updated]);
    if (!view) throw new DomainError('REPORT_NOT_FOUND');
    return view;
  }

  private async views(rows: Row[]): Promise<AdminReport[]> {
    const names = await this.shops.namesOf([
      ...new Set(rows.map((r) => r.shopId).filter((s): s is string => s !== null)),
    ]);
    return rows.map((r) => ({
      id: r.id,
      targetType: oneOf(TARGETS, r.targetType, 'PRODUCT'),
      targetId: r.targetId,
      shopId: r.shopId,
      shopName: r.shopId ? (names.get(r.shopId)?.name ?? null) : null,
      reason: oneOf(REASONS, r.reason, 'OTHER'),
      details: r.details,
      status: oneOf(STATUSES, r.status, 'OPEN'),
      action: r.action,
      resolvedById: r.resolvedById,
      resolvedAt: r.resolvedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
