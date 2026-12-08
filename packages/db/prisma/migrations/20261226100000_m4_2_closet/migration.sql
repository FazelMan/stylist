-- M4.2 (ADR 0037): the buyer's digital closet. User data (deleted with the user); no shopId, so it
-- is not tenant data; no image column at all (a closet photo is never kept, rule 7).

CREATE TABLE "closet_items" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "slot" TEXT,
    "colorName" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "shopSlug" TEXT,
    "productId" TEXT,
    "orderItemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "closet_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "closet_items_source_check" CHECK ("source" IN ('PURCHASE', 'LINK', 'PHOTO')),
    CONSTRAINT "closet_items_slot_check"
      CHECK ("slot" IS NULL OR "slot" IN ('TOP', 'BOTTOM', 'DRESS', 'OUTER', 'SHOES', 'BAG', 'SCARF')),
    CONSTRAINT "closet_items_purchase_check" CHECK (("source" = 'PURCHASE') = ("orderItemId" IS NOT NULL))
);

CREATE INDEX "closet_items_userId_createdAt_idx" ON "closet_items"("userId", "createdAt");
CREATE UNIQUE INDEX "closet_items_userId_orderItemId_key" ON "closet_items"("userId", "orderItemId");

ALTER TABLE "closet_items" ADD CONSTRAINT "closet_items_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
