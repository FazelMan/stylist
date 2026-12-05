import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { UsersService } from '../auth';
import { CreditsService, type WalletOwnerRef, ownerKey } from '../credits';
import { ShopsService } from '../shops';

/**
 * Lets CreditsService check that an admin grant's shop or user exists (docs/07 §5.2 "invalid
 * rows"), through the shops and users services: credits does not read their tables.
 */
@Injectable()
export class AdminOwnersProvider implements OnModuleInit {
  constructor(
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(UsersService) private readonly users: UsersService,
  ) {}

  onModuleInit(): void {
    this.credits.provideOwnerCheck((owners) => this.existing(owners));
  }

  async existing(owners: WalletOwnerRef[]): Promise<Set<string>> {
    const shopIds = owners.flatMap((o) => ('shopId' in o ? [o.shopId] : []));
    const userIds = owners.flatMap((o) => ('userId' in o ? [o.userId] : []));
    const [shops, users] = await Promise.all([
      this.shops.existingIds([...new Set(shopIds)]),
      this.users.existingIds([...new Set(userIds)]),
    ]);
    return new Set([
      ...[...shops].map((shopId) => ownerKey({ shopId })),
      ...[...users].map((userId) => ownerKey({ userId })),
    ]);
  }
}
