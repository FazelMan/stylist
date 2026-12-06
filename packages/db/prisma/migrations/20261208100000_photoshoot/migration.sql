-- M1.7 الف virtual photoshoot (docs/08, Q179, SCP-0008).
-- CreateEnum
CREATE TYPE "KnitType" AS ENUM ('PLAIN', 'RIB', 'CABLE', 'JACQUARD', 'FLEECE', 'WOVEN', 'OTHER');

-- CreateEnum
CREATE TYPE "FabricThickness" AS ENUM ('THIN', 'MEDIUM', 'THICK');

-- AlterTable
ALTER TABLE "jobs" ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "media" ADD COLUMN     "shotType" "ShotType";

-- AlterTable
ALTER TABLE "photoshoot_batches" ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "items" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "zipKey" TEXT;

-- CreateTable
CREATE TABLE "photoshoot_specs" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "knitType" "KnitType" NOT NULL,
    "thickness" "FabricThickness" NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "photoshoot_specs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "photoshoot_specs_shopId_idx" ON "photoshoot_specs"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "photoshoot_specs_productId_shopId_key" ON "photoshoot_specs"("productId", "shopId");

-- CreateIndex
CREATE UNIQUE INDEX "photoshoot_batches_shopId_idempotencyKey_key" ON "photoshoot_batches"("shopId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "photoshoot_specs" ADD CONSTRAINT "photoshoot_specs_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photoshoot_specs" ADD CONSTRAINT "photoshoot_specs_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;


-- Row-Level Security (CLAUDE.md rule 3): same policy as the other tenant tables.
ALTER TABLE "photoshoot_specs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "photoshoot_specs" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

-- Claim order: single jobs before collection shots (priority -1), then oldest first.
CREATE INDEX "jobs_status_priority_createdAt_idx" ON "jobs"("status", "priority" DESC, "createdAt");
