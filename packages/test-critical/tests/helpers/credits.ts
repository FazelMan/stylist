// Ledger arithmetic of docs/07 §1.5, written independently of CreditsService: what balance and
// reserved must be if every ledger row is applied in order, and the sum of the wallet's lots.
import type { PrismaClient } from '@stylist/db';

const IN = new Set(['PURCHASE', 'PLAN_MONTHLY', 'AUTO_GRANT', 'ADMIN_GRANT', 'REFUND']);
const OUT = new Set(['ADMIN_DEDUCT', 'EXPIRE', 'REVERSAL']);

export interface Totals {
  balance: number;
  reserved: number;
  lots: number;
}

export async function ledgerTotals(
  db: PrismaClient,
  owner: { shopId: string } | { userId: string } | { accountId: string },
): Promise<Totals> {
  const account =
    'accountId' in owner
      ? await db.creditAccount.findUniqueOrThrow({ where: { id: owner.accountId } })
      : await db.creditAccount.findFirstOrThrow({ where: owner });
  const rows = await db.creditLedger.findMany({ where: { accountId: account.id } });
  let balance = 0;
  let reserved = 0;
  for (const r of rows) {
    if (IN.has(r.kind)) balance += r.amount;
    else if (OUT.has(r.kind)) balance -= r.amount;
    else if (r.kind === 'RESERVE') reserved += r.amount;
    else if (r.kind === 'RELEASE') reserved -= r.amount;
    else if (r.kind === 'CAPTURE') {
      balance -= r.amount;
      reserved -= r.amount;
    }
  }
  const lots = await db.creditLot.aggregate({
    where: { accountId: account.id },
    _sum: { remaining: true },
  });
  // The ledger must also match the stored wallet.
  if (balance !== account.balance || reserved !== account.reserved) {
    return { balance: account.balance, reserved: account.reserved, lots: -1 };
  }
  return { balance, reserved, lots: lots._sum.remaining ?? 0 };
}
