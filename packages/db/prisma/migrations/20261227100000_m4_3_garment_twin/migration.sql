-- M4.3 (ADR 0038): a brand's 3D garment (digital twin) and the provenance of its CAD measurements.

ALTER TYPE "DataSource" ADD VALUE 'DIGITAL_TWIN' BEFORE 'AI_EXTRACTED';

CREATE TABLE "garment_twins" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "bboxCm" JSONB NOT NULL,
    "vertices" INTEGER NOT NULL,
    "generator" TEXT,
    "applied" INTEGER NOT NULL,
    "kept" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "garment_twins_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "garment_twins_tool_check" CHECK ("tool" IN ('CLO', 'BROWZWEAR', 'STYLE3D', 'OTHER')),
    CONSTRAINT "garment_twins_bytes_check" CHECK ("bytes" > 0 AND "bytes" <= 52428800)
);

CREATE UNIQUE INDEX "garment_twins_productId_shopId_key" ON "garment_twins"("productId", "shopId");
CREATE INDEX "garment_twins_shopId_idx" ON "garment_twins"("shopId");

ALTER TABLE "garment_twins" ADD CONSTRAINT "garment_twins_shopId_fkey"
  FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "garment_twins" ADD CONSTRAINT "garment_twins_productId_shopId_fkey"
  FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenant table (CLAUDE.md rule 3).
ALTER TABLE "garment_twins" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "garment_twins" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));
