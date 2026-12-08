-- M2.9 (ADR 0028): order clicks from public search and their referral fee (CPC or commission).
-- No personal data: a search log id, a product and an amount in rial.
-- AlterTable
ALTER TABLE "order_intents" ADD COLUMN     "searchLogId" BIGINT;

-- CreateTable
CREATE TABLE "search_referral_charges" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "orderIntentId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "searchLogId" BIGINT NOT NULL,
    "model" TEXT NOT NULL,
    "amountRial" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_referral_charges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "search_referral_charges_orderIntentId_key" ON "search_referral_charges"("orderIntentId");

-- CreateIndex
CREATE INDEX "search_referral_charges_shopId_createdAt_idx" ON "search_referral_charges"("shopId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "search_referral_charges_orderIntentId_shopId_key" ON "search_referral_charges"("orderIntentId", "shopId");

-- CreateIndex
CREATE UNIQUE INDEX "search_referral_charges_searchLogId_productId_key" ON "search_referral_charges"("searchLogId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "order_intents_id_shopId_key" ON "order_intents"("id", "shopId");

-- AddForeignKey
ALTER TABLE "search_referral_charges" ADD CONSTRAINT "search_referral_charges_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_referral_charges" ADD CONSTRAINT "search_referral_charges_orderIntentId_shopId_fkey" FOREIGN KEY ("orderIntentId", "shopId") REFERENCES "order_intents"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Tenant table (CLAUDE.md rule 3).
ALTER TABLE "search_referral_charges" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "search_referral_charges" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));
