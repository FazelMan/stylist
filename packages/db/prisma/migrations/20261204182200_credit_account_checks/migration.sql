-- docs/07-credits-admin.md §2: CHECK constraints Prisma cannot express.
-- A wallet has exactly one owner, matching ownerType.
ALTER TABLE "credit_accounts"
  ADD CONSTRAINT "credit_accounts_owner_check" CHECK (
    ("ownerType" = 'SHOP' AND "shopId" IS NOT NULL AND "userId" IS NULL)
    OR ("ownerType" = 'USER' AND "userId" IS NOT NULL AND "shopId" IS NULL)
  );

-- Balances are never negative.
ALTER TABLE "credit_accounts"
  ADD CONSTRAINT "credit_accounts_non_negative_check" CHECK ("balance" >= 0 AND "reserved" >= 0);

-- Lots: remaining within [0, amount], amount positive.
ALTER TABLE "credit_lots"
  ADD CONSTRAINT "credit_lots_amounts_check" CHECK ("amount" > 0 AND "remaining" >= 0 AND "remaining" <= "amount");

-- Ledger amounts are always positive; the direction comes from "kind".
ALTER TABLE "credit_ledger"
  ADD CONSTRAINT "credit_ledger_amount_positive_check" CHECK ("amount" > 0);
