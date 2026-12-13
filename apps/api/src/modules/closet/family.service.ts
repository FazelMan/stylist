import { Inject, Injectable } from '@nestjs/common';
import {
  FAMILY_MAX_LINKS,
  type FamilyCoordinate,
  type FamilyLink,
  type FamilyList,
  type FamilyRelation,
  coordinateLooks,
  maskPhone,
  toFamilyItem,
} from '@stylist/contracts';
import { Prisma } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { AuditService } from '../audit';
import { UsersService } from '../auth';
import { ClosetService } from './closet.service';

interface Row {
  id: string;
  inviterId: string;
  inviteePhone: string;
  inviteeId: string | null;
  relation: string;
  createdAt: Date;
  acceptedAt: Date | null;
}

/**
 * M4.6 (ADR 0041): family and couple styling with each person's consent. An invite names a
 * phone; only the account with that phone sees it and only its owner accepts it. Until then
 * nothing of either closet is shared. Either side ends the link at any time (the row is deleted,
 * so access ends at once). Only closet items are shared: never sizes, measurements, photos or
 * orders. Platform tables (no shop); every query is by the caller's own id or phone.
 */
@Injectable()
export class FamilyService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(ClosetService) private readonly closet: ClosetService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /** My links: the ones I sent, and the ones sent to my phone. */
  private async rows(userId: string, phone: string): Promise<Row[]> {
    return this.db.familyLink.findMany({
      // A pending invite is found by the phone; an accepted one only by the account that
      // accepted it (a phone number later given to someone else does not inherit the link).
      where: {
        OR: [
          { inviterId: userId },
          { inviteeId: userId },
          { inviteePhone: phone, inviteeId: null },
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  private async view(userId: string, rows: Row[]): Promise<FamilyLink[]> {
    const ids = [
      ...new Set(rows.flatMap((r) => [r.inviterId, ...(r.inviteeId ? [r.inviteeId] : [])])),
    ];
    const names = new Map<string, string>();
    for (const id of ids) {
      const u = await this.users.getById(id);
      names.set(id, u.name?.trim() || maskPhone(u.phone));
    }
    return rows.map((r) => {
      const outgoing = r.inviterId === userId;
      const accepted = r.acceptedAt !== null && r.inviteeId !== null;
      const other = outgoing
        ? accepted && r.inviteeId
          ? (names.get(r.inviteeId) ?? maskPhone(r.inviteePhone))
          : maskPhone(r.inviteePhone)
        : (names.get(r.inviterId) ?? '');
      return {
        id: r.id,
        relation: r.relation as FamilyRelation,
        status: accepted ? ('ACCEPTED' as const) : ('PENDING' as const),
        direction: outgoing ? ('OUTGOING' as const) : ('INCOMING' as const),
        other,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async list(userId: string): Promise<FamilyList> {
    await this.closet.assertOn();
    const me = await this.users.getById(userId);
    return { links: await this.view(userId, await this.rows(userId, me.phone)) };
  }

  async invite(userId: string, phone: string, relation: FamilyRelation): Promise<FamilyLink> {
    await this.closet.assertOn();
    const me = await this.users.getById(userId);
    if (phone === me.phone) throw new DomainError('FAMILY_SELF');
    const mine = await this.rows(userId, me.phone);
    if (mine.length >= FAMILY_MAX_LINKS) throw new DomainError('FAMILY_LIMIT');
    // Already linked either way (they invited me, or I invited them).
    const theirId = (await this.users.findByPhone(phone))?.id ?? null;
    if (
      mine.some((r) => r.inviteePhone === phone || (theirId !== null && r.inviterId === theirId))
    ) {
      throw new DomainError('FAMILY_ALREADY_LINKED');
    }
    let row: Row;
    try {
      row = await this.db.familyLink.create({
        data: { inviterId: userId, inviteePhone: phone, relation },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new DomainError('FAMILY_ALREADY_LINKED');
      }
      throw err;
    }
    const [view] = await this.view(userId, [row]);
    if (!view) throw new Error('family link view missing');
    return view;
  }

  /** Only the owner of the invited phone accepts: the consent of the second person. */
  async accept(userId: string, linkId: string): Promise<FamilyLink> {
    await this.closet.assertOn();
    const me = await this.users.getById(userId);
    const done = await this.db.familyLink.updateMany({
      where: { id: linkId, inviteePhone: me.phone, inviteeId: null, NOT: { inviterId: userId } },
      data: { inviteeId: userId, acceptedAt: new Date() },
    });
    if (done.count !== 1) throw new DomainError('FAMILY_LINK_NOT_FOUND');
    await this.audit.record({
      actorUserId: userId,
      shopId: null,
      action: 'FAMILY_LINK_ACCEPTED',
      targetType: 'FamilyLink',
      targetId: linkId,
      meta: {},
    });
    const row = await this.db.familyLink.findUniqueOrThrow({ where: { id: linkId } });
    const [view] = await this.view(userId, [row]);
    if (!view) throw new Error('family link view missing');
    return view;
  }

  /** Either side ends it (or declines a pending invite): the row goes, access ends at once. */
  async end(userId: string, linkId: string): Promise<void> {
    const me = await this.users.getById(userId);
    const done = await this.db.familyLink.deleteMany({
      where: {
        id: linkId,
        OR: [
          { inviterId: userId },
          { inviteeId: userId },
          { inviteePhone: me.phone, inviteeId: null },
        ],
      },
    });
    if (done.count !== 1) throw new DomainError('FAMILY_LINK_NOT_FOUND');
    await this.audit.record({
      actorUserId: userId,
      shopId: null,
      action: 'FAMILY_LINK_ENDED',
      targetType: 'FamilyLink',
      targetId: linkId,
      meta: {},
    });
  }

  /** Both closets dressed for one occasion with one colour story; accepted links only. */
  async coordinate(
    userId: string,
    linkId: string,
    occasion: Parameters<typeof coordinateLooks>[2],
  ): Promise<FamilyCoordinate> {
    await this.closet.assertOn();
    const row = await this.db.familyLink.findFirst({
      where: {
        id: linkId,
        acceptedAt: { not: null },
        OR: [{ inviterId: userId }, { inviteeId: userId }],
      },
    });
    if (!row?.inviteeId) throw new DomainError('FAMILY_LINK_NOT_FOUND');
    const otherId = row.inviterId === userId ? row.inviteeId : row.inviterId;
    // My closet as on my closet page; theirs read only (my request writes nothing of theirs).
    const [mine, theirs] = await Promise.all([
      this.closet.list(userId),
      this.closet.itemsOf(otherId),
    ]);
    const plan = coordinateLooks(mine.items, theirs.items, occasion);
    const pick = (items: typeof mine.items, ids: string[]) =>
      ids.flatMap((id) => items.filter((i) => i.id === id));
    return {
      base: plan.base,
      accent: plan.accent,
      looks: [
        { who: 'ME', items: pick(mine.items, plan.me).map(toFamilyItem), missing: plan.missing.me },
        {
          who: 'THEM',
          items: pick(theirs.items, plan.them).map(toFamilyItem),
          missing: plan.missing.them,
        },
      ],
    };
  }
}
