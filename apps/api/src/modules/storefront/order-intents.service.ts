import { Injectable } from '@nestjs/common';
import type { MessengerType } from '@stylist/contracts';
import type { TenantTx } from '../../infra/prisma.service';

/** Order intents (clicks on a messenger order button, M1.4). */
@Injectable()
export class OrderIntentsService {
  /**
   * Stores one click. Only the columns below are written: no phone, name, IP or cookie
   * (task 2: "بدون داده شخصی"; Decision Q78: sessionId stays null until M1.9).
   */
  async create(
    tx: TenantTx,
    shopId: string,
    input: {
      productId: string;
      variantId: string | null;
      channel: MessengerType;
      afterTryOn: boolean;
    },
  ): Promise<{ id: string }> {
    return tx.orderIntent.create({
      data: {
        shopId,
        productId: input.productId,
        variantId: input.variantId,
        channel: input.channel,
        afterTryOn: input.afterTryOn,
      },
      select: { id: true },
    });
  }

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
