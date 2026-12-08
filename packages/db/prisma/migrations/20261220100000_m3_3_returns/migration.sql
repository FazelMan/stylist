-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "adviceArm" TEXT;

-- AlterTable
ALTER TABLE "shops" ADD COLUMN     "adviceExperiment" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "returnsConsent" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "return_events" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "size" TEXT,
    "reason" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "source" TEXT NOT NULL,
    "orderItemId" TEXT,
    "externalLineId" TEXT,
    "adviceArm" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "return_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_events" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "size" TEXT,
    "quantity" INTEGER NOT NULL,
    "externalLineId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "return_events_orderItemId_key" ON "return_events"("orderItemId");

-- CreateIndex
CREATE INDEX "return_events_shopId_productId_idx" ON "return_events"("shopId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "return_events_orderItemId_shopId_key" ON "return_events"("orderItemId", "shopId");

-- CreateIndex
CREATE UNIQUE INDEX "return_events_shopId_source_externalLineId_key" ON "return_events"("shopId", "source", "externalLineId");

-- CreateIndex
CREATE INDEX "sale_events_shopId_productId_idx" ON "sale_events"("shopId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "sale_events_shopId_externalLineId_key" ON "sale_events"("shopId", "externalLineId");

-- CreateIndex
CREATE UNIQUE INDEX "order_items_id_shopId_key" ON "order_items"("id", "shopId");

-- AddForeignKey
ALTER TABLE "return_events" ADD CONSTRAINT "return_events_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_events" ADD CONSTRAINT "return_events_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_events" ADD CONSTRAINT "return_events_orderItemId_shopId_fkey" FOREIGN KEY ("orderItemId", "shopId") REFERENCES "order_items"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_events" ADD CONSTRAINT "sale_events_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_events" ADD CONSTRAINT "sale_events_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;


-- Closed vocabularies (contracts RETURN_REASONS, ADVICE_ARMS).
ALTER TABLE "return_events" ADD CONSTRAINT "return_events_reason_check"
  CHECK ("reason" IN ('SMALL','LARGE','SHORT','LONG','COLOR_DIFFERENT','QUALITY','OTHER'));
ALTER TABLE "return_events" ADD CONSTRAINT "return_events_source_check"
  CHECK ("source" IN ('PANEL','WOOCOMMERCE'));
ALTER TABLE "return_events" ADD CONSTRAINT "return_events_quantity_check" CHECK ("quantity" BETWEEN 1 AND 50);
ALTER TABLE "sale_events" ADD CONSTRAINT "sale_events_quantity_check" CHECK ("quantity" BETWEEN 1 AND 50);
ALTER TABLE "orders" ADD CONSTRAINT "orders_advice_arm_check" CHECK ("adviceArm" IN ('SHOWN','HIDDEN'));

-- Tenant tables (CLAUDE.md rule 3).
ALTER TABLE "return_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "return_events" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));
ALTER TABLE "sale_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "sale_events" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));
