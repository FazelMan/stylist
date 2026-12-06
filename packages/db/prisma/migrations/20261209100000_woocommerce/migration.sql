-- M1.10 WooCommerce integration (SCP-0009, Q193–Q199).
-- AlterTable
ALTER TABLE "products" ADD COLUMN     "externalModifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "media" ADD COLUMN     "externalId" TEXT;

-- AlterTable
ALTER TABLE "woo_connections" ADD COLUMN     "currency" TEXT,
ADD COLUMN     "healthFailures" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sync_runs" ADD COLUMN     "error" TEXT;

-- CreateTable
CREATE TABLE "woo_category_maps" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "wooCategoryId" TEXT NOT NULL,
    "wooName" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "woo_category_maps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "woo_category_maps_shopId_idx" ON "woo_category_maps"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "woo_category_maps_connectionId_wooCategoryId_key" ON "woo_category_maps"("connectionId", "wooCategoryId");

-- CreateIndex
CREATE INDEX "media_shopId_productId_externalId_idx" ON "media"("shopId", "productId", "externalId");

-- AddForeignKey
ALTER TABLE "woo_category_maps" ADD CONSTRAINT "woo_category_maps_connectionId_shopId_fkey" FOREIGN KEY ("connectionId", "shopId") REFERENCES "woo_connections"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "woo_category_maps" ADD CONSTRAINT "woo_category_maps_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "woo_category_maps" ADD CONSTRAINT "woo_category_maps_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row-Level Security (CLAUDE.md rule 3): same policy as the other tenant tables.
ALTER TABLE "woo_category_maps" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "woo_category_maps" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));
