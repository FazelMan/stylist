-- M1.4 storefront: public product list (ACTIVE products of a shop, newest first) and the
-- available-variant aggregates behind prices and filters.
-- CreateIndex
CREATE INDEX "products_shopId_status_createdAt_idx" ON "products"("shopId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "variants_productId_isAvailable_idx" ON "variants"("productId", "isAvailable");
