-- M2.6 storefront v2 (ADR 0025): orders and payment by a licensed facilitator, buyer account
-- (wishlist, try-on history link, size profile by consent), shop ratings and custom domains.
-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING_PAYMENT', 'PLACED', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELED');

-- CreateEnum
CREATE TYPE "OrderPaymentMethod" AS ENUM ('ONLINE', 'ARRANGE');

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('NONE', 'PENDING', 'SETTLED');

-- AlterTable
ALTER TABLE "shopper_sessions" ADD COLUMN     "userId" TEXT;

-- AlterTable
ALTER TABLE "shops" ADD COLUMN     "checkoutEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "orders" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" "OrderStatus" NOT NULL,
    "paymentMethod" "OrderPaymentMethod" NOT NULL,
    "itemsRial" BIGINT NOT NULL,
    "totalRial" BIGINT NOT NULL,
    "feeRial" BIGINT NOT NULL DEFAULT 0,
    "sellerNetRial" BIGINT NOT NULL DEFAULT 0,
    "settlement" "SettlementStatus" NOT NULL DEFAULT 'NONE',
    "recipientName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "province" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "postalCode" TEXT NOT NULL,
    "note" TEXT,
    "paymentAuthority" TEXT,
    "paymentRefId" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "colorName" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "unitPriceRial" BIGINT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wishlist_items" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wishlist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "buyer_size_profiles" (
    "userId" TEXT NOT NULL,
    "profile" JSONB NOT NULL,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "buyer_size_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "shop_ratings" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "stars" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_domains" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "verifyToken" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_domains_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "orders_code_key" ON "orders"("code");

-- CreateIndex
CREATE UNIQUE INDEX "orders_paymentAuthority_key" ON "orders"("paymentAuthority");

-- CreateIndex
CREATE INDEX "orders_shopId_createdAt_idx" ON "orders"("shopId", "createdAt");

-- CreateIndex
CREATE INDEX "orders_userId_createdAt_idx" ON "orders"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "orders_id_shopId_key" ON "orders"("id", "shopId");

-- CreateIndex
CREATE INDEX "order_items_orderId_idx" ON "order_items"("orderId");

-- CreateIndex
CREATE INDEX "order_items_shopId_variantId_idx" ON "order_items"("shopId", "variantId");

-- CreateIndex
CREATE INDEX "wishlist_items_userId_createdAt_idx" ON "wishlist_items"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "wishlist_items_shopId_idx" ON "wishlist_items"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "wishlist_items_userId_productId_key" ON "wishlist_items"("userId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "shop_ratings_orderId_key" ON "shop_ratings"("orderId");

-- CreateIndex
CREATE INDEX "shop_ratings_shopId_idx" ON "shop_ratings"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "shop_ratings_orderId_shopId_key" ON "shop_ratings"("orderId", "shopId");

-- CreateIndex
CREATE UNIQUE INDEX "shop_domains_shopId_key" ON "shop_domains"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "shop_domains_hostname_key" ON "shop_domains"("hostname");

-- CreateIndex
CREATE UNIQUE INDEX "shop_domains_id_shopId_key" ON "shop_domains"("id", "shopId");

-- CreateIndex
CREATE INDEX "shopper_sessions_userId_idx" ON "shopper_sessions"("userId");

-- AddForeignKey
ALTER TABLE "shopper_sessions" ADD CONSTRAINT "shopper_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_orderId_shopId_fkey" FOREIGN KEY ("orderId", "shopId") REFERENCES "orders"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_variantId_shopId_fkey" FOREIGN KEY ("variantId", "shopId") REFERENCES "variants"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buyer_size_profiles" ADD CONSTRAINT "buyer_size_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_ratings" ADD CONSTRAINT "shop_ratings_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_ratings" ADD CONSTRAINT "shop_ratings_orderId_shopId_fkey" FOREIGN KEY ("orderId", "shopId") REFERENCES "orders"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_ratings" ADD CONSTRAINT "shop_ratings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_domains" ADD CONSTRAINT "shop_domains_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row-Level Security (CLAUDE.md rule 3) on the new tables with shopId.
ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "orders" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "order_items" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "wishlist_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "wishlist_items" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "shop_ratings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "shop_ratings" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "shop_domains" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "shop_domains" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "shop_ratings" ADD CONSTRAINT "shop_ratings_stars_check" CHECK ("stars" BETWEEN 1 AND 5);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_check" CHECK ("quantity" BETWEEN 1 AND 10);
