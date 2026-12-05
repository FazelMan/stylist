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
  | 'ADMIN_TOTP_ENROLLED'
  | 'ADMIN_STEP_UP';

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
}
