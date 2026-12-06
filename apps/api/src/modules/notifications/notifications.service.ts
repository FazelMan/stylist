import { Inject, Injectable, Logger } from '@nestjs/common';
import type { NotificationList } from '@stylist/contracts';
import { PrismaService } from '../../infra/prisma.service';
import { SMS_PROVIDER, type SmsProvider, UsersService } from '../auth';
import { MembersService } from '../shops';

export interface NotificationInput {
  /** Stable code, e.g. CREDITS_GRANTED, CREDITS_EXPIRING, RECONCILE_MISMATCH. */
  kind: string;
  titleFa: string;
  bodyFa: string;
  /** A panel path such as /dashboard/credits. */
  link?: string | null;
}

const LIST_LIMIT = 50;

/**
 * In-app notifications (M1.11, Q141, ADR 0015). The row is the source of truth; an SMS notice is
 * optional and never carries more than the title (no personal data beyond the number itself).
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(MembersService) private readonly members: MembersService,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
  ) {}

  /** Writes one notification per user; with `sms`, also sends the title as an SMS notice. */
  async notify(
    userIds: readonly string[],
    input: NotificationInput,
    opts: { sms?: boolean } = {},
  ): Promise<number> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return 0;
    await this.prisma.client.notification.createMany({
      data: ids.map((userId) => ({
        userId,
        kind: input.kind,
        titleFa: input.titleFa,
        bodyFa: input.bodyFa,
        link: input.link ?? null,
      })),
    });
    if (opts.sms) {
      const phones = await this.users.phonesOf(ids);
      for (const phone of phones.values()) {
        // A failed SMS never fails the notification; the row is already there.
        await this.sms.sendNotice(phone, input.titleFa).catch((err: unknown) => {
          this.logger.warn({ kind: input.kind, err: String(err) }, 'sms notice failed');
        });
      }
    }
    return ids.length;
  }

  /** Notifies every owner of a shop. */
  async notifyShop(shopId: string, input: NotificationInput, opts: { sms?: boolean } = {}) {
    return this.notify(await this.members.ownerIds(shopId), input, opts);
  }

  /** Notifies every SUPER_ADMIN (operational alerts). */
  async notifySuperAdmins(input: NotificationInput, opts: { sms?: boolean } = {}) {
    return this.notify(await this.users.idsWithRole('SUPER_ADMIN'), input, opts);
  }

  /** Notifies every SUPER_ADMIN and SUPPORT member (quality alerts, docs/06 §9). */
  async notifyConsole(input: NotificationInput) {
    const [admins, support] = await Promise.all([
      this.users.idsWithRole('SUPER_ADMIN'),
      this.users.idsWithRole('SUPPORT'),
    ]);
    return this.notify([...admins, ...support], input);
  }

  async list(userId: string): Promise<NotificationList> {
    const [rows, unread] = await Promise.all([
      this.prisma.client.notification.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: LIST_LIMIT,
      }),
      this.prisma.client.notification.count({ where: { userId, readAt: null } }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        titleFa: r.titleFa,
        bodyFa: r.bodyFa,
        link: r.link,
        readAt: r.readAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
      unread,
    };
  }

  /** Marks one of the user's own notifications read; another user's id is a no-op. */
  async markRead(userId: string, id: string): Promise<void> {
    await this.prisma.client.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
  }

  async markAllRead(userId: string): Promise<void> {
    await this.prisma.client.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
  }
}
