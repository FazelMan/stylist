import { Injectable } from '@nestjs/common';
import type { TenantTx } from '../../infra/prisma.service';

/** Order intents (clicks on a messenger order button, M1.4). */
@Injectable()
export class OrderIntentsService {
  /** Variants that an order intent refers to: they are deactivated, never deleted (Decision Q68). */
  async referencedVariantIds(
    tx: TenantTx,
    shopId: string,
    variantIds: string[],
  ): Promise<Set<string>> {
    if (variantIds.length === 0) return new Set();
    const rows = await tx.orderIntent.findMany({
      where: { shopId, variantId: { in: variantIds } },
      select: { variantId: true },
      distinct: ['variantId'],
    });
    return new Set(rows.flatMap((r) => (r.variantId ? [r.variantId] : [])));
  }
}
